import { cpSync, mkdirSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import { startServer, type TestServer, temporaryFolder } from './helpers.js';

const place = path.join(temporaryFolder(), 'Videos');
const outside = path.join(temporaryFolder(), 'secret');
let server: TestServer;
let alex: { id: string; token: string };
const get = async (url: string) => (await server.call('GET', url, alex.token)).body;
const browse = (folder: string, token = alex.token) =>
  server.call('GET', `/admin/folders?path=${encodeURIComponent(folder)}`, token);
const add = (folder: string) => server.call('POST', '/admin/media-folders', alex.token, { path: folder });
const remove = (folder: string) =>
  server.call('DELETE', `/admin/media-folders?path=${encodeURIComponent(folder)}`, alex.token);
const titles = async () => {
  await server.services.scanner.scan();
  return (await get('/movies')).items.map((movie: { title: string }) => movie.title);
};

beforeAll(async () => {
  for (const folder of ['Films/Old', '.private', 'Empty'])
    mkdirSync(path.join(place, folder), { recursive: true });
  mkdirSync(outside);
  symlinkSync(outside, path.join(place, 'link'));
  server = await startServer({
    MEDIA_NAME: 'Films drive',
    MEDIA_PLACES: `Videos=${place},Gone=/no/such/place`,
  });
  alex = await server.person('alex', true);
  cpSync(server.add('The Lantern Keeper (2019).mp4'), path.join(place, 'Films/Orbit of Two (2022).mp4'));
});

it('shows only the places it was given', async () => {
  expect((await get('/admin/folders')).folders).toEqual([{ name: 'Videos', path: place }]);
  const { body } = await browse(place);
  expect(body.folders.map((folder: { name: string }) => folder.name)).toEqual(['Empty', 'Films']);
  expect((await browse(path.join(place, 'Films'))).body).toMatchObject({
    name: 'Videos / Films',
    parent: place,
    videoCount: 1,
    unavailable: null,
  });
  const forbidden = [
    '/',
    outside,
    `${place}/..`,
    `${place}/../secret`,
    `${place}/link`,
    `${place}/.private`,
    `${place}2`,
    'Films',
  ];
  for (const folder of forbidden) {
    expect((await browse(folder)).status, folder).toBe(404);
    expect((await add(folder)).status, folder).toBe(404);
  }
});

it('is for admins only', async () => {
  const sam = await server.person('sam');
  expect((await browse(place, sam.token)).status).toBe(403);
  const answer = await server.call('POST', '/admin/media-folders', sam.token, { path: place });
  expect(answer.status).toBe(403);
});

it('adds a folder, and keeps progress when it is removed and added again', async () => {
  const films = path.join(place, 'Films');
  expect((await add(films)).status).toBe(200);
  expect(await titles()).toEqual(['The Lantern Keeper', 'Orbit of Two']);
  const film = (await get('/movies')).items[1];
  await server.call('PUT', `/items/${film.id}/watched`, alex.token, { watched: true });

  expect((await get('/admin/status')).mediaFolders).toMatchObject([
    { name: 'Films drive', removable: false },
    { name: 'Videos / Films', path: films, removable: true, available: true },
  ]);
  for (const folder of [films, path.join(films, 'Old'), place]) expect((await add(folder)).status).toBe(409);

  expect((await remove(films)).status).toBe(200);
  expect((await remove(films)).status).toBe(404);
  expect((await remove(server.library)).status).toBe(404);
  expect(await titles()).toEqual(['The Lantern Keeper']);
  await add(films);
  expect(await titles()).toHaveLength(2);
  expect((await get(`/movies/${film.id}`)).watchState.watched).toBe(true);
});

it('refuses the main folder when it can also be reached another way', async () => {
  const main = path.join(place, 'Films');
  const other = await startServer({ MEDIA_PLACES: `Videos=${place}`, MEDIA_ALSO_AT: main });
  const { token } = await other.person('alex', true);
  for (const folder of [main, path.join(main, 'Old'), place]) {
    expect((await other.call('POST', '/admin/media-folders', token, { path: folder })).status).toBe(409);
  }
});
