import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { brightness } from '../src/features/swipe/Deck';
import { MatchNotice, SHOWN_MS } from '../src/features/swipe/MatchNotice';
import {
  announceMatch,
  dismissMatch,
  useMatchNews,
  withdrawMatch,
} from '../src/features/swipe/matchAnnouncer';
import { swipeDirection } from '../src/features/swipe/useDrag';
import { useSwipeDeck } from '../src/features/swipe/useSwipeDeck';
import { movie, round } from './samples';

describe('the gesture', () => {
  it('decides past 80 pixels, or on a quick flick', () => {
    expect(swipeDirection(81, 1000)).toBe('right');
    expect(swipeDirection(-81, 1000)).toBe('left');
    expect(swipeDirection(80, 1000)).toBeNull();
    expect(swipeDirection(-40, 50)).toBe('left');
    expect(swipeDirection(10, 1)).toBeNull();
  });

  it('turns the lights up to the right and almost out to the left', () => {
    expect(brightness(0)).toBe(1);
    expect(brightness(1000)).toBe(1.25);
    expect(brightness(-1000)).toBe(0.12);
  });
});

describe('match news', () => {
  it('announces one match once, though it is heard of twice', () => {
    const { result } = renderHook(useMatchNews);
    const news = { roundId: 'once', movie: movie('film') };
    act(() => {
      announceMatch(news, 0);
      announceMatch(news, 500);
    });
    expect(result.current).toEqual(news);
    act(dismissMatch);
    expect(result.current).toBeUndefined();
  });

  it('shows the newest match, and takes it back when its own swipe is undone', () => {
    const { result } = renderHook(useMatchNews);
    act(() => {
      announceMatch({ roundId: 'newest', movie: movie('first') });
      announceMatch({ roundId: 'newest', movie: movie('second') });
    });
    expect(result.current?.movie.id).toBe('second');
    act(() => withdrawMatch('newest', 'first'));
    expect(result.current?.movie.id).toBe('second');
    act(() => withdrawMatch('newest', 'second'));
    expect(result.current).toBeUndefined();
  });

  it('is read out, blocks nothing and leaves by itself unless someone is on it', () => {
    vi.useFakeTimers();
    render(<MatchNotice />, { wrapper: MemoryRouter });
    const status = screen.getByRole('status');
    act(() => announceMatch({ roundId: 'notice', movie: movie('film') }));
    expect(status.textContent).toContain('You both want to watch');
    expect(screen.queryByRole('dialog')).toBeNull();

    const notice = screen.getByRole('link');
    fireEvent.focus(notice);
    act(() => vi.advanceTimersByTime(SHOWN_MS * 2));
    expect(status.contains(notice)).toBe(true);
    fireEvent.blur(notice);
    act(() => vi.advanceTimersByTime(SHOWN_MS));
    expect(status.childElementCount).toBe(0);
  });
});

describe('the pile', () => {
  let left: string[];
  let votes: [string, string][];
  let refuse: string | null;

  beforeEach(() => {
    left = ['a', 'b', 'c'];
    votes = [];
    refuse = null;
    vi.stubGlobal('fetch', async (request: Request) => {
      const { pathname } = new URL(request.url);
      const film = pathname.split('/votes/')[1];
      if (!film) {
        return Response.json({
          cards: left.map((id) => ({ ...movie(id), overview: null, cast: [] })),
          remaining: left.length,
        });
      }
      if (film === refuse) {
        return Response.json({ error: { code: 'broken', message: 'It broke.' } }, { status: 400 });
      }
      votes.push([request.method, film]);
      if (request.method === 'DELETE') {
        left.unshift(film);
        return Response.json(round('r'));
      }
      left = left.filter((id) => id !== film);
      return Response.json({ matched: false, round: round('r') });
    });
  });

  async function openDeck() {
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useSwipeDeck('r'), { wrapper });
    await waitFor(() => expect(result.current.cards).toHaveLength(3));
    return result;
  }
  const pile = (deck: Awaited<ReturnType<typeof openDeck>>) => deck.current.cards.map(({ id }) => id);

  it('moves on at once and sends the swipes in order', async () => {
    const deck = await openDeck();
    act(() => deck.current.swipe(deck.current.cards[0]!, true));
    expect(pile(deck)).toEqual(['b', 'c']);
    act(() => deck.current.swipe(deck.current.cards[0]!, false));
    act(() => deck.current.swipe(deck.current.cards[0]!, true));
    await waitFor(() => expect(deck.current.done).toBe(true));
    await waitFor(() => expect(votes.map(([, id]) => id)).toEqual(['a', 'b', 'c']));
  });

  it('undoes the last swipe', async () => {
    const deck = await openDeck();
    act(() => deck.current.swipe(deck.current.cards[0]!, true));
    act(() => deck.current.undo?.());
    await waitFor(() => expect(pile(deck)).toEqual(['a', 'b', 'c']));
    expect(votes).toEqual([
      ['PUT', 'a'],
      ['DELETE', 'a'],
    ]);
    expect(deck.current.undo).toBeNull();
  });

  it('puts a film back if its swipe could not be saved', async () => {
    refuse = 'a';
    const deck = await openDeck();
    act(() => deck.current.swipe(deck.current.cards[0]!, true));
    await waitFor(() => expect(deck.current.error).toBeTruthy());
    expect(pile(deck)).toEqual(['a', 'b', 'c']);
  });
});
