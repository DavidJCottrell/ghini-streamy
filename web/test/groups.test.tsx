import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { keys } from '../src/api/queries';
import type { Group, SwipeRound } from '../src/api/types';
import { WatchingAs } from '../src/features/groups/WatchingAs';
import { SwipePage } from '../src/features/swipe/SwipePage';
import { round, user } from './samples';

const group = (id: string, ...members: string[]): Group => ({
  id,
  name: id,
  ownerId: members[0]!,
  members: members.map(user),
  invited: [],
});

let watching: string | null;
let groups: Group[];
let rounds: SwipeRound[];
let sent: unknown[];

beforeEach(() => {
  watching = null;
  groups = [group('Us', 'me', 'sam'), group('Family', 'me', 'sam', 'kim')];
  rounds = [];
  sent = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname } = new URL(request.url);
    if (pathname.endsWith('/auth/watching')) {
      const body = await request.json();
      sent.push(body);
      watching = body.groupId;
      return Response.json({ ok: true });
    }
    if (pathname.endsWith('/groups')) return Response.json({ groups, invitations: [], watching });
    return Response.json(rounds);
  });
});

function show(page: React.ReactNode, at = '/swipe') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(keys.me, user('me'));
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[at]}>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('watching as', () => {
  it('switches this device to a group and back', async () => {
    show(<WatchingAs />);
    const us = await screen.findByRole('radio', { name: 'Us' });
    fireEvent.click(us);
    await waitFor(() => expect((us as HTMLInputElement).checked).toBe(true));
    fireEvent.click(screen.getByRole('radio', { name: 'me' }));
    await waitFor(() => expect(sent).toEqual([{ groupId: 'Us' }, { groupId: null }]));
  });
});

describe('swiping with several groups', () => {
  it('asks who it is for, and says which can be carried on', async () => {
    rounds = [
      round('r', {
        group: { id: 'Family', name: 'Family' },
        participants: [{ user: user('me'), votedCount: 1, finished: false }],
      }),
    ];
    show(<SwipePage />);
    expect((await screen.findByRole('link', { name: /Us/ })).textContent).toContain('Start');
    expect(screen.getByRole('link', { name: /Family/ }).textContent).toContain('Carry on');
  });

  it('goes straight to the group the device is watching as, and names it', async () => {
    watching = 'Us';
    show(<SwipePage />);
    expect(await screen.findByRole('heading', { name: 'Us' })).toBeTruthy();
  });
});
