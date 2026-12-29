import { expect, it } from 'vitest';
import { awayUrl } from '../src/away.js';

const address = (ip: string, family = 'IPv4') => [{ address: ip, family }] as never;

it('finds the address Tailscale gave this computer', () => {
  const home = { wlp1s0: address('192.168.1.20') };
  expect(awayUrl(8787, home)).toBeNull();
  expect(awayUrl(8787, { ...home, tailscale0: address('100.101.102.103') })).toBe(
    'http://100.101.102.103:8787',
  );
  // A broadband connection can use the same range, and an IPv6 address is no use to a TV.
  expect(awayUrl(8787, { wwan0: address('100.101.102.103') })).toBeNull();
  expect(awayUrl(8787, { tailscale0: address('fd7a:115c:a1e0::1', 'IPv6') })).toBeNull();
});
