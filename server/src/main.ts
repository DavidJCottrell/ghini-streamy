import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { advertise } from './discovery.js';

const config = loadConfig();
const { app, services } = await buildApp(config);
if (config.mediaDirs.length === 0) {
  app.log.warn('No media folders are set, so the library will be empty. Set MEDIA_DIRS.');
}
await app.listen({ host: config.host, port: config.port });
const stopAdvertising = advertise(config.port, app.log);
await services.start();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    stopAdvertising();
    app.close().finally(() => process.exit(0));
  });
}
