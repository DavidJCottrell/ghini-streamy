import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { InjectOptions } from 'fastify';
import { afterAll } from 'vitest';
import { buildApp } from '../src/app.js';
import { type Config, loadConfig } from '../src/config.js';
import { createDemoTmdb } from '../src/demo/tmdb.js';
import { createDemoWarnings } from '../src/demo/warnings.js';
import { run } from '../src/util.js';

export function temporaryFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'ghini-'));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** Makes a short test video. `extra` holds the output's FFmpeg options. */
export async function makeVideo(file: string, extra: string[] = [], seconds = 2, inputs: string[] = []) {
  mkdirSync(path.dirname(file), { recursive: true });
  await run('ffmpeg', [
    ...['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=320x180:rate=24:duration=${seconds}`],
    ...['-f', 'lavfi', '-i', `sine=duration=${seconds}`, ...inputs, '-map', '0:v', '-map', '1:a'],
    ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', ...extra, file],
  ]);
}

export interface TestServer {
  config: Config;
  library: string;
  inbox: string;
  app: Awaited<ReturnType<typeof buildApp>>['app'];
  services: Awaited<ReturnType<typeof buildApp>>['services'];
  /** Copies the sample video into the library under a new name. */
  add: (name: string) => string;
  call: (method: string, url: string, token?: string | null, body?: object) => Promise<Answer>;
  /** Creates an account and returns its id and a token. */
  person: (username: string, isAdmin?: boolean) => Promise<{ id: string; token: string }>;
}

export interface Answer {
  status: number;
  // Tests check the contents themselves, so exact types would only get in the way.
  // biome-ignore lint/suspicious/noExplicitAny: see above
  body: any;
}

export async function startServer(settings: Record<string, string> = {}): Promise<TestServer> {
  const folder = temporaryFolder();
  const library = path.join(folder, 'library');
  const inbox = path.join(folder, 'inbox');
  const sample = path.join(folder, 'sample.mp4');
  for (const made of [library, inbox]) mkdirSync(made);
  await makeVideo(sample);

  const tmdb = createDemoTmdb(folder);
  await new Promise<void>((resolve) => tmdb.listen(0, '127.0.0.1', resolve));
  const address = `http://127.0.0.1:${(tmdb.address() as AddressInfo).port}`;
  const warnings = createDemoWarnings();
  await new Promise<void>((resolve) => warnings.listen(0, '127.0.0.1', resolve));
  const config = loadConfig({
    LOG_LEVEL: 'silent',
    DATA_DIR: path.join(folder, 'data'),
    MEDIA_DIRS: library,
    INBOX_DIR: inbox,
    INBOX_SETTLE_SECONDS: '0',
    TV_APP_RELEASE_URL: 'off',
    TMDB_TOKEN: 'demo',
    TMDB_URL: `${address}/3`,
    TMDB_IMAGE_URL: `${address}/images`,
    DTDD_URL: `http://127.0.0.1:${(warnings.address() as AddressInfo).port}`,
    ...settings,
  });
  const { app, services } = await buildApp(config);
  await app.ready();
  afterAll(async () => {
    await app.close();
    tmdb.close();
    warnings.close();
  });

  const call: TestServer['call'] = async (method, url, token, body) => {
    const response = await app.inject({
      method: method as NonNullable<InjectOptions['method']>,
      url: `/api/v1${url}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      ...(body ? { payload: body } : {}),
    });
    return { status: response.statusCode, body: response.json() };
  };
  return {
    config,
    library,
    inbox,
    app,
    services,
    call,
    add: (name) => {
      const target = path.join(library, name);
      mkdirSync(path.dirname(target), { recursive: true });
      cpSync(sample, target);
      return target;
    },
    person: async (username, isAdmin = false) => {
      const { id } = await services.accounts.create({
        username,
        displayName: username,
        password: 'long enough',
        isAdmin,
      });
      return { id, token: services.accounts.addDevice(id, 'tv', 'Test') };
    },
  };
}
