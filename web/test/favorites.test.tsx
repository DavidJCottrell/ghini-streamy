import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, it, vi } from 'vitest';
import { createQueryClient } from '../src/app/queryClient';
import { FavoritesPage } from '../src/features/favorites/FavoritesPage';
import { ShowPage } from '../src/features/title/ShowPage';
import { show } from './samples';

it('adds a show to the favorites and takes it out again', async () => {
  let favorite = false;
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/v1/titles/simpsons/favorite') {
      favorite = (await request.json()).favorite;
      return Response.json({ ok: true });
    }
    const title = show('simpsons', { title: 'The Simpsons' });
    if (pathname.endsWith('/warnings')) {
      return Response.json({ state: 'off', message: null, url: null, warnings: [] });
    }
    if (pathname === '/api/v1/favorites') return Response.json(favorite ? [title] : []);
    return Response.json({ ...title, favorite, directors: [], cast: [], seasons: [], nextEpisode: null });
  });
  const router = createMemoryRouter(
    [
      { path: '/favorites', element: <FavoritesPage /> },
      { path: '/shows/:id', element: <ShowPage /> },
    ],
    { initialEntries: ['/favorites'] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  expect(await screen.findByText(/appear here/)).toBeTruthy();
  await router.navigate('/shows/simpsons');
  await userEvent.click(await screen.findByRole('button', { name: 'Add to favorites' }));
  await screen.findByRole('button', { name: 'Remove from favorites' });

  await router.navigate('/favorites');
  await userEvent.click(await screen.findByRole('link', { name: /The Simpsons/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Remove from favorites' }));
  await screen.findByRole('button', { name: 'Add to favorites' });
  await router.navigate('/favorites');
  expect(await screen.findByText(/appear here/)).toBeTruthy();
});
