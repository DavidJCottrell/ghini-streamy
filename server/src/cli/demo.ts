import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { makeDemoMedia } from '../demo/media.js';
import { createDemoTmdb } from '../demo/tmdb.js';
import { createDemoWarnings } from '../demo/warnings.js';
import { advertise } from '../discovery.js';

/** Starts the server with a made-up library and two accounts, for trying things out. */
const PASSWORD = 'demo-password';
const folder = path.resolve(process.env.DEMO_DIR ?? 'demo-data');
const pictures = path.join(folder, 'pictures');

const tmdb = createDemoTmdb(pictures);
await new Promise<void>((resolve) => tmdb.listen(0, '127.0.0.1', resolve));
const address = `http://127.0.0.1:${(tmdb.address() as AddressInfo).port}`;
const warnings = createDemoWarnings();
await new Promise<void>((resolve) => warnings.listen(0, '127.0.0.1', resolve));

const config = loadConfig({
  LOG_LEVEL: 'warn',
  TV_APP_RELEASE_URL: 'off',
  ...process.env,
  DATA_DIR: path.join(folder, 'data'),
  MEDIA_DIRS: path.join(folder, 'library'),
  INBOX_DIR: path.join(folder, 'inbox'),
  INBOX_SETTLE_SECONDS: '2',
  TMDB_TOKEN: 'demo',
  TMDB_URL: `${address}/3`,
  TMDB_IMAGE_URL: `${address}/images`,
  DTDD_KEY: 'demo',
  DTDD_URL: `http://127.0.0.1:${(warnings.address() as AddressInfo).port}`,
});

console.log('Making the demo films. This takes a minute the first time.');
await makeDemoMedia(config, pictures);

const { app, services } = await buildApp(config);
const { accounts, library } = services;
await services.scanner.scan();

if (accounts.setupRequired()) {
  const alex = await accounts.setup({ username: 'alex', displayName: 'Alex', password: PASSWORD });
  const sam = await accounts.create({ username: 'sam', displayName: 'Sam', password: PASSWORD });
  // Some history, so the home screen has something to show.
  const [first, second, third] = library.listMovies(alex.id, { sort: 'title' }).items;
  const [show] = library.listShows(alex.id, {}).items;
  const episodes = library.show(alex.id, show!.id).seasons[0]!.episodes;
  library.setWatched(alex.id, first!.id, true);
  library.setWatched(alex.id, episodes[0]!.id, true);
  library.saveProgress(alex.id, second!.id, 45, 120);
  library.saveProgress(sam.id, third!.id, 60, 120);
  library.setWatched(sam.id, episodes[0]!.id, true);
  library.saveProgress(sam.id, episodes[1]!.id, 20, 60);
}

await app.listen({ host: config.host, port: config.port });
const stopAdvertising = advertise(config.port, app.log);
await services.start();
console.log(`
The demo is running at http://localhost:${config.port}
Sign in as "alex" (an admin) or "sam". The password for both is "${PASSWORD}".
Press Ctrl+C to stop. Delete ${folder} to start afresh.`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    stopAdvertising();
    tmdb.close();
    warnings.close();
    app.close().finally(() => process.exit(0));
  });
}
