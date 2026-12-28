import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { readFile, utimes } from 'node:fs/promises';
import path from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import { probe } from '../src/media/probe.js';
import { makeVideo, startServer, type TestServer } from './helpers.js';

const SECONDS = 4;
let server: TestServer;
let token: string;
let films: Record<string, string>;
let folder: string;

beforeAll(async () => {
  server = await startServer();
  token = (await server.person('alex')).token;
  folder = path.join(server.config.dataDir, 'downloads');
  const file = (name: string) => path.join(server.library, name);
  await Promise.all([
    makeVideo(file('Simple (2001).mp4')),
    makeVideo(file('Wrapped (2002).mkv'), ['-c:a', 'ac3', '-ac', '6'], SECONDS),
    makeVideo(file('Vidéo "Old" (2004).avi'), ['-c:v', 'mpeg4', '-c:a', 'mp3'], SECONDS),
    makeVideo(file('Broken (2005).mkv'), [], SECONDS),
    makeVideo(file('Cancelled (2006).avi'), ['-c:v', 'mpeg4'], SECONDS),
  ]);
  await server.services.scanner.scan();
  writeFileSync(file('Broken (2005).mkv'), 'no longer a video');
  const { items } = (await server.call('GET', '/movies', token)).body;
  films = Object.fromEntries(
    items.map((film: { title: string; id: string }) => [film.title.split(' ')[0], film.id]),
  );
});

const ask = async (method: string, title: string) =>
  (await server.call(method, `/items/${films[title]}/download`, token)).body;

async function finished(title: string) {
  await ask('POST', title);
  return expect
    .poll(() => ask('GET', title), { timeout: 20_000 })
    .toSatisfy(({ state }) => state === 'ready' || state === 'failed')
    .then(() => ask('GET', title));
}
const fetchFile = (url: string, headers = {}) => server.app.inject({ method: 'GET', url, headers });

it('sends a file that already suits a phone as it is', async () => {
  const status = await ask('GET', 'Simple');
  const original = await readFile(path.join(server.library, 'Simple (2001).mp4'));
  expect(status).toMatchObject({ state: 'ready', bytes: original.length });
  const response = await fetchFile(status.url);
  expect(response.rawPayload.equals(original)).toBe(true);
  expect(response.headers['content-type']).toBe('video/mp4');
  expect(response.headers['content-disposition']).toContain('attachment; filename="Simple.mp4"');
  expect((await fetchFile(status.url, { range: 'bytes=0-9' })).statusCode).toBe(206);
});

it.each([
  ['Wrapped', 'keeps the picture and converts the sound'],
  ['Vidéo', 'converts an old picture'],
])('%s: %s', async (title) => {
  expect((await ask('GET', title)).state).toBe('none');
  const status = await finished(title);
  expect(status.state).toBe('ready');
  const response = await fetchFile(status.url);
  expect(response.rawPayload).toHaveLength(status.bytes);

  const copy = path.join(server.config.dataDir, 'copy.mp4');
  writeFileSync(copy, response.rawPayload);
  const info = await probe(server.config, copy);
  expect(info).toMatchObject({ container: 'mp4', video: { codec: 'h264' } });
  expect(info.audio).toMatchObject([{ codec: 'aac' }]);
  expect(info.audio[0]!.channels).toBeLessThanOrEqual(2);
  expect(info.durationSeconds).toBeCloseTo(SECONDS, 0);
});

it('copes with any letters in a name', async () => {
  const { url } = await finished('Vidéo');
  const header = (await fetchFile(url)).headers['content-disposition'] as string;
  expect(header).toContain("filename*=UTF-8''Vid%C3%A9o");
  expect(header).toMatch(/^[\x20-\x7e]+$/);
});

it('explains a failure and can try again', async () => {
  const status = await finished('Broken');
  expect(status).toMatchObject({ state: 'failed', url: null });
  expect(status.message).toContain('could not be prepared');
  expect(['waiting', 'preparing']).toContain((await ask('POST', 'Broken')).state);
});

it('can be cancelled without leaving anything behind', async () => {
  await ask('POST', 'Cancelled');
  expect((await ask('DELETE', 'Cancelled')).state).toBe('none');
  await finished('Broken');
  expect((await ask('GET', 'Cancelled')).state).toBe('none');
  expect(readdirSync(folder).filter((name) => name.endsWith('.part'))).toEqual([]);
});

it('deletes copies a day after they were last fetched, but never the original', async () => {
  const { url } = await finished('Wrapped');
  const name = readdirSync(folder)[0]!;
  const longAgo = new Date(Date.now() - 25 * 60 * 60 * 1000);
  for (const file of readdirSync(folder)) await utimes(path.join(folder, file), longAgo, longAgo);
  const original = path.join(server.library, 'Simple (2001).mp4');
  await utimes(original, longAgo, longAgo);

  // Fetching one keeps it.
  await fetchFile(url);
  await server.services.downloads.cleanUp();
  expect(readdirSync(folder)).toHaveLength(1);
  for (const file of readdirSync(folder)) await utimes(path.join(folder, file), longAgo, longAgo);
  await server.services.downloads.cleanUp();
  expect(existsSync(path.join(folder, name))).toBe(false);
  expect((await fetchFile(url)).statusCode).toBe(404);
  expect(existsSync(original)).toBe(true);
});

it('is only for people who are signed in', async () => {
  expect((await server.call('POST', `/items/${films.Wrapped}/download`)).status).toBe(401);
  expect((await fetchFile('/download/made-up/video.mp4')).statusCode).toBe(404);
});
