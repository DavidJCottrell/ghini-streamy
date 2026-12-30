import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { judge } from '../src/metadata/warnings.js';
import { startServer, type TestServer } from './helpers.js';

const DOG = 153;
const CLOWNS = 201;
const LIGHTS = 202;
const SPIDERS = 203;

async function library(settings: Record<string, string> = {}, files = ['The Lantern Keeper (2019)']) {
  const server = await startServer(settings);
  for (const film of files) server.add(`Movies/${film}.mp4`);
  server.add('TV Shows/Harbour Lights (2017)/Season 01/Harbour Lights S01E01.mp4');
  await server.services.scanner.scan();
  const alex = await server.person('alex', true);
  const idOf = async (name: string) => {
    const { movies, shows } = (await server.call('GET', `/search?q=${name}`, alex.token)).body;
    return [...movies, ...shows][0].id as string;
  };
  const choose = (topicIds: number[], who = alex) => server.call('PUT', '/triggers', who.token, { topicIds });
  const warnings = async (id: string, who = alex) =>
    (await server.call('GET', `/titles/${id}/warnings?moments=true`, who.token)).body;
  return { server, alex, idOf, choose, warnings };
}

const copies = (server: TestServer) => path.join(server.config.dataDir, 'content-warnings');

/** Stands in for DoesTheDogDie.com. The test changes what it answers with. */
async function fakeSite() {
  const site = {
    asked: [] as string[],
    status: 200,
    items: [] as object[],
    stats: [] as object[] | undefined,
    url: '',
  };
  const web = createServer((request, response) => {
    const address = request.url ?? '';
    site.asked.push(address);
    response.writeHead(site.status, { 'content-type': 'application/json', 'retry-after': '120' });
    const topics = [{ id: DOG, name: 'a dog dies', keywords: null }];
    const body = address === '/topics' ? topics : address.includes('?tmdb=') ? site.items : null;
    response.end(JSON.stringify(body ?? (address.includes('ratings') ? [] : { topicItemStats: site.stats })));
  });
  await new Promise<void>((resolve) => web.listen(0, '127.0.0.1', resolve));
  afterAll(() => web.close());
  site.url = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
  return site;
}
const lantern = { id: 7, name: 'The Lantern Keeper', releaseYear: 2019, itemTypeId: 15, tmdbId: 101 };

describe('judging the votes', () => {
  it.each([
    [0, 0, 'unknown'],
    [1, 0, 'yes'],
    [5, 5, 'yes'],
    [0, 4, 'unclear'],
    [0, 5, 'no'],
    [2, 8, 'unclear'],
    [1, 58, 'no'],
  ])('%i yes and %i no is %s', (yes, no, answer) => {
    expect(judge(yes, no)).toBe(answer);
  });
});

it('warns each person about only what they chose', async () => {
  const { server, alex, idOf, choose, warnings } = await library({ DTDD_KEY: 'demo' });
  const film = await idOf('Lantern');
  const sam = await server.person('sam');
  expect(await warnings(film)).toEqual({ state: 'off', message: null, url: null, warnings: [] });

  await choose([CLOWNS, DOG, LIGHTS, SPIDERS, DOG]);
  const found = await warnings(film);
  expect(found).toMatchObject({
    state: 'ready',
    message: null,
    url: 'https://www.doesthedogdie.com/media/9101',
  });
  expect(found.warnings).toMatchObject([
    { name: 'A dog dies', answer: 'yes', yesVotes: 42, noVotes: 3 },
    { name: 'There are flashing lights', answer: 'unclear', yesVotes: 9, noVotes: 14 },
    { name: 'There are spiders', answer: 'unknown', yesVotes: 0, noVotes: 0, moments: null },
    { name: 'There are clowns', answer: 'no', yesVotes: 1, noVotes: 58 },
  ]);
  expect(found.warnings[0].moments).toEqual([
    {
      seasonNumber: null,
      episodeNumber: null,
      seconds: 2530,
      untilSeconds: null,
      cue: 'The storm starts',
      comment: 'Heard but not seen. It is over quickly.',
    },
    { seasonNumber: null, episodeNumber: null, seconds: 4205, untilSeconds: 4320, cue: null, comment: null },
  ]);
  // The most helpful first, whichever way its writer voted.
  expect(found.warnings[0].comments).toMatchObject([
    {
      text: expect.stringMatching(/^Very sudden, about forty two minutes in/),
      saysNo: false,
      episodeNumber: null,
    },
    { text: expect.stringMatching(/^The other dog/), saysNo: true },
    { text: 'Also mentioned near the end.', saysNo: false },
  ]);
  // Comments without a time anywhere still count.
  expect(found.warnings[1]).toMatchObject({ moments: [], comments: [{ saysNo: false }, { saysNo: false }] });
  expect(found.warnings[2].comments).toBeNull();

  const show = await warnings(await idOf('Harbour'));
  expect(show.warnings[0].moments).toMatchObject([
    { seasonNumber: 1, episodeNumber: 3, seconds: 1260 },
    { seasonNumber: 2, episodeNumber: 1, seconds: null },
  ]);

  const marks = async (item: string, who = alex) =>
    (await server.call('GET', `/items/${item}/warning-marks`, who.token)).body;
  expect(await marks(film)).toEqual({
    state: 'ready',
    marks: [
      { name: 'There are flashing lights', seconds: 50, untilSeconds: 80 },
      { name: 'A dog dies', seconds: 2520, untilSeconds: 2560 },
      { name: 'A dog dies', seconds: 4205, untilSeconds: 4320 },
    ],
    untimed: ['There are spiders'],
  });
  expect(await marks(film, sam)).toEqual({ state: 'off', marks: [], untimed: [] });
  expect((await server.call('GET', '/items/nothing/warning-marks', alex.token)).body.error.code).toBe(
    'not_found',
  );

  expect((await warnings(film, sam)).state).toBe('off');
  expect((await server.call('GET', '/triggers', sam.token)).body.chosen).toEqual([]);
  const mine = (await server.call('GET', '/triggers', alex.token)).body;
  expect(mine.chosen).toEqual([DOG, CLOWNS, LIGHTS, SPIDERS]);
  expect(mine.topics).toContainEqual({ id: DOG, name: 'A dog dies', keywords: 'dog death, canine death' });
  // Nothing an admin can list may give away what someone chose.
  expect(JSON.stringify((await server.call('GET', '/users', sam.token)).body)).not.toContain('trigger');

  await choose([]);
  expect((await warnings(film)).state).toBe('off');
  expect((await warnings('nothing')).error.code).toBe('not_found');
});

it('says so when a title is not known', async () => {
  const { idOf, choose, warnings } = await library({ DTDD_KEY: 'demo' }, [
    'Below the Ice (2021)',
    'Holiday Video',
  ]);
  await choose([DOG]);
  for (const name of ['Below', 'Holiday']) {
    const found = await warnings(await idOf(name));
    expect(found).toMatchObject({ state: 'unlisted', url: null, warnings: [{ answer: 'unknown' }] });
    expect(found.message).toMatch(/nothing is known/);
  }
});

it('does not trust a match that could be another title', async () => {
  const site = await fakeSite();
  const { server, idOf, choose, warnings } = await library({ DTDD_KEY: 'k', DTDD_URL: site.url });
  site.stats = [{ topicId: DOG, yesSum: 0, noSum: 90 }];
  await choose([DOG]);
  const film = await idOf('Lantern');
  const answerWith = async (...items: object[]) => {
    site.items = items;
    for (const name of readdirSync(copies(server))) {
      if (name.startsWith('movie')) writeFileSync(path.join(copies(server), name), '');
    }
    return (await warnings(film)).warnings[0].answer;
  };
  await warnings(film);
  expect(await answerWith({ ...lantern, itemTypeId: 16, itemTypeName: 'TV' })).toBe('unknown');
  expect(await answerWith({ ...lantern, tmdbId: 102 })).toBe('unknown');
  expect(await answerWith({ ...lantern, name: 'Something Else', releaseYear: 1980 })).toBe('unknown');
  expect(await answerWith(lantern, { ...lantern, id: 8 })).toBe('unknown');
  expect(await answerWith(lantern)).toBe('no');
  expect(await answerWith({ ...lantern, itemTypeId: 16 }, lantern)).toBe('no');

  // Half an answer is no answer.
  site.stats = [{ topicId: DOG, noSum: 90 }];
  expect(await answerWith(lantern)).toBe('unknown');
  site.stats = undefined;
  site.items = [lantern];
  for (const name of readdirSync(copies(server))) {
    if (name.startsWith('movie')) writeFileSync(path.join(copies(server), name), '');
  }
  expect(await warnings(film)).toMatchObject({ state: 'unavailable', warnings: [] });
});

it('keeps copies for a while, and says so when the site cannot be asked', async () => {
  const site = await fakeSite();
  site.items = [lantern];
  site.stats = [{ topicId: DOG, yesSum: 9, noSum: 1 }];
  const { server, idOf, choose, warnings } = await library({ DTDD_KEY: 'k', DTDD_URL: site.url });
  await choose([DOG]);
  const film = await idOf('Lantern');
  site.status = 500;
  expect(await warnings(film)).toMatchObject({ state: 'unavailable', warnings: [] });

  site.status = 200;
  await Promise.all([warnings(film), warnings(film)]);
  const asked = site.asked.length;
  expect((await warnings(film)).state).toBe('ready');
  expect(site.asked).toHaveLength(asked);
  expect(site.asked.filter((address) => address === '/items/7')).toHaveLength(1);

  const age = (days: number) => {
    for (const name of readdirSync(copies(server))) {
      const file = path.join(copies(server), name);
      const copy = JSON.parse(readFileSync(file, 'utf8'));
      writeFileSync(file, JSON.stringify({ ...copy, at: Date.now() - days * 86_400_000 }));
    }
  };
  // An older copy is better than nothing, until it is too old to keep.
  site.status = 429;
  age(20);
  expect((await warnings(film)).state).toBe('ready');
  const paused = site.asked.length;
  await warnings(film);
  expect(site.asked).toHaveLength(paused);
  age(29);
  expect(await warnings(film)).toMatchObject({ state: 'unavailable' });
  await server.services.warnings.cleanUp();
  expect(readdirSync(copies(server))).toEqual([]);
});

it('takes a key in the settings, and forgets everything when it is removed', async () => {
  const { server, alex, idOf, choose, warnings } = await library();
  const save = (warningsKey: string) => server.call('PATCH', '/admin/settings', alex.token, { warningsKey });
  const film = await idOf('Lantern');
  expect((await server.call('GET', '/triggers', alex.token)).body).toEqual({
    available: false,
    topics: [],
    chosen: [],
  });
  expect((await save('wrong')).body.error.code).toBe('warnings_key_rejected');
  expect((await save(' demo ')).body).toMatchObject({ warningsConfigured: true, tmdbConfigured: true });
  await choose([DOG]);
  expect((await warnings(film)).state).toBe('ready');
  expect(existsSync(copies(server))).toBe(true);

  expect((await save('')).body.warningsConfigured).toBe(false);
  expect(existsSync(copies(server))).toBe(false);
  // Someone who relies on the warnings must be told that they stopped.
  expect(await warnings(film)).toMatchObject({ state: 'unavailable', warnings: [] });
});
