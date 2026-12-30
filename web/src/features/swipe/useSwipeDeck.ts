import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { client, unwrap } from '../../api/client';
import { keys } from '../../api/queries';
import type { SwipeCard } from '../../api/types';
import { announceMatch, withdrawMatch } from './matchAnnouncer';
import { storeRound } from './rounds';

const BATCH = 10;
const REFILL_AT = 4;

/**
 * The pile of films to swipe through. A swipe takes effect on screen at once and is sent in the background,
 * one at a time and in order, so quick swiping on a slow connection still works.
 */
export function useSwipeDeck(roundId: string) {
  const queryClient = useQueryClient();
  const [cards, setCards] = useState<SwipeCard[]>([]);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [lastSwiped, setLastSwiped] = useState<SwipeCard | null>(null);

  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const fetching = useRef(false);
  // Swiped here, though the server may not know yet. It would otherwise deal these again.
  const swiped = useRef(new Set<string>());
  const gone = useRef(false);

  const enqueue = useCallback((work: () => Promise<void>) => {
    queue.current = queue.current.then(work).catch((problem) => {
      if (!gone.current) setError(problem);
    });
    return queue.current;
  }, []);

  const refill = useCallback(async () => {
    if (fetching.current) return;
    fetching.current = true;
    try {
      // Earlier swipes have to arrive first, or the server deals the same films again.
      await queue.current;
      const dealt = await unwrap(
        client.GET('/api/v1/swipe/rounds/{id}/cards', {
          params: { path: { id: roundId }, query: { limit: BATCH } },
        }),
      );
      if (gone.current) return;
      const fresh = dealt.cards.filter((card) => !swiped.current.has(card.id));
      setCards((current) => [
        ...current,
        ...fresh.filter((card) => !current.some((existing) => existing.id === card.id)),
      ]);
      setFinished(dealt.remaining <= dealt.cards.length);
    } catch (problem) {
      if (!gone.current) setError(problem);
    } finally {
      fetching.current = false;
    }
  }, [roundId]);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  useEffect(() => {
    if (cards.length <= REFILL_AT && !finished && !error) void refill();
  }, [cards.length, finished, error, refill]);

  const putBack = useCallback((card: SwipeCard) => {
    swiped.current.delete(card.id);
    setCards((current) => [card, ...current.filter(({ id }) => id !== card.id)]);
  }, []);

  const swipe = useCallback(
    (card: SwipeCard, like: boolean) => {
      if (swiped.current.has(card.id)) return;
      swiped.current.add(card.id);
      setCards((current) => current.filter(({ id }) => id !== card.id));
      setLastSwiped(card);
      void enqueue(async () => {
        try {
          const result = await unwrap(
            client.PUT('/api/v1/swipe/rounds/{id}/votes/{movieId}', {
              params: { path: { id: roundId, movieId: card.id } },
              body: { like },
            }),
          );
          storeRound(queryClient, result.round);
          if (result.matched) {
            announceMatch({ roundId, movie: card, people: result.round.participants.length });
            void queryClient.invalidateQueries({ queryKey: keys.matches(roundId) });
          }
        } catch (problem) {
          putBack(card);
          setLastSwiped((last) => (last?.id === card.id ? null : last));
          throw problem;
        }
      });
    },
    [enqueue, putBack, queryClient, roundId],
  );

  const undo = useCallback(() => {
    if (!lastSwiped) return;
    const card = lastSwiped;
    setLastSwiped(null);
    void enqueue(async () => {
      const round = await unwrap(
        client.DELETE('/api/v1/swipe/rounds/{id}/votes/{movieId}', {
          params: { path: { id: roundId, movieId: card.id } },
        }),
      );
      storeRound(queryClient, round);
      withdrawMatch(roundId, card.id);
      void queryClient.invalidateQueries({ queryKey: keys.matches(roundId) });
      putBack(card);
    });
  }, [enqueue, lastSwiped, putBack, queryClient, roundId]);

  return {
    cards,
    /** True once every film has been swiped on. */
    done: finished && cards.length === 0,
    error,
    retry: () => setError(null),
    swipe,
    undo: lastSwiped ? undo : null,
  };
}
