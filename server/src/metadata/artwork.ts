import { existsSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Artwork } from '../api/schemas.js';
import type { Config } from '../config.js';
import { newId, notFound } from '../util.js';

type Kind = 'poster' | 'backdrop' | 'still' | 'photo';
type Size = keyof Artwork;

/** The sizes TMDB offers for each kind of picture. */
const TMDB_SIZES: Record<Kind, Record<Size, string>> = {
  poster: { small: 'w342', medium: 'w500', large: 'w780' },
  backdrop: { small: 'w300', medium: 'w780', large: 'w1280' },
  still: { small: 'w300', medium: 'original', large: 'original' },
  photo: { small: 'w185', medium: 'h632', large: 'h632' },
};

const FILE_NAME = /^[A-Za-z0-9_-]+\.(jpg|png)$/;

export function artwork(kind: Kind, tmdbPath: string | null): Artwork | null {
  const name = tmdbPath?.replace(/^\//, '');
  if (!name || !FILE_NAME.test(name)) return null;
  const url = (size: Size) => `/api/v1/images/${kind}/${name}?size=${size}`;
  return { small: url('small'), medium: url('medium'), large: url('large') };
}

/** Keeps a copy of each picture, so browsing is quick and works without the internet. */
export class ArtworkCache {
  private readonly downloads = new Map<string, Promise<void>>();

  constructor(private readonly config: Config) {}

  /** Returns the picture's path inside `folder`, downloading it the first time. */
  async file(kind: string, name: string, size: string): Promise<string> {
    const tmdbSize = TMDB_SIZES[kind as Kind]?.[size as Size];
    if (!tmdbSize || !FILE_NAME.test(name)) throw notFound('That picture');
    const relative = path.join(tmdbSize, name);
    const target = path.join(this.folder, relative);
    if (!existsSync(target)) {
      let download = this.downloads.get(relative);
      if (!download) {
        download = this.download(`${tmdbSize}/${name}`, target).finally(() =>
          this.downloads.delete(relative),
        );
        this.downloads.set(relative, download);
      }
      await download;
    }
    return relative;
  }

  get folder(): string {
    return path.join(this.config.dataDir, 'artwork');
  }

  private async download(remote: string, target: string): Promise<void> {
    const response = await fetch(`${this.config.tmdbImageUrl}/${remote}`, {
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null);
    if (!response?.ok || !response.headers.get('content-type')?.startsWith('image/')) {
      await response?.body?.cancel();
      throw notFound('That picture');
    }
    await mkdir(path.dirname(target), { recursive: true });
    // Renamed into place, so a half-finished download is never shown.
    const partial = `${target}.${newId('part')}`;
    await writeFile(partial, Buffer.from(await response.arrayBuffer()));
    await rename(partial, target);
  }
}
