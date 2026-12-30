import { networkInterfaces } from 'node:os';

type Interfaces = ReturnType<typeof networkInterfaces>;

/** Tailscale gives each machine an address from 100.64.0.0 to 100.127.255.255, which never changes. */
const isTailscale = (address: string): boolean => {
  const [first, second = 0] = address.split('.').map(Number);
  return first === 100 && second >= 64 && second <= 127;
};

/**
 * What to open away from home, or null when this computer is not on a Tailscale network. Some broadband
 * providers use the same range of addresses, so the name of the connection has to match too.
 */
export function awayUrl(port: number, interfaces: Interfaces = networkInterfaces()): string | null {
  const found = Object.entries(interfaces)
    .filter(([name]) => name.startsWith('tailscale'))
    .flatMap(([, addresses]) => addresses ?? [])
    .find(({ family, address }) => family === 'IPv4' && isTailscale(address));
  return found ? `http://${found.address}:${port}` : null;
}
