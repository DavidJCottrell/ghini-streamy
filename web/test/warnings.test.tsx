import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import type { Moment, Warning } from '../src/api/types';
import { createQueryClient } from '../src/app/queryClient';
import { TriggersPage } from '../src/features/settings/TriggersPage';
import { CardWarnings } from '../src/features/warnings/CardWarnings';
import { TitleWarnings } from '../src/features/warnings/TitleWarnings';
import { summary, when } from '../src/features/warnings/words';

const warning = (name: string, answer: Warning['answer'], yesVotes: number, noVotes: number): Warning => ({
  topicId: name.length,
  name,
  answer,
  yesVotes,
  noVotes,
  moments: null,
  comments: null,
});
const moment = (fields: Partial<Moment>): Moment => ({
  seasonNumber: null,
  episodeNumber: null,
  seconds: null,
  untilSeconds: null,
  cue: null,
  comment: null,
  ...fields,
});

const show = (element: ReactNode) =>
  render(<QueryClientProvider client={createQueryClient()}>{element}</QueryClientProvider>);
const answerWith = (body: object, status = 200) =>
  vi.stubGlobal('fetch', async () => Response.json(body, { status }));

it('says when something happens', () => {
  expect(when(moment({ seconds: 2530 }))).toBe('Around 42:10');
  expect(when(moment({ seconds: 4205, untilSeconds: 4320 }))).toBe('Around 1:10:05 to 1:12:00');
  expect(when(moment({ seasonNumber: 1, episodeNumber: 3, seconds: 1260 }))).toBe('S1 E3, around 21:00');
  expect(when(moment({ episodeNumber: 3 }))).toBe('Episode 3');
});

it('shortens everything but a yes', () => {
  const names = ['a', 'bb', 'ccc'];
  expect(summary(names.map((name) => warning(name, 'yes', 1, 0)))[0]!.text).toBe('a, bb, ccc');
  expect(summary(names.map((name) => warning(name, 'unknown', 0, 0)))[0]!.text).toBe(
    'Not known: 3 of your warnings',
  );
});

it('shows the votes and when it happens', async () => {
  answerWith({
    state: 'ready',
    message: null,
    url: 'https://www.doesthedogdie.com/media/1',
    warnings: [
      { ...warning('A dog dies', 'yes', 42, 3), moments: [moment({ seconds: 2530, cue: 'A storm' })] },
      warning('There are spiders', 'unknown', 0, 0),
    ],
  });
  show(<TitleWarnings id="film" kind="movie" />);
  expect(await screen.findByText('42 yes, 3 no')).toBeTruthy();
  expect(screen.getByText('Around 42:10. Just before: A storm')).toBeTruthy();
  expect(screen.getByText('Not known. Nobody has voted.')).toBeTruthy();
  const link = screen.getByRole('link', { name: 'Powered by DoesTheDogDie.com' });
  expect(link.getAttribute('href')).toBe('https://www.doesthedogdie.com/media/1');
});

it('shows what people wrote, a few at a time', async () => {
  const comment = (text: string, saysNo = false) => ({
    text,
    saysNo,
    seasonNumber: null,
    episodeNumber: null,
  });
  answerWith({
    state: 'ready',
    message: null,
    url: null,
    warnings: [
      {
        ...warning('A dog dies', 'yes', 42, 3),
        moments: [moment({ seconds: 2530, comment: 'Heard, not seen' })],
        comments: [comment('An hour in'), comment('It lives', true), comment('Near the end')],
      },
      { ...warning('There are spiders', 'yes', 2, 0), moments: [], comments: [] },
    ],
  });
  show(<TitleWarnings id="film" kind="movie" />);
  expect(await screen.findByText('Heard, not seen')).toBeTruthy();
  expect(screen.getByText('An hour in')).toBeTruthy();
  expect(screen.getByText('From someone who voted no')).toBeTruthy();
  expect(screen.getByText('There are no times or comments to show.')).toBeTruthy();
  expect(screen.queryByText('Near the end')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Show all 4' }));
  expect(screen.getByText('Near the end')).toBeTruthy();
});

it('never goes quiet when it could not check', async () => {
  answerWith({ state: 'unavailable', message: 'It is down.', url: null, warnings: [] });
  const page = show(<TitleWarnings id="film" kind="movie" />);
  expect(await screen.findByText(/could not be checked. It is down./)).toBeTruthy();
  page.unmount();

  answerWith({ error: { code: 'x', message: 'x' } }, 400);
  show(<TitleWarnings id="film" kind="movie" />);
  expect(await screen.findByText(/could not be checked/)).toBeTruthy();
  show(<CardWarnings id="card" />);
  expect(await screen.findByText('Your content warnings could not be checked')).toBeTruthy();
});

it('shows nothing to someone who chose nothing', async () => {
  answerWith({ state: 'off', message: null, url: null, warnings: [] });
  const { container } = show(<CardWarnings id="film" />);
  await waitFor(() => expect(container.textContent).toBe(''));
});

it('finds and saves what to be warned about', async () => {
  const saved: number[][] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    if (request.method === 'PUT') {
      saved.push((await request.json()).topicIds);
      return Response.json({ ok: true });
    }
    return Response.json({
      available: true,
      topics: [
        { id: 1, name: 'A dog dies', keywords: 'canine' },
        { id: 2, name: 'There are spiders', keywords: 'arachnophobia' },
      ],
      chosen: [],
    });
  });
  show(<TriggersPage />);
  await userEvent.click(await screen.findByRole('checkbox', { name: 'A dog dies' }));
  await userEvent.type(screen.getByRole('searchbox'), 'arachno');
  expect(screen.queryByRole('checkbox', { name: 'A dog dies' })).toBeNull();
  await userEvent.click(screen.getByRole('checkbox', { name: 'There are spiders' }));
  expect(screen.getByText('Chosen: A dog dies, There are spiders')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Turn them all off' }));
  await waitFor(() => expect(saved).toEqual([[1], [1, 2], []]));
});
