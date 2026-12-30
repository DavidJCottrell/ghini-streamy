import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, expect, it, vi } from 'vitest';
import { startServer } from './helpers.js';

/** Stands in for GitHub, with one release that the test can change. */
async function fakeGitHub() {
  const release = { build: 0, contents: '', digest: '' };
  const seen: (string | undefined)[] = [];
  const publish = (
    build: number,
    contents: string,
    digest = createHash('sha256').update(contents).digest('hex'),
  ) => Object.assign(release, { build, contents, digest });
  const web = createServer((request, response) => {
    seen.push(request.headers.authorization);
    if (request.url === '/file') return response.end(release.contents);
    const url = `http://${request.headers.host}/file`;
    const asset = { name: 'ghinistreamy-tv.apk', url, digest: `sha256:${release.digest}` };
    response.end(JSON.stringify({ tag_name: `tv-${release.build}`, assets: [asset] }));
  });
  await new Promise<void>((resolve) => web.listen(0, '127.0.0.1', resolve));
  afterAll(() => web.close());
  return { publish, seen, web, url: `http://127.0.0.1:${(web.address() as AddressInfo).port}/latest` };
}

it('keeps the newest TV app and gives it to TVs', async () => {
  const github = await fakeGitHub();
  const { app, call, services } = await startServer({
    TV_APP_RELEASE_URL: github.url,
    GITHUB_TOKEN: 'secret',
  });
  const newest = async () => (await call('GET', '/tv-app')).body;
  const download = (build: string) => app.inject(`/api/v1/tv-app/${build}.apk`);
  expect(await newest()).toEqual({ build: null, bytes: null });
  expect((await download('9')).statusCode).toBe(404);

  github.publish(9, 'version nine');
  await services.tvApp.check();
  expect(await newest()).toEqual({ build: 9, bytes: 12 });
  expect((await download('9')).body).toBe('version nine');
  expect(github.seen).toEqual(['Bearer secret', 'Bearer secret']);

  // Ten sorts before nine as text.
  github.publish(10, 'version ten');
  await services.tvApp.check();
  github.publish(11, 'version eleven');
  await services.tvApp.check();
  expect((await newest()).build).toBe(11);
  expect(readdirSync(services.tvApp.folder).sort()).toEqual(['10.apk', '11.apk']);

  github.publish(12, 'half a vers', 'the hash of something else');
  await services.tvApp.check();
  expect((await newest()).build).toBe(11);
  expect(readdirSync(services.tvApp.folder)).toHaveLength(2);

  // A TV can ask the server to look first, but not over and over.
  github.publish(13, 'version thirteen');
  const asked = async () => (await call('GET', '/tv-app?check=true')).body.build;
  expect(await asked()).toBe(11);
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
  expect(await asked()).toBe(13);
  vi.restoreAllMocks();

  github.web.closeAllConnections();
  github.web.close();
  await services.tvApp.check();
  expect((await newest()).build).toBe(13);
  expect((await download('..%2F..%2Fghini-streamy')).statusCode).toBe(404);
});
