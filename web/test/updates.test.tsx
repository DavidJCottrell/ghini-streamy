import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { Updates } from '../src/api/types';
import { createQueryClient } from '../src/app/queryClient';
import { UpdatesSection } from '../src/features/settings/UpdatesSection';

function show(updates: Partial<Updates>) {
  let current: Updates = {
    version: '0.1.57',
    updatedAt: new Date().toISOString(),
    automatic: true,
    state: 'current',
    newVersion: null,
    checkedAt: new Date().toISOString(),
    ...updates,
  };
  vi.stubGlobal('fetch', async (request: Request) => {
    if (request.method === 'PUT') current = { ...current, ...(await request.json()) };
    return Response.json(current);
  });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UpdatesSection />
    </QueryClientProvider>,
  );
}

it('shows the version, and turns automatic updates off and on', async () => {
  show({});
  expect(await screen.findByText(/Server version 0\.1\.57/)).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Turn off automatic updates' }));
  expect(await screen.findByText('Automatic updates are off.')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Turn on automatic updates' }));
  expect(await screen.findByText(/updates itself when nobody is watching/)).toBeTruthy();
});

it.each([
  [{ state: 'waiting', newVersion: '0.1.58' }, /0\.1\.58 is ready/],
  [{ state: 'failed', newVersion: '0.1.58' }, /0\.1\.58 did not work/],
  [{ state: 'needs-setup', newVersion: '0.1.58' }, /sudo bash setup\.sh/],
  [{ automatic: null }, /sudo bash setup\.sh/],
  [{ checkedAt: '2026-01-02T03:04:05Z' }, /has not been able to look for updates/],
] as [Partial<Updates>, RegExp][])('explains %o', async (updates, words) => {
  show(updates);
  expect(await screen.findByText(words)).toBeTruthy();
});
