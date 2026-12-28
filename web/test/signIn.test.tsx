import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { meQuery } from '../src/api/queries';
import { createQueryClient } from '../src/app/queryClient';
import { SignInPage } from '../src/features/auth/SignInPage';
import { deviceName } from '../src/features/auth/session';
import { user } from './samples';

function open() {
  const queryClient = createQueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <SignInPage />
    </QueryClientProvider>,
  );
  return queryClient;
}

it('explains a wrong password, then signs in', async () => {
  const answers = [
    Response.json({ error: { code: 'wrong_password', message: 'That does not match.' } }, { status: 401 }),
    Response.json({ user: user('alex'), token: null }),
  ];
  const sent: unknown[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    sent.push(await request.json());
    return answers.shift();
  });
  const queryClient = open();

  await userEvent.type(screen.getByLabelText('Username'), 'alex');
  await userEvent.type(screen.getByLabelText('Password'), 'secret-words');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect((await screen.findByRole('alert')).textContent).toBe('That does not match.');

  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await vi.waitFor(() => expect(queryClient.getQueryData(meQuery.queryKey)).toEqual(user('alex')));
  expect(sent[1]).toMatchObject({ username: 'alex', password: 'secret-words', client: 'web' });
});

it('asks for the code from a phone when away from home', async () => {
  const answers = [
    Response.json({ error: { code: 'phone_code_needed', message: 'Type the code.' } }, { status: 401 }),
    Response.json({ user: user('alex'), token: null }),
  ];
  const sent: unknown[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    sent.push(await request.json());
    return answers.shift();
  });
  const queryClient = open();
  await userEvent.type(screen.getByLabelText('Username'), 'alex');
  await userEvent.type(screen.getByLabelText('Password'), 'secret-words');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  await userEvent.type(await screen.findByLabelText('Code from your phone'), '123 456');
  expect(screen.queryByRole('alert')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await vi.waitFor(() => expect(queryClient.getQueryData(meQuery.queryKey)).toEqual(user('alex')));
  expect(sent[1]).toMatchObject({ password: 'secret-words', phoneCode: '123456' });
});

it('asks who it is on a device two people use', async () => {
  localStorage.setItem(
    'ghini.people',
    JSON.stringify([
      { username: 'alex', displayName: 'Alex' },
      { username: 'sam', displayName: 'Sam' },
    ]),
  );
  open();
  await userEvent.click(screen.getByRole('button', { name: 'Sam' }));
  expect(screen.getByRole('heading', { name: 'Sam' })).toBeTruthy();
  expect(screen.getByLabelText('Password')).toBeTruthy();
});

it('names devices the way a person would', () => {
  const iphone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1';
  const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0 Safari/537.36';
  expect([deviceName(iphone), deviceName(windows), deviceName('')]).toEqual([
    'Safari on iPhone',
    'Chrome on Windows',
    'Web browser',
  ]);
});
