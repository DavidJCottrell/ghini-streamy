import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Download } from '../src/api/types';
import { createQueryClient } from '../src/app/queryClient';
import { DownloadButton } from '../src/features/download/DownloadButton';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1';
const download = (fields: Partial<Download>): Download => ({
  state: 'none',
  percent: null,
  secondsLeft: null,
  url: null,
  bytes: null,
  message: null,
  ...fields,
});
const ready = download({ state: 'ready', url: '/download/secret/video.mp4', bytes: 2.1e9 });

let onHomeScreen: boolean;
beforeEach(() => {
  onHomeScreen = false;
  vi.stubGlobal('matchMedia', () => ({ matches: onHomeScreen }));
  // jsdom has no dialogs that open.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});

function open(userAgent: string, answer: (method: string) => Download = () => ready) {
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 0 });
  vi.stubGlobal('fetch', async (request: Request) => Response.json(answer(request.method)));
  render(
    <QueryClientProvider client={createQueryClient()}>
      <DownloadButton id="film" name="A Film" />
    </QueryClientProvider>,
  );
}

it('only appears on an iPhone or iPad', () => {
  open('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15');
  expect(screen.queryByRole('button')).toBeNull();
});

it('offers the file once it is ready', async () => {
  open(IPHONE);
  await userEvent.click(screen.getByRole('button', { name: 'Download' }));
  const link = await screen.findByRole('link', { name: 'Download (2.1 GB)' });
  expect(link.getAttribute('href')).toBe('/download/secret/video.mp4');
});

it('hands the download to Safari when opened from the home screen', async () => {
  onHomeScreen = true;
  open(IPHONE);
  await userEvent.click(screen.getByRole('button', { name: 'Download' }));
  const link = await screen.findByRole('link', { name: 'Download in Safari (2.1 GB)' });
  expect(link.getAttribute('href')).toBe(`x-safari-${window.location.origin}/download/secret/video.mp4`);
});

it('shows progress until the server has finished', async () => {
  const preparing = download({ state: 'preparing', percent: 40, secondsLeft: 600 });
  open(IPHONE, (method) => (method === 'POST' ? preparing : ready));
  await userEvent.click(screen.getByRole('button', { name: 'Download' }));
  await screen.findByText(/40%, about 10m left/);
  await screen.findByRole('link', { name: 'Download (2.1 GB)' }, { timeout: 4000 });
});

it('explains a failure and tries again', async () => {
  const answers = [download({ state: 'failed', message: 'No room.' }), ready];
  let latest = ready;
  open(IPHONE, (method) => {
    if (method === 'POST') latest = answers.shift() ?? ready;
    return latest;
  });
  await userEvent.click(screen.getByRole('button', { name: 'Download' }));
  expect((await screen.findByRole('alert')).textContent).toBe('No room.');
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByRole('link', { name: 'Download (2.1 GB)' });
});
