import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Config } from './config.js';
import { errorText, type Logger, newId } from './util.js';

const FILE_NAME = /^(\d+)\.apk$/;
const ASSET_NAME = 'ghinistreamy-tv.apk';
/** Anyone can ask for a look, and GitHub only answers so many an hour. */
const LOOK_AGAIN_AFTER_MS = 60_000;

/** The parts of GitHub's description of a release that are used here. */
interface Release {
  tag_name: string;
  assets: { name: string; url: string; digest?: string | null }[];
}

/**
 * Keeps the newest version of the TV app, so TVs can update themselves from this server. Only the
 * server needs the internet, and only the server needs a sign-in if the repository is private.
 */
export class TvApp {
  private checking: Promise<void> | null = null;
  private lookedAt = 0;

  constructor(
    private readonly config: Config,
    private readonly log: Logger,
  ) {}

  get folder(): string {
    return path.join(this.config.dataDir, 'tv-app');
  }

  /** The newest version that is here, or null when there is none. */
  async newest(): Promise<{ build: number; bytes: number; file: string } | null> {
    const names = await readdir(this.folder).catch(() => []);
    const build = Math.max(0, ...names.map((name) => Number(FILE_NAME.exec(name)?.[1] ?? 0)));
    if (build === 0) return null;
    const file = path.join(this.folder, `${build}.apk`);
    const found = await stat(file).catch(() => null);
    return found && { build, bytes: found.size, file };
  }

  /** Looks for a newer version and downloads it. Being offline is normal, so this never fails. */
  check(): Promise<void> {
    if (this.checking) return this.checking;
    this.lookedAt = Date.now();
    this.checking = this.download()
      .catch((error) => this.log.warn({ reason: errorText(error) }, 'Could not check for a new TV app'))
      .finally(() => {
        this.checking = null;
      });
    return this.checking;
  }

  /** The same, for a TV that is asking: it does not look again straight after looking. */
  checkIfDue(): Promise<void> {
    if (!this.checking && Date.now() - this.lookedAt < LOOK_AGAIN_AFTER_MS) return Promise.resolve();
    return this.check();
  }

  private async download(): Promise<void> {
    const { tvAppReleaseUrl } = this.config;
    if (!tvAppReleaseUrl) return;
    const answer = await this.fetch(tvAppReleaseUrl, 'application/vnd.github+json', 20_000);
    const release = (await answer.json()) as Release;
    const build = Number(/^tv-(\d+)$/.exec(release.tag_name)?.[1] ?? 0);
    const asset = release.assets.find(({ name }) => name === ASSET_NAME);
    if (!build || !asset) throw new Error(`The release ${release.tag_name} has no TV app in it`);
    if (build <= ((await this.newest())?.build ?? 0)) return;

    await mkdir(this.folder, { recursive: true });
    // Renamed into place, so a half-finished download is never offered.
    const partial = path.join(this.folder, newId('part'));
    try {
      const response = await this.fetch(asset.url, 'application/octet-stream', 10 * 60_000);
      const hash = createHash('sha256');
      await pipeline(
        Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
        async function* (chunks: AsyncIterable<Buffer>) {
          for await (const chunk of chunks) {
            hash.update(chunk);
            yield chunk;
          }
        },
        createWriteStream(partial),
      );
      if (asset.digest !== `sha256:${hash.digest('hex')}`) throw new Error('The download was damaged');
      await rename(partial, path.join(this.folder, `${build}.apk`));
    } finally {
      await rm(partial, { force: true });
    }
    this.log.info({ build }, 'Downloaded a new version of the TV app');
    await this.removeOld(build);
  }

  /** The version before stays, because a TV may be in the middle of downloading it. */
  private async removeOld(newest: number): Promise<void> {
    const builds = (await readdir(this.folder))
      .map((name) => Number(FILE_NAME.exec(name)?.[1] ?? newest))
      .sort((a, b) => b - a);
    const old = [...new Set(builds)].slice(2);
    for (const build of old) await rm(path.join(this.folder, `${build}.apk`), { force: true });
  }

  private async fetch(url: string, accept: string, timeoutMs: number): Promise<Response> {
    const { githubToken } = this.config;
    // The sign-in is dropped by itself when GitHub passes the download on to another address.
    const response = await fetch(url, {
      headers: { accept, ...(githubToken ? { authorization: `Bearer ${githubToken}` } : {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.ok) return response;
    await response.body?.cancel();
    throw new Error(`GitHub answered ${response.status}`);
  }
}
