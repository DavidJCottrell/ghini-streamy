import { createServer, type Server } from 'node:http';
import { FILMS, SHOWS } from './catalogue.js';

const TOPICS = [
  { id: 153, name: 'a dog dies', keywords: 'dog death, canine death' },
  { id: 201, name: 'there are clowns', keywords: 'clown, circus' },
  { id: 202, name: 'there are flashing lights', keywords: 'strobe, epilepsy' },
  { id: 203, name: 'there are spiders', keywords: 'spider, arachnophobia' },
  { id: 204, name: 'someone breaks a bone', keywords: 'fracture, broken arm, broken leg' },
  { id: 205, name: 'there are sudden loud noises', keywords: 'jump scare' },
  { id: 206, name: 'someone is buried alive', keywords: 'claustrophobia' },
  { id: 207, name: 'a plane crashes', keywords: 'flying, aeroplane' },
];

/** Yes and no votes by TMDB number and topic. Below the Ice (104) is missing altogether. */
const VOTES: Record<number, Record<number, [yes: number, no: number]>> = {
  101: { 153: [42, 3], 201: [1, 58], 202: [9, 14] },
  102: { 153: [0, 31], 201: [0, 2] },
  201: { 153: [17, 2], 201: [0, 25] },
};

const unset = { index1: -1, index2: -1, safePosition1: 0, safePosition2: 0, safePosition3: 0 };
const MOMENTS: Record<string, object[]> = {
  '101-153': [
    {
      ...unset,
      position1: 1,
      position2: 10,
      position3: 5,
      safePosition1: 1,
      safePosition2: 12,
      yes: 1,
      no: 0,
    },
    {
      ...unset,
      position1: 0,
      position2: 42,
      position3: 10,
      yes: 1,
      no: 0,
      cueDescription: 'The storm starts',
      triggerDescription: 'Heard but not seen. It is over quickly.',
    },
    { ...unset, position1: 0, position2: 0, position3: 0, yes: 0, no: 1, cueDescription: null },
    {
      ...unset,
      yes: 0,
      no: 1,
      voteSum: 2,
      triggerDescription: 'The other dog, the one in the boat, is fine at the end.',
    },
    {
      ...unset,
      yes: 1,
      no: 0,
      voteSum: 26,
      triggerDescription:
        'Very sudden, about forty two minutes in, just after she drops the lamp on the stairs. Skip from 42:00 to 42:40 and you will not miss anything.',
    },
    { ...unset, yes: 1, no: 0, voteSum: 1, triggerDescription: 'Also mentioned near the end.' },
  ],
  '101-202': [
    {
      ...unset,
      yes: 1,
      no: 0,
      voteSum: 4,
      triggerDescription: 'The lighthouse beam sweeps the room for most of the last half hour.',
    },
    {
      ...unset,
      yes: 1,
      no: 0,
      voteSum: 2,
      // Early enough to be inside the short demo film.
      triggerDescription: 'A first burst from 0:00:50 to 0:01:20.',
    },
  ],
  '201-153': [
    { ...unset, index1: 1, index2: 3, position1: 0, position2: 21, position3: 0, yes: 1, no: 0 },
    { ...unset, index1: 2, index2: 1, position1: 0, position2: 0, position3: 0, yes: 1, no: 0 },
  ],
};

/** Answers like DoesTheDogDie.com for the made-up titles. The key is "demo". */
export function createDemoWarnings(): Server {
  const summary = (id: number, itemTypeId: number, name: string, releaseYear: number) => ({
    id: id + 9000,
    name,
    releaseYear,
    itemTypeId,
    itemTypeName: itemTypeId === 15 ? 'Movie' : 'TV',
    tmdbId: id,
  });
  const items = [
    ...FILMS.map((film) => summary(film.id, 15, film.title, film.year)),
    ...SHOWS.map((show) => summary(show.id, 16, show.title, show.year)),
  ].filter((item) => item.tmdbId !== 104);

  const answer = (url: URL): unknown => {
    if (url.pathname === '/topics') return TOPICS;
    if (url.pathname === '/items') {
      return items.filter((item) => item.tmdbId === Number(url.searchParams.get('tmdb')));
    }
    const [, id, ratings] = /^\/items\/(\d+)(\/ratings)?$/.exec(url.pathname) ?? [];
    const item = items.find((candidate) => candidate.id === Number(id));
    if (!item) return null;
    if (ratings) return MOMENTS[`${item.tmdbId}-${url.searchParams.get('topicId')}`] ?? [];
    const topicItemStats = Object.entries(VOTES[item.tmdbId] ?? {}).map(([topicId, [yesSum, noSum]]) => ({
      topicId: Number(topicId),
      yesSum,
      noSum,
    }));
    return { ...item, topicItemStats };
  };

  return createServer((request, response) => {
    const signedIn = request.headers['x-api-key'] === 'demo';
    const result = signedIn ? answer(new URL(request.url ?? '/', 'http://localhost')) : null;
    response.writeHead(signedIn ? (result ? 200 : 404) : 401, { 'content-type': 'application/json' });
    response.end(JSON.stringify(result ?? { error: signedIn ? 'not_found' : 'invalid_api_key' }));
  });
}
