import { hostname } from 'node:os';
import { Bonjour } from 'bonjour-service';
import { errorText, type Logger } from './util.js';

/** Lets the TV app find the server on the home network without typing an address. */
export function advertise(port: number, log: Logger): () => void {
  const failed = (error: unknown) =>
    log.warn({ reason: errorText(error) }, 'Cannot be found by name on this network');
  const bonjour = new Bonjour({}, failed);
  const service = bonjour.publish({
    name: `GhiniStreamy on ${hostname()}`,
    type: 'ghinistreamy',
    port,
    txt: { apiVersion: '1' },
  });
  service.on('error', failed);
  return () => bonjour.unpublishAll(() => bonjour.destroy());
}
