import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import { startServer, type TestServer } from './helpers.js';

let server: TestServer;
let alex: { id: string; token: string };
let sam: { id: string; token: string };
const get = async (url: string, who = alex) => (await server.call('GET', url, who.token)).body;

beforeAll(async () => {
  server = await startServer();
  alex = await server.person('alex', true);
  sam = await server.person('sam');
  server.add('Movies/The Lantern Keeper (2019).mp4');
  server.add('Movies/Orbit.of.Two.2022.1080p.mp4');
  server.add('Movies/The Lantern Keeper (2019) sample.mp4');
  server.add('Movies/xyzzy.mp4');
  for (const episode of ['S01E01', 'S01E02', 'S01E03E04', 'S02E01']) {
    server.add(`TV/Harbour Lights/Season ${episode.slice(2, 3)}/Harbour Lights ${episode}.mp4`);
  }
  writeFileSync(path.join(server.library, 'Movies/broken.mkv'), 'this is not a video');
  await server.services.scanner.scan();
});

it('finds films and shows, with their details', async () => {
  const { items, total } = await get('/movies');
  expect(total).toBe(3);
  expect(items.map((movie: { title: string }) => movie.title)).toEqual([
    'The Lantern Keeper',
    'Orbit of Two',
    'xyzzy',
  ]);
  expect(items[0]).toMatchObject({ year: 2019, certification: '12', matched: true });
  expect(items[2]).toMatchObject({ matched: false, poster: null });

  const show = (await get('/shows')).items[0];
  expect(show).toMatchObject({ title: 'Harbour Lights', seasonCount: 2, episodeCount: 5 });
  const detail = await get(`/shows/${show.id}`);
  expect(detail.seasons[0].episodes.map((episode: { title: string }) => episode.title)).toEqual([
    'The Ferry',
    'Low Tide',
    'What the Nets Brought',
    'Fog Signal',
  ]);
  expect((await get('/genres?kind=show')).map((genre: { name: string }) => genre.name)).toEqual([
    'Crime',
    'Drama',
  ]);
});

it('reports what needs a person', async () => {
  expect((await get('/review')).titles).toMatchObject([{ title: 'xyzzy', fileNames: ['xyzzy.mp4'] }]);
  const { scan } = await get('/admin/status');
  expect(scan.problems.map((problem: { path: string }) => path.basename(problem.path))).toEqual([
    'broken.mkv',
  ]);
  const report = await get('/admin/format-report');
  expect(report).toMatchObject({ fileCount: 7, containers: [{ name: 'mp4', files: 7 }] });
  expect(report.unreadable).toHaveLength(1);
});

it('searches names, cast and episodes', async () => {
  expect((await get('/search?q=lantern')).movies).toHaveLength(1);
  expect((await get('/search?q=priya+marsh')).movies.length).toBeGreaterThan(0);
  expect((await get('/search?q=low+tide')).episodes).toMatchObject([{ seasonNumber: 1, episodeNumber: 2 }]);
  expect(await get('/search?q=%25')).toEqual({ movies: [], shows: [], episodes: [] });
});

it('remembers progress for each person', async () => {
  const [film] = (await get('/movies')).items;
  const playback = await server.call('POST', '/playbacks', alex.token, {
    itemId: film.id,
    capabilities: { containers: ['mp4'], videoCodecs: ['h264'], audioCodecs: ['aac'], hdr: [] },
  });
  const report = (positionSeconds: number, who = alex) =>
    server.call('POST', `/playbacks/${playback.body.id}/progress`, who.token, { positionSeconds });
  expect((await report(1, sam)).status).toBe(404);
  await report(1);
  expect((await get('/home')).continueWatching).toMatchObject([{ id: film.id }]);
  expect((await get('/home', sam)).continueWatching).toEqual([]);
  await report(1.95);
  expect((await get('/home')).continueWatching).toEqual([]);
  expect((await get(`/movies/${film.id}`)).watchState).toMatchObject({ watched: true, positionSeconds: 0 });
  expect((await get('/movies?watched=false')).total).toBe(2);
});

it('knows which episode is next', async () => {
  const [show] = (await get('/shows')).items;
  const { seasons, nextEpisode } = await get(`/shows/${show.id}`);
  const [first, second] = seasons[0].episodes;
  expect(nextEpisode.id).toBe(first.id);
  await server.call('PUT', `/items/${first.id}/watched`, alex.token, { watched: true });
  expect((await get('/home')).nextUp).toMatchObject([{ id: second.id }]);
  expect(await get(`/episodes/${second.id}`)).toMatchObject({ previousEpisodeId: first.id });

  await server.call('PUT', `/items/${show.id}/watched`, alex.token, { watched: true });
  expect((await get('/home')).nextUp).toEqual([]);
  expect((await get('/shows')).items[0].watchedCount).toBe(5);
});

it('keeps separate favorites for each person', async () => {
  const [film] = (await get('/movies')).items;
  const [show] = (await get('/shows')).items;
  const episode = (await get(`/shows/${show.id}`)).seasons[0].episodes[0];
  const set = (id: string, favorite: boolean) =>
    server.call('PUT', `/titles/${id}/favorite`, alex.token, { favorite });
  const ids = async (who = alex) => (await get('/favorites', who)).map((title: { id: string }) => title.id);
  expect(await ids()).toEqual([]);

  for (const id of [film.id, show.id, film.id]) expect((await set(id, true)).status).toBe(200);
  expect(await ids()).toEqual([show.id, film.id]);
  expect(await get(`/movies/${film.id}`)).toMatchObject({ favorite: true });
  expect(await get(`/shows/${show.id}`)).toMatchObject({ favorite: true });
  expect(await ids(sam)).toEqual([]);
  expect(await get(`/movies/${film.id}`, sam)).toMatchObject({ favorite: false });

  expect((await set(episode.id, true)).status).toBe(404);
  await set(show.id, false);
  expect(await ids()).toEqual([film.id]);
});

it('keeps everything when the drive is unplugged', async () => {
  const before = (await get('/movies')).total;
  renameSync(server.library, `${server.library}-away`);
  await server.services.scanner.scan();
  expect((await get('/movies')).total).toBe(before);
  expect((await get('/admin/status')).mediaFolders[0].available).toBe(false);
  renameSync(`${server.library}-away`, server.library);
  await server.services.scanner.scan();
  expect((await get('/movies')).total).toBe(before);
});

it('hides a removed film, and brings it back with its progress', async () => {
  const file = path.join(server.library, 'Movies/The Lantern Keeper (2019).mp4');
  renameSync(file, `${file}.away`);
  await server.services.scanner.scan();
  expect((await get('/movies')).total).toBe(2);
  renameSync(`${file}.away`, file);
  await server.services.scanner.scan();
  expect((await get('/movies')).items[0].watchState.watched).toBe(true);
});

it('joins two copies of a film once both are identified', async () => {
  const [{ id }] = (await get('/review')).titles;
  await server.call('PUT', `/titles/${id}/favorite`, alex.token, { favorite: true });
  const corrected = await server.call('POST', `/titles/${id}/match`, alex.token, { tmdbId: 102 });
  const movie = await get(`/movies/${corrected.body.id}`);
  expect(movie).toMatchObject({ title: 'Orbit of Two', matched: true });
  expect(movie.files).toHaveLength(2);
  expect(movie.favorite).toBe(true);
  // The correction must survive the next scan.
  await server.services.scanner.scan();
  expect((await get('/movies')).total).toBe(2);
});

it('never changes the files in the library', () => {
  const names = readdirSync(server.library, { recursive: true }).filter((name) =>
    /\.\w+$/.test(String(name)),
  );
  expect(names).toHaveLength(9);
  expect(readFileSync(path.join(server.library, 'Movies/broken.mkv'), 'utf8')).toBe('this is not a video');
  expect(existsSync(path.join(server.library, 'data'))).toBe(false);
});
