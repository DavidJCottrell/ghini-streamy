import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, it, vi } from 'vitest';
import { createQueryClient } from '../src/app/queryClient';
import { FoldersPage } from '../src/features/settings/FoldersPage';

const start = { path: null, name: null, parent: null, videoCount: 0, unavailable: null };
const answers: Record<string, object> = {
  '': { ...start, folders: [{ path: '/v', name: 'Videos' }] },
  '/v': { ...start, path: '/v', name: 'Videos', folders: [{ path: '/v/A & B', name: 'A & B' }] },
  '/v/A & B': {
    ...start,
    path: '/v/A & B',
    name: 'Videos / A & B',
    parent: '/v',
    videoCount: 3,
    folders: [],
  },
};

it('goes into a folder and adds it', async () => {
  const added: unknown[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    if (request.method === 'POST') {
      added.push(await request.json());
      return Response.json({ ok: true });
    }
    return Response.json(answers[new URL(request.url).searchParams.get('path') ?? '']);
  });
  const router = createMemoryRouter(
    [
      { path: '/settings', element: <p>Settings</p> },
      { path: '/settings/folders', element: <FoldersPage /> },
    ],
    { initialEntries: ['/settings/folders'] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  await userEvent.click(await screen.findByRole('link', { name: 'Videos' }));
  await userEvent.click(await screen.findByRole('link', { name: 'A & B' }));
  expect(await screen.findByText(/3 videos here/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Up to Videos' })).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Add this folder' }));
  await screen.findByText('Settings');
  expect(added).toEqual([{ path: '/v/A & B' }]);
});
