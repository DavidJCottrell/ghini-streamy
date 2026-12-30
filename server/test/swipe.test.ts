import { beforeAll, expect, it } from 'vitest';
import type { LiveEvent, SwipeCard } from '../src/api/schemas.js';
import { startServer, type TestServer } from './helpers.js';

let server: TestServer;
let alex: { id: string; token: string };
let sam: { id: string; token: string };
let groupId: string;

beforeAll(async () => {
  server = await startServer();
  alex = await server.person('alex');
  sam = await server.person('sam');
  for (const film of [
    'The Lantern Keeper (2019)',
    'Below the Ice (2021)',
    'Deep Field (2024)',
    'Ironwood (2020)',
  ]) {
    server.add(`Movies/${film}.mp4`);
  }
  await server.services.scanner.scan();
  groupId = (await server.call('POST', '/groups', alex.token, { name: 'Us' })).body.id;
  await server.call('POST', `/groups/${groupId}/invitations`, alex.token, { username: 'sam' });
  await server.call('POST', `/groups/${groupId}/accept`, sam.token);
});

const start = (filters = {}) => server.call('POST', '/swipe/rounds', alex.token, { groupId, filters });

it('finds the films both people like, without giving anything away before that', async () => {
  const heard: LiveEvent[] = [];
  server.services.events.subscribe(sam.id, (event) => heard.push(event));
  const round = (await start()).body;
  expect(round).toMatchObject({ cardCount: 4, matchCount: 0, status: 'open' });

  const cards = async (who: typeof alex): Promise<SwipeCard[]> =>
    (await server.call('GET', `/swipe/rounds/${round.id}/cards`, who.token)).body.cards;
  const [one, two] = await cards(alex);
  expect((await cards(sam)).map(({ id }) => id)).toEqual((await cards(alex)).map(({ id }) => id));

  const vote = async (who: typeof alex, card: SwipeCard, like: boolean) =>
    (await server.call('PUT', `/swipe/rounds/${round.id}/votes/${card.id}`, who.token, { like })).body;
  expect((await vote(alex, one!, true)).matched).toBe(false);
  expect((await vote(alex, two!, true)).matched).toBe(false);
  // Sam can see how far Alex has got, but not what Alex chose.
  expect(JSON.stringify(heard)).not.toMatch(/like/);
  expect((await vote(sam, one!, true)).matched).toBe(true);
  expect((await vote(sam, one!, true)).matched).toBe(false);
  expect((await vote(sam, two!, false)).matched).toBe(false);
  expect(heard.filter((event) => event.type === 'swipe.match')).toMatchObject([{ movie: { id: one!.id } }]);

  const matches = () => server.call('GET', `/swipe/rounds/${round.id}/matches`, sam.token);
  expect((await matches()).body).toMatchObject([{ id: one!.id }]);
  await server.call('DELETE', `/swipe/rounds/${round.id}/votes/${one!.id}`, sam.token);
  expect((await matches()).body).toEqual([]);
  expect((await cards(sam)).map(({ id }) => id)).toContain(one!.id);

  await server.call('POST', `/swipe/rounds/${round.id}/close`, sam.token);
  const late = await server.call('PUT', `/swipe/rounds/${round.id}/votes/${two!.id}`, sam.token, {
    like: true,
  });
  expect(late.body.error.code).toBe('round_closed');
});

it('applies the filters', async () => {
  expect((await start({ genres: ['Thriller'] })).body.cardCount).toBe(2);
  expect((await start({ maxRuntimeMinutes: 90 })).body.cardCount).toBe(1);
  const [film] = (await server.call('GET', '/movies', sam.token)).body.items;
  await server.call('PUT', `/items/${film.id}/watched`, sam.token, { watched: true });
  expect((await start({ unwatchedOnly: true })).body.cardCount).toBe(3);
  expect((await start({ genres: ['Nothing'] })).body.error.code).toBe('no_films');
});

it('keeps rounds private to the people in them', async () => {
  const { id } = (await start()).body;
  const eve = await server.person('eve');
  expect((await server.call('GET', `/swipe/rounds/${id}`, eve.token)).status).toBe(404);
  expect((await server.call('GET', '/swipe/rounds', eve.token)).body).toEqual([]);
});

it('leaves rounds from before there were groups with the people who were in them', async () => {
  const { id } = (await start()).body;
  server.services.db.run('UPDATE swipe_rounds SET group_id = NULL WHERE id = ?', [id]);
  const eve = await server.person('eve2');
  expect((await server.call('GET', `/swipe/rounds/${id}`, sam.token)).body.group).toBeNull();
  expect((await server.call('GET', `/swipe/rounds/${id}/cards`, alex.token)).status).toBe(200);
  expect((await server.call('GET', `/swipe/rounds/${id}`, eve.token)).status).toBe(404);
});
