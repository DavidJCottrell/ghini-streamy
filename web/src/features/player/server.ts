import { client, unwrap } from '../../api/client';
import type { PlayerServer } from './playerSession';

export const playerServer: PlayerServer = {
  start: (body) => unwrap(client.POST('/api/v1/playbacks', { body })),
  progress: (id, positionSeconds, paused) =>
    unwrap(
      client.POST('/api/v1/playbacks/{id}/progress', {
        params: { path: { id } },
        body: { positionSeconds, paused },
      }),
    ),
  stop: (id, positionSeconds) =>
    unwrap(
      client.POST('/api/v1/playbacks/{id}/stop', {
        params: { path: { id } },
        body: { positionSeconds },
        keepalive: true,
      }),
    ),
  stopOnExit: (id, positionSeconds) => {
    const body = new Blob([JSON.stringify({ positionSeconds })], { type: 'application/json' });
    navigator.sendBeacon(`/api/v1/playbacks/${encodeURIComponent(id)}/stop`, body);
  },
};
