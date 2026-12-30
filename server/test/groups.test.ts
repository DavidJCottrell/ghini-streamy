import { beforeAll, expect, it } from 'vitest';
import type { LiveEvent, SwipeCard } from '../src/api/schemas.js';
import { startServer, type TestServer } from './helpers.js';

let server: TestServer;
type Person = { id: string; token: string };
let alex: Person;
let sam: Person;
let kim: Person;
let eve: Person;

beforeAll(async () => {
  server = await startServer();
  alex = await server.person('alex', true);
  sam = await server.person('sam');
  kim = await server.person('kim');
  eve = await server.person('eve');
  server.add('Movies/The Lantern Keeper (2019).mp4');
  server.add('Movies/Below the Ice (2021).mp4');
  await server.services.scanner.scan();
});

const call = (who: Person, method: string, url: string, body?: object) =>
  server.call(method, url, who.token, body);
const mine = async (who: Person) => (await call(who, 'GET', '/groups')).body;

/** A group with these people in it, the first one in charge. */
async function group(name: string, owner: Person, ...others: [Person, string][]) {
  const { id } = (await call(owner, 'POST', '/groups', { name })).body;
  for (const [who, username] of others) {
    await call(owner, 'POST', `/groups/${id}/invitations`, { username });
    await call(who, 'POST', `/groups/${id}/accept`);
  }
  return id as string;
}

async function like(who: Person, roundId: string, card: SwipeCard) {
  return (await call(who, 'PUT', `/swipe/rounds/${roundId}/votes/${card.id}`, { like: true })).body;
}

it('only lets someone in when they accept an invitation', async () => {
  const { id } = (await call(alex, 'POST', '/groups', { name: 'Home' })).body;
  expect((await mine(sam)).groups).toEqual([]);
  expect((await call(sam, 'POST', `/groups/${id}/accept`)).status).toBe(404);

  await call(alex, 'POST', `/groups/${id}/invitations`, { username: 'SAM' });
  expect(await mine(sam)).toMatchObject({
    groups: [],
    invitations: [{ groupId: id, name: 'Home', invitedBy: { username: 'alex' } }],
  });
  // Not a member yet, so nothing of the group's can be reached.
  expect((await call(sam, 'GET', `/groups/${id}/matches`)).status).toBe(404);
  expect((await call(sam, 'POST', '/swipe/rounds', { groupId: id })).status).toBe(404);

  await call(sam, 'POST', `/groups/${id}/accept`);
  expect((await mine(sam)).groups).toMatchObject([{ name: 'Home', ownerId: alex.id }]);
  expect((await mine(sam)).groups[0].members).toHaveLength(2);
});

it('keeps outsiders out, and lets only the person in charge manage it', async () => {
  const id = await group('Flat', alex, [sam, 'sam']);
  for (const [method, url, body] of [
    ['GET', `/groups/${id}/matches`],
    ['PATCH', `/groups/${id}`, { name: 'Mine' }],
    ['DELETE', `/groups/${id}`],
    ['POST', `/groups/${id}/invitations`, { username: 'eve' }],
    ['POST', `/groups/${id}/accept`],
    ['DELETE', `/groups/${id}/members/${sam.id}`],
    ['POST', '/swipe/rounds', { groupId: id }],
  ] as const) {
    expect((await call(eve, method, url, body)).status, `${method} ${url}`).toBe(404);
  }
  expect((await call(sam, 'POST', `/groups/${id}/invitations`, { username: 'eve' })).status).toBe(403);
  expect((await call(sam, 'DELETE', `/groups/${id}/members/${alex.id}`)).status).toBe(403);
  expect((await call(sam, 'DELETE', `/groups/${id}`)).status).toBe(403);
  expect((await call(alex, 'POST', `/groups/${id}/invitations`, { username: 'sam' })).status).toBe(409);
  // A list of everybody on the server is for the admin alone.
  expect((await call(sam, 'GET', '/users')).status).toBe(403);
});

it('sends matches to the group, including members who were not swiping', async () => {
  const id = await group('Family', alex, [sam, 'sam'], [kim, 'kim']);
  const round = (
    await call(alex, 'POST', '/swipe/rounds', { groupId: id, participantIds: [alex.id, sam.id] })
  ).body;
  expect(round.group).toEqual({ id, name: 'Family' });

  const heard: LiveEvent[] = [];
  server.services.events.subscribe(eve.id, (event) => heard.push(event));
  const cards = (await call(alex, 'GET', `/swipe/rounds/${round.id}/cards`)).body.cards;
  expect((await call(kim, 'GET', `/swipe/rounds/${round.id}/cards`)).status).toBe(403);
  await like(alex, round.id, cards[0]);
  expect((await like(sam, round.id, cards[0])).matched).toBe(true);
  expect(heard).toEqual([]);

  expect((await call(kim, 'GET', `/groups/${id}/matches`)).body).toMatchObject([{ id: cards[0].id }]);
  expect((await call(kim, 'GET', '/swipe/rounds')).body).toMatchObject([{ id: round.id }]);
  expect((await call(eve, 'GET', '/swipe/rounds')).body).toEqual([]);
  expect((await call(eve, 'GET', `/swipe/rounds/${round.id}/matches`)).status).toBe(404);

  // Leaving takes away everything of the group's, ends their rounds and keeps the matches.
  await call(sam, 'DELETE', `/groups/${id}/members/${sam.id}`);
  expect((await call(sam, 'GET', `/swipe/rounds/${round.id}/matches`)).status).toBe(404);
  expect((await call(alex, 'GET', `/swipe/rounds/${round.id}`)).body.status).toBe('closed');
  expect((await call(alex, 'GET', `/groups/${id}/matches`)).body).toHaveLength(1);
});

it('will not put someone from outside the group in a round', async () => {
  const id = await group('Pair', alex, [sam, 'sam']);
  const bad = await call(alex, 'POST', '/swipe/rounds', { groupId: id, participantIds: [alex.id, eve.id] });
  expect(bad.body.error.code).toBe('wrong_participants');
  const alone = await group('Just me', eve);
  expect((await call(eve, 'POST', '/swipe/rounds', { groupId: alone })).body.error.code).toBe(
    'wrong_participants',
  );
});

it('hands over charge when the person in charge goes, and deletes a group nobody is left in', async () => {
  const id = await group('Handover', kim, [sam, 'sam']);
  await call(kim, 'DELETE', `/groups/${id}/members/${kim.id}`);
  expect((await mine(sam)).groups.find((g: { id: string }) => g.id === id)).toMatchObject({
    ownerId: sam.id,
  });
  await call(sam, 'DELETE', `/groups/${id}/members/${sam.id}`);
  expect(server.services.db.get('SELECT 1 FROM groups WHERE id = ?', [id])).toBeUndefined();

  const eves = await group('Eve and Kim', eve, [kim, 'kim']);
  await call(alex, 'DELETE', `/users/${eve.id}`);
  expect((await mine(kim)).groups.find((g: { id: string }) => g.id === eves)).toMatchObject({
    ownerId: kim.id,
  });
});

const watch = (who: Person, groupId: string | null) => call(who, 'PUT', '/auth/watching', { groupId });
const film = async (who: Person) =>
  (await call(who, 'GET', '/movies')).body.items.find(
    (item: { title: string }) => item.title === 'Below the Ice',
  );

it('keeps a group its own history and favorites, on whichever device watches as it', async () => {
  const id = await group('Sofa', alex, [sam, 'sam']);
  const { id: item } = await film(alex);
  expect((await watch(eve, id)).status).not.toBe(200);
  await watch(alex, id);
  expect((await mine(alex)).watching).toBe(id);
  // Still Alex, so swiping and everything else about the account is theirs.
  expect((await call(alex, 'GET', '/auth/me')).body.username).toBe('alex');

  await call(alex, 'PUT', `/items/${item}/watched`, { watched: true });
  await call(alex, 'PUT', `/titles/${item}/favorite`, { favorite: true });
  expect((await film(sam)).watchState).toBeNull();
  await watch(sam, id);
  expect((await film(sam)).watchState).toMatchObject({ watched: true });
  expect((await call(sam, 'GET', '/favorites')).body).toHaveLength(1);
  await watch(alex, null);
  expect((await film(alex)).watchState).toBeNull();

  // Being removed puts the device straight back to the person's own.
  await call(alex, 'DELETE', `/groups/${id}/members/${sam.id}`);
  expect((await mine(sam)).watching).toBeNull();
  expect((await film(sam)).watchState).toBeNull();

  await call(alex, 'DELETE', `/groups/${id}`);
  expect(server.services.db.get('SELECT 1 FROM progress WHERE user_id = ?', [id])).toBeUndefined();
  expect(server.services.db.get('SELECT 1 FROM favorites WHERE user_id = ?', [id])).toBeUndefined();
});

it('copies an old shared account into a group, only with its password, and leaves it alone', async () => {
  const shared = await server.person('sofa');
  const { id: item } = await film(shared);
  await call(shared, 'PUT', `/items/${item}/watched`, { watched: true });
  await call(shared, 'PUT', `/titles/${item}/favorite`, { favorite: true });
  const id = await group('Ours', alex, [sam, 'sam']);
  const bring = (who: Person, password: string) =>
    call(who, 'POST', `/groups/${id}/history`, { username: 'sofa', password });
  expect((await bring(alex, 'wrong password')).status).toBe(401);
  expect((await bring(sam, 'long enough')).status).toBe(403);
  expect((await bring(alex, 'long enough')).body).toEqual({ watched: 1, favorites: 1 });
  expect((await bring(alex, 'long enough')).body).toEqual({ watched: 0, favorites: 0 });
  await watch(sam, id);
  expect((await film(sam)).watchState).toMatchObject({ watched: true });
  expect((await film(shared)).watchState).toMatchObject({ watched: true });
});
