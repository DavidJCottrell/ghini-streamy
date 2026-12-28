import { mkdir, rename, writeFile } from 'node:fs/promises';
import { isIPv4 } from 'node:net';
import path from 'node:path';
import type { Config } from './config.js';
import { errorText, type Logger } from './util.js';

/**
 * Lets people watch away from home. Caddy, a separate program, answers the internet over https and
 * passes requests on to this server. This class tells Caddy which address the home has, and tells it
 * again when the broadband provider changes that address. Caddy notices the changed file by itself.
 */
export class AwayAccess {
  private address: string | null = null;

  constructor(
    private readonly config: Config,
    private readonly log: Logger,
  ) {}

  /** What to type in a browser away from home, or null when this is switched off or not known yet. */
  get url(): string | null {
    return this.address && `https://${this.address}`;
  }

  /** Looks up the home's address. Being offline is normal, so this never fails. */
  async check(): Promise<void> {
    const { awayDir, awayLookupUrl, port } = this.config;
    if (!awayDir) return;
    try {
      const response = await fetch(awayLookupUrl, { signal: AbortSignal.timeout(20_000) });
      const address = /^ip=(.+)$/m.exec(await response.text())?.[1] ?? '';
      if (!response.ok || !isIPv4(address)) throw new Error('The answer had no address in it');
      if (address === this.address) return;

      await mkdir(awayDir, { recursive: true });
      const file = path.join(awayDir, 'Caddyfile');
      await writeFile(`${file}.new`, caddyfile(address, port));
      await rename(`${file}.new`, file);
      this.address = address;
      this.log.info({}, 'Found the address to use away from home');
    } catch (error) {
      this.log.warn({ reason: errorText(error) }, 'Could not look up the address to use away from home');
    }
  }
}

/**
 * Let's Encrypt only gives an address without a name a certificate that lasts six days, which Caddy
 * renews. It checks the address on port 443, so that is the only port the router has to open.
 */
const caddyfile = (address: string, port: number): string => `{
	admin off
	auto_https disable_redirects
	# Browsers do not say which address they want when it has no name.
	default_sni ${address}
	# HTTP/3 uses another kind of port, which the router does not open.
	servers {
		protocols h1 h2
	}
}

https://${address} {
	tls {
		issuer acme {
			profile shortlived
			disable_http_challenge
		}
	}
	encode zstd gzip
	header {
		X-Content-Type-Options nosniff
		X-Frame-Options DENY
		X-Robots-Tag noindex
		Referrer-Policy no-referrer
	}
	reverse_proxy 127.0.0.1:${port}
}
`;
