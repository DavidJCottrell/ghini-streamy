import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createQueryClient } from '../src/app/queryClient';
import { AwaySection } from '../src/features/settings/AwaySection';

it('shows the address to use away from home', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ url: 'http://100.101.102.103:8787' }));
  render(
    <QueryClientProvider client={createQueryClient()}>
      <AwaySection />
    </QueryClientProvider>,
  );
  expect(await screen.findByText('http://100.101.102.103:8787')).toBeTruthy();
});
