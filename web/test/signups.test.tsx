import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { createQueryClient } from '../src/app/queryClient';
import { SignInPage } from '../src/features/auth/SignInPage';
import { PeopleSection } from '../src/features/settings/PeopleSection';

const show = (element: React.ReactNode) =>
  render(<QueryClientProvider client={createQueryClient()}>{element}</QueryClientProvider>);

it('asks for an account, and says it has to be approved', async () => {
  const asked: unknown[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    asked.push([new URL(request.url).pathname, await request.json()]);
    return Response.json({ ok: true });
  });
  const user = userEvent.setup();
  show(<SignInPage />);

  await user.click(screen.getByRole('button', { name: 'Create account' }));
  await user.type(screen.getByLabelText('Name'), 'Sam');
  await user.type(screen.getByLabelText('Username'), 'sam');
  await user.type(screen.getByLabelText('Password'), 'long enough');
  await user.click(screen.getByRole('button', { name: 'Ask for an account' }));

  expect((await screen.findByRole('status')).textContent).toContain('needs to approve');
  expect(asked).toEqual([
    ['/api/v1/signups', { displayName: 'Sam', username: 'sam', password: 'long enough' }],
  ]);
});

it('lets an admin approve who is waiting', async () => {
  let waiting = [{ id: 'sig_1', username: 'sam', displayName: 'Sam', createdAt: '2026-01-01T00:00:00Z' }];
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname } = new URL(request.url);
    if (request.method === 'POST') {
      calls.push(pathname);
      waiting = [];
      return Response.json({ id: 'usr_2', username: 'sam', displayName: 'Sam', color: '', isAdmin: false });
    }
    return Response.json(pathname.endsWith('/signups') ? waiting : []);
  });
  show(<PeopleSection />);

  await userEvent.click(await screen.findByRole('button', { name: 'Approve Sam' }));
  expect(calls).toEqual(['/api/v1/signups/sig_1/approve']);
  await waitFor(() => expect(screen.queryByText('Waiting for approval')).toBeNull());
});
