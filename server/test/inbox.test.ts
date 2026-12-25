import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, expect, it, vi } from 'vitest';
import { makeVideo, startServer, type TestServer } from './helpers.js';

let server: TestServer;
let token: string;
let sample: string;
const inLibrary = (name: string) => path.join(server.library, name);
const drop = (name: string) => {
  const target = path.join(server.inbox, name);
  mkdirSync(path.dirname(target), { recursive: true });
  copyFileSync(sample, target);
  return target;
};
const review = async () => (await server.call('GET', '/review', token)).body;

beforeAll(async () => {
  server = await startServer();
  token = (await server.person('alex', true)).token;
  sample = path.join(server.inbox, '../new.mp4');
  await makeVideo(sample);
  mkdirSync(inLibrary('Films'));
});

it('files a film it recognises, with its subtitles, into the existing folder', async () => {
  const source = drop('Below.the.Ice.2021.1080p-GRP/Below.the.Ice.2021.1080p-GRP.mp4');
  writeFileSync(source.replace('.mp4', '.en.srt'), '1\n00:00:00,500 --> 00:00:01,000\nHello\n');
  await server.services.inbox.check();

  const folder = 'Films/Below the Ice (2021)';
  expect(existsSync(inLibrary(`${folder}/Below the Ice (2021).mp4`))).toBe(true);
  expect(existsSync(inLibrary(`${folder}/Below the Ice (2021).en.srt`))).toBe(true);
  expect(existsSync(path.dirname(source))).toBe(false);
  const { items } = (await server.call('GET', '/movies', token)).body;
  expect(items).toMatchObject([{ title: 'Below the Ice', matched: true }]);
  const movie = (await server.call('GET', `/movies/${items[0].id}`, token)).body;
  expect(movie.files[0].subtitleTracks).toMatchObject([{ label: 'English', position: null }]);
});

it('never replaces a film that is already there', async () => {
  const existing = inLibrary('Films/Ironwood (2020)/Ironwood (2020).mp4');
  mkdirSync(path.dirname(existing));
  writeFileSync(existing, 'the original');
  writeFileSync(existing.replace('.mp4', ' - SD.mp4'), 'another original');
  const source = drop('Ironwood (2020).mp4');
  await server.services.inbox.check();
  expect(readFileSync(existing, 'utf8')).toBe('the original');
  expect(existsSync(source)).toBe(true);
  expect((await review()).inbox).toMatchObject([{ status: 'failed', reason: /already in the library/ }]);
});

it('asks about anything uncertain, then files it as told', async () => {
  const source = drop('some episode.mp4');
  await server.services.inbox.check();
  const item = (await review()).inbox.find(
    (entry: { fileName: string }) => entry.fileName === 'some episode.mp4',
  );
  expect(item).toMatchObject({ status: 'needs-checking' });

  const file = (body: object) => server.call('POST', `/review/inbox/${item.id}/file`, token, body);
  expect((await file({ kind: 'show', tmdbId: 201 })).body.error.code).toBe('episode_needed');
  expect((await file({ kind: 'show', tmdbId: 201, seasonNumber: 1, episodeNumbers: [2] })).status).toBe(200);
  const target = inLibrary('TV Shows/Harbour Lights (2017)/Season 01/Harbour Lights - S01E02.mp4');
  await vi.waitFor(() => expect(existsSync(target)).toBe(true), 5000);
  expect(existsSync(source)).toBe(false);
  await vi.waitFor(async () => {
    const { episodes } = (await server.call('GET', '/search?q=low+tide', token)).body;
    expect(episodes).toHaveLength(1);
  }, 5000);
});

it('leaves a damaged file alone', async () => {
  writeFileSync(path.join(server.inbox, 'Deep Field (2024).mkv'), 'half a file');
  await server.services.inbox.check();
  const item = (await review()).inbox.find((entry: { fileName: string }) =>
    entry.fileName.startsWith('Deep'),
  );
  expect(item).toMatchObject({ status: 'failed', reason: /could not be read/ });
});
