import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { VERSION } from '../src/version.js';
import { startServer, temporaryFolder } from './helpers.js';

const note = (dataDir: string) =>
  JSON.parse(readFileSync(path.join(dataDir, 'updates', 'server.json'), 'utf8'));

it('tells the updater when it is a good moment, and shows what the updater found', async () => {
  const updates = temporaryFolder();
  const { call, config, person, services } = await startServer({ UPDATES_DIR: updates });
  const admin = (await person('alex', true)).token;
  const sam = (await person('sam')).token;
  const found = (report: object) => writeFileSync(path.join(updates, 'status.json'), JSON.stringify(report));
  await services.updates.start();
  expect(note(config.dataDir)).toMatchObject({ busy: false, automatic: true });

  expect((await call('GET', '/admin/updates', sam)).status).toBe(403);
  const first = (await call('GET', '/admin/updates', admin)).body;
  expect(first).toMatchObject({ version: VERSION, automatic: true, state: 'current', checkedAt: null });
  expect(Date.now() - Date.parse(first.updatedAt)).toBeLessThan(60_000);

  const checkedAt = '2026-01-02T03:04:05Z';
  found({ state: 'waiting', newVersion: '9.9.9', checkedAt });
  expect((await call('GET', '/admin/updates', admin)).body).toMatchObject({
    state: 'waiting',
    newVersion: '9.9.9',
    checkedAt,
  });
  // Written before this version was installed by hand.
  found({ state: 'needs-setup', newVersion: VERSION, checkedAt });
  expect((await call('GET', '/admin/updates', admin)).body).toMatchObject({
    state: 'current',
    newVersion: null,
  });

  const off = await call('PUT', '/admin/updates', admin, { automatic: false });
  expect(off.body.automatic).toBe(false);
  // Someone has just used it.
  expect(note(config.dataDir)).toMatchObject({ busy: true, automatic: false });
});

it('is busy while a film plays, and until two minutes after it was last used', async () => {
  const { services, person, call } = await startServer();
  expect(services.updates.busy).toBe(false);
  await call('GET', '/server');
  expect(services.updates.busy).toBe(false);
  await call('GET', '/home', (await person('alex')).token);
  expect(services.updates.busy).toBe(true);

  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 121_000 });
  expect(services.updates.busy).toBe(false);
  const playing = vi.spyOn(services.playbacks, 'busy', 'get').mockReturnValue(true);
  expect(services.updates.busy).toBe(true);
  playing.mockRestore();
  vi.useRealTimers();
});

it('says so when automatic updates are not set up', async () => {
  const { call, person } = await startServer();
  const { token } = await person('alex', true);
  expect((await call('GET', '/admin/updates', token)).body.automatic).toBeNull();
  expect((await call('PUT', '/admin/updates', token, { automatic: true })).status).toBe(409);
});
