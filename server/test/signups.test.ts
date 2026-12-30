import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startServer, type TestServer } from './helpers.js';

let server: TestServer;
let admin: { id: string; token: string };
beforeAll(async () => {
  server = await startServer();
});

const password = 'correct horse';
const account = (username: string) => ({ username, displayName: username, password });

/** Asks from an address of its own, unless one is given, so that tests do not use up each other's tries. */
let addresses = 0;
async function ask(username: string, address = `10.0.0.${++addresses}`) {
  const response = await server.app.inject({
    method: 'POST',
    url: '/api/v1/signups',
    remoteAddress: address,
    payload: account(username),
  });
  return { status: response.statusCode, code: response.json().error?.code as string | undefined };
}
const signIn = (username: string, secret = password) =>
  server.call('POST', '/auth/login', null, { username, password: secret, client: 'tv' });
const waiting = async () =>
  (await server.call('GET', '/signups', admin.token)).body as { id: string; username: string }[];

it('is not offered before the first account exists', async () => {
  expect(await ask('early')).toEqual({ status: 409, code: 'not_set_up' });
});

describe('once set up', () => {
  beforeAll(async () => {
    admin = await server.person('alex', true);
  });
  beforeEach(async () => {
    for (const { id } of await waiting()) await server.call('DELETE', `/signups/${id}`, admin.token);
  });

  it('gives no access until an admin approves', async () => {
    expect((await ask('sam')).status).toBe(200);
    expect((await signIn('SAM')).body.error.code).toBe('awaiting_approval');
    // Someone without the password learns nothing.
    expect((await signIn('sam', 'wrong password')).body.error.code).toBe('wrong_login');
    expect((await server.call('GET', '/users', admin.token)).body).toHaveLength(1);

    const [request] = await waiting();
    expect(request).toMatchObject({ username: 'sam', displayName: 'sam' });
    expect(JSON.stringify(request)).not.toMatch(/password|address/);
    const approved = await server.call('POST', `/signups/${request!.id}/approve`, admin.token);
    expect(approved.body).toMatchObject({ username: 'sam', isAdmin: false });
    expect(await waiting()).toEqual([]);
    expect((await signIn('sam')).status).toBe(200);
  });

  it('forgets a request that is turned down', async () => {
    await ask('mallory');
    const [request] = await waiting();
    expect((await server.call('DELETE', `/signups/${request!.id}`, admin.token)).status).toBe(200);
    expect((await signIn('mallory')).body.error.code).toBe('wrong_login');
    expect((await server.call('POST', `/signups/${request!.id}/approve`, admin.token)).status).toBe(404);
  });

  it('lets only admins see and answer requests', async () => {
    await ask('robin');
    const [request] = await waiting();
    const other = await server.person('casey');
    for (const token of [null, other.token]) {
      const status = token ? 403 : 401;
      expect((await server.call('GET', '/signups', token)).status).toBe(status);
      expect((await server.call('POST', `/signups/${request!.id}/approve`, token)).status).toBe(status);
      expect((await server.call('DELETE', `/signups/${request!.id}`, token)).status).toBe(status);
    }
    expect(await waiting()).toHaveLength(1);
  });

  it('never makes an admin, whatever is sent', async () => {
    await server.call('POST', '/signups', null, { ...account('eve'), isAdmin: true });
    const [request] = await waiting();
    const approved = await server.call('POST', `/signups/${request!.id}/approve`, admin.token);
    expect(approved.body.isAdmin).toBe(false);
  });

  it('refuses a username that is taken or already asked for', async () => {
    expect(await ask('Alex')).toEqual({ status: 409, code: 'username_taken' });
    await ask('jo');
    expect(await ask('JO')).toEqual({ status: 409, code: 'username_taken' });
  });

  it('lets an admin adding the person by hand answer the request', async () => {
    await ask('kit');
    expect((await server.call('POST', '/users', admin.token, account('kit'))).status).toBe(200);
    expect(await waiting()).toEqual([]);
  });

  it('limits how many can wait, from one address and altogether', async () => {
    for (const name of ['a1', 'a2', 'a3']) expect((await ask(name, '10.1.0.1')).status).toBe(200);
    expect(await ask('a4', '10.1.0.1')).toEqual({ status: 429, code: 'too_many_requests' });
    for (let i = 0; i < 17; i++) expect((await ask(`b${i}`)).status).toBe(200);
    expect(await ask('c1')).toEqual({ status: 429, code: 'too_many_requests' });
    expect(await waiting()).toHaveLength(20);
  });

  it('limits how often one address can try', async () => {
    for (let i = 0; i < 10; i++) await ask('alex', '10.2.0.1');
    expect(await ask('unused', '10.2.0.1')).toEqual({ status: 429, code: 'too_many_attempts' });
  });

  it('forgets a request nobody answers', async () => {
    await ask('old');
    server.services.db.run('UPDATE signups SET created_at = ?', ['2000-01-01T00:00:00.000Z']);
    expect(await waiting()).toEqual([]);
    expect((await ask('old')).status).toBe(200);
  });
});
