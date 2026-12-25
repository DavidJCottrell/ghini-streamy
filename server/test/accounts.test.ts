import { beforeAll, describe, expect, it } from 'vitest';
import { startServer, type TestServer } from './helpers.js';

let server: TestServer;
beforeAll(async () => {
  server = await startServer();
});

const account = { username: 'alex', displayName: 'Alex', password: 'correct horse' };

it('can be set up only once', async () => {
  expect((await server.call('GET', '/server')).body.setupRequired).toBe(true);
  const first = await server.call('POST', '/setup', null, account);
  expect(first).toMatchObject({ status: 200, body: { token: null, user: { isAdmin: true } } });
  expect((await server.call('POST', '/setup', null, { ...account, username: 'eve' })).status).toBe(409);
  expect((await server.call('GET', '/server')).body.setupRequired).toBe(false);
});

it('signs in on the web with a cookie that other websites cannot use', async () => {
  const login = await server.app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username: 'ALEX', password: account.password, client: 'web' },
  });
  expect(login.json().token).toBeNull();
  const [cookie] = login.cookies;
  expect(cookie).toMatchObject({ name: 'ghini_session', httpOnly: true, sameSite: 'Lax' });

  const rename = (origin: string) =>
    server.app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me',
      headers: { host: 'films.home:8787', origin },
      cookies: { ghini_session: cookie!.value },
      payload: { displayName: 'Lex' },
    });
  expect((await rename('http://evil.example')).statusCode).toBe(401);
  expect((await rename('http://films.home:8787')).json().displayName).toBe('Lex');
});

it('refuses wrong passwords, and stops guessing', async () => {
  const attempt = (password: string) =>
    server.call('POST', '/auth/login', null, { username: 'nobody', password, client: 'tv' });
  expect((await attempt('wrong')).body.error.code).toBe('wrong_login');
  for (let i = 0; i < 9; i++) await attempt('wrong');
  expect((await attempt('wrong')).status).toBe(429);
});

describe('permissions', () => {
  it('keeps strangers out and admin things for admins', async () => {
    const sam = await server.person('sam');
    expect((await server.call('GET', '/home')).status).toBe(401);
    expect((await server.call('GET', '/home', 'made-up')).status).toBe(401);
    expect((await server.call('GET', '/admin/status', sam.token)).status).toBe(403);
    expect((await server.call('POST', '/users', sam.token, account)).status).toBe(403);
    expect((await server.call('GET', '/home', sam.token)).status).toBe(200);
  });
});

it('pairs a TV with a code', async () => {
  const { token } = await server.person('taylor');
  const start = (await server.call('POST', '/auth/pairing', null, { deviceName: 'Living room' })).body;
  const poll = () => server.call('POST', '/auth/pairing/poll', null, { secret: start.secret });
  expect((await poll()).body.status).toBe('waiting');

  expect((await server.call('POST', '/auth/pairing/approve', token, { code: 'WRONG1' })).status).toBe(404);
  const code = `${start.code.slice(0, 3)} ${start.code.slice(3)}`.toLowerCase();
  const approved = await server.call('POST', '/auth/pairing/approve', token, { code });
  expect(approved.body.deviceName).toBe('Living room');

  const done = (await poll()).body;
  expect(done).toMatchObject({ status: 'approved', user: { username: 'taylor' } });
  expect((await server.call('GET', '/auth/me', done.token)).body.username).toBe('taylor');
  expect((await poll()).body.status).toBe('expired');
});

it('signs other devices out when the password changes', async () => {
  const { id, token } = await server.person('robin');
  const other = server.services.accounts.addDevice(id, 'tv', 'Old TV');
  const change = (currentPassword: string) =>
    server.call('POST', '/auth/password', token, { currentPassword, newPassword: 'a new password' });
  expect((await change('not it')).status).toBe(403);
  expect((await change('long enough')).status).toBe(200);
  expect((await server.call('GET', '/auth/me', other)).status).toBe(401);
  expect((await server.call('GET', '/auth/me', token)).status).toBe(200);
});
