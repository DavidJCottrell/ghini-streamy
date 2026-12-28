import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { codeAt, currentStep, matchingStep } from '../src/phone-code.js';
import { startServer, type TestServer, temporaryFolder } from './helpers.js';

let server: TestServer;
let homeAddress = '203.0.113.7';
const folder = path.join(temporaryFolder(), 'away');
const lookup = createServer((_, response) => response.end(`h=example\nip=${homeAddress}\nts=1\n`));

beforeAll(async () => {
  await new Promise<void>((resolve) => lookup.listen(0, '127.0.0.1', resolve));
  server = await startServer({
    AWAY_DIR: folder,
    AWAY_LOOKUP_URL: `http://127.0.0.1:${(lookup.address() as AddressInfo).port}`,
    TRUST_PROXY: 'true',
  });
});
afterAll(() => {
  lookup.close();
});

/** A request the way Caddy passes it on from the internet. */
async function fromAway(url: string, body: object, address = '198.51.100.1') {
  const response = await server.app.inject({
    method: 'POST',
    url: `/api/v1${url}`,
    headers: { 'x-forwarded-for': address, 'x-forwarded-proto': 'https' },
    payload: body,
  });
  return { status: response.statusCode, body: response.json(), cookies: response.cookies };
}

const signIn = (username: string, more: object = {}, address?: string) =>
  fromAway('/auth/login', { username, password: 'long enough', client: 'web', ...more }, address);

/** Sets a phone up, and returns its secret. */
async function addPhone(token: string): Promise<string> {
  const start = await server.call('POST', '/auth/phone-code', token, { password: 'long enough' });
  const code = codeAt(start.body.secret, currentStep());
  expect((await server.call('POST', '/auth/phone-code/confirm', token, { code })).status).toBe(200);
  return start.body.secret;
}

it('makes the codes that authenticator apps make', () => {
  // Examples from RFC 6238, which gives eight digits where apps show the last six.
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  expect(codeAt(secret, Math.floor(59 / 30))).toBe('287082');
  expect(codeAt(secret, Math.floor(1_111_111_109 / 30))).toBe('081804');
  expect(codeAt(secret, Math.floor(20_000_000_000 / 30))).toBe('353130');
  expect(matchingStep(secret, codeAt(secret, currentStep() - 5), 0)).toBeNull();
});

describe('signing in away from home', () => {
  it('needs a phone that was set up at home', async () => {
    const { token } = await server.person('alex');
    expect((await signIn('alex')).body.error.code).toBe('phone_code_not_set_up');

    const wrong = await server.call('POST', '/auth/phone-code', token, { password: 'not it' });
    expect(wrong.status).toBe(403);
    const secret = await addPhone(token);
    expect((await server.call('GET', '/auth/away', token)).body).toMatchObject({
      phoneCodeOn: true,
      atHome: true,
    });

    expect((await signIn('alex')).body.error.code).toBe('phone_code_needed');
    expect((await signIn('alex', { phoneCode: '12345' })).body.error.code).toBe('wrong_phone_code');
    // The code that finished the set-up cannot be used again, so this is the next one.
    const phoneCode = codeAt(secret, currentStep() + 1);
    const done = await signIn('alex', { phoneCode });
    expect(done.status).toBe(200);
    expect(done.cookies[0]).toMatchObject({ httpOnly: true, secure: true });
    expect((await signIn('alex', { phoneCode })).body.error.code).toBe('wrong_phone_code');
  });

  it('says nothing about phones until the password is right', async () => {
    const answer = await signIn('alex', { password: 'wrong' });
    expect(answer.body.error.code).toBe('wrong_login');
  });

  it('stops guessing of codes, even from many addresses', async () => {
    const { token } = await server.person('sam');
    await addPhone(token);
    const guess = (n: number) => signIn('sam', { phoneCode: '1' }, `198.51.100.${n}`);
    for (let i = 0; i < 10; i++) expect((await guess(i)).status).toBe(401);
    expect((await guess(11)).status).toBe(429);
  });

  it('leaves signing in at home as it was', async () => {
    const login = { username: 'alex', password: 'long enough', client: 'web' };
    expect((await server.call('POST', '/auth/login', null, login)).status).toBe(200);
  });
});

it('keeps things for the home network at home', async () => {
  const account = { username: 'eve', displayName: 'Eve', password: 'long enough' };
  for (const [url, body] of [
    ['/setup', account],
    ['/auth/pairing', { deviceName: 'TV' }],
    ['/auth/pairing/poll', { secret: 'x' }],
    ['/auth/phone-code', { password: 'x' }],
  ] as const) {
    expect((await fromAway(url, body)).body.error.code).toBe('home_only');
  }
});

it('lets an admin choose media folders only at home', async () => {
  const { token } = await server.person('admin', true);
  for (const [method, url] of [
    ['GET', '/admin/folders'],
    ['POST', '/admin/media-folders'],
    ['DELETE', '/admin/media-folders?path=/films'],
  ] as const) {
    const request = { method, url: `/api/v1${url}`, payload: { path: '/films' } };
    const headers = { authorization: `Bearer ${token}` };
    const away = await server.app.inject({
      ...request,
      headers: { ...headers, 'x-forwarded-for': '198.51.100.1' },
    });
    expect(away.json().error.code).toBe('home_only');
    const home = await server.app.inject({ ...request, headers });
    expect(home.json().error?.code).not.toBe('home_only');
  }
});

it('follows the home when its address changes', async () => {
  const settings = () => readFileSync(path.join(folder, 'Caddyfile'), 'utf8');
  const { token } = await server.person('taylor');
  const url = async () => (await server.call('GET', '/auth/away', token)).body.url;
  expect(await url()).toBeNull();

  await server.services.away.check();
  expect(await url()).toBe('https://203.0.113.7');
  expect(settings()).toContain('https://203.0.113.7 {');

  homeAddress = '203.0.113.8';
  await server.services.away.check();
  expect(await url()).toBe('https://203.0.113.8');
  expect(settings()).not.toContain('203.0.113.7');

  homeAddress = 'nonsense';
  await server.services.away.check();
  expect(await url()).toBe('https://203.0.113.8');
});

it('limits guessing by everyone on the internet together', async () => {
  let last = 0;
  for (let i = 0; i < 100 && last !== 429; i++) last = (await signIn('nobody', {}, `192.0.2.${i}`)).status;
  expect(last).toBe(429);
});
