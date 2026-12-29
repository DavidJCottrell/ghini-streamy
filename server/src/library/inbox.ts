import { createHash } from 'node:crypto';
import { constants, existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, rename, rm, rmdir, stat, utimes } from 'node:fs/promises';
import path from 'node:path';
import type { FileInboxItemRequest, Guess, InboxItem, MetadataResult } from '../api/schemas.js';
import type { Config } from '../config.js';
import type { Events } from '../events.js';
import { guessFromPath, safeFileName } from '../media/names.js';
import { type MediaInfo, probe, quality } from '../media/probe.js';
import { artwork } from '../metadata/artwork.js';
import type { Candidate, Tmdb } from '../metadata/tmdb.js';
import { AppError, errorText, type Logger, notFound } from '../util.js';
import type { Scanner } from './scanner.js';
import { type FoundFile, walk } from './walk.js';

interface Entry extends InboxItem {
  file: FoundFile;
  unchangedSince: number;
  /** Set once the finished file has been looked at, so that is only done once. */
  examined: boolean;
  info: MediaInfo | null;
}

interface Identity {
  guess: Guess;
  tmdbId: number | null;
}

/**
 * Watches a folder for new films and shows, works out what they are, and moves them into the library.
 * Anything uncertain waits for a person.
 */
export class Inbox {
  private entries = new Map<string, Entry>();
  private readonly timer: NodeJS.Timeout | null = null;
  private queue: Promise<void> = Promise.resolve();
  private checking = false;

  constructor(
    private readonly config: Config,
    private readonly tmdb: Tmdb,
    private readonly scanner: Scanner,
    private readonly events: Events,
    private readonly log: Logger,
  ) {
    if (config.inboxDir && config.mediaDirs.length > 0) {
      // Looking every few seconds also works on network folders, where change alerts do not.
      this.timer = setInterval(() => void this.check(), 5000);
      this.timer.unref();
    }
  }

  list(): InboxItem[] {
    return [...this.entries.values()].map(
      ({ file: _file, unchangedSince: _since, examined: _examined, info: _info, ...item }) => item,
    );
  }

  /** True while a file is being moved into the library. */
  get busy(): boolean {
    return [...this.entries.values()].some(({ status }) => status === 'filing');
  }

  /** Looks at the folder once. Runs by itself every few seconds. */
  async check(): Promise<void> {
    const root = this.config.inboxDir;
    if (!root || this.checking) return;
    this.checking = true;
    try {
      if (!existsSync(root) && existsSync(this.config.mediaDirs[0]!)) await mkdir(root, { recursive: true });
      const { files } = await walk(root);
      const next = new Map<string, Entry>();
      for (const file of files) {
        const id = `inb_${createHash('sha256').update(file.relative).digest('hex').slice(0, 16)}`;
        const known = this.entries.get(id);
        const same = known && known.file.size === file.size && known.file.modifiedMs === file.modifiedMs;
        if (same) known.file = file;
        next.set(id, same || known?.status === 'filing' ? known! : newEntry(id, file));
      }
      const changed =
        next.size !== this.entries.size || [...next].some(([id, entry]) => this.entries.get(id) !== entry);
      this.entries = next;
      if (changed) this.events.announce('review.changed');

      for (const entry of next.values()) {
        const settled = Date.now() - entry.unchangedSince >= this.config.inboxSettleSeconds * 1000;
        if (!entry.examined && settled) await this.examine(entry);
      }
    } catch (error) {
      this.log.error({ reason: errorText(error) }, 'Could not check the Inbox');
    } finally {
      this.checking = false;
    }
  }

  /** Files an item the way a person says. Checks the request now and moves the file afterwards. */
  async file(id: string, request: FileInboxItemRequest): Promise<void> {
    const entry = this.entries.get(id);
    if (!entry) throw notFound('That Inbox file');
    if (entry.status === 'arriving' || entry.status === 'filing') {
      throw new AppError(409, 'not_ready', 'That file is still being copied.');
    }
    if (!entry.info)
      throw new AppError(409, 'unreadable', 'That file cannot be played, so it was not filed.');
    if (request.kind === 'show' && (request.seasonNumber === undefined || !request.episodeNumbers)) {
      throw new AppError(400, 'episode_needed', 'Say which season and episode this is.');
    }
    if (!request.tmdbId && !request.title) {
      throw new AppError(400, 'title_needed', 'Choose a match or type a title.');
    }
    const details = request.tmdbId ? await this.tmdb.details(request.kind, request.tmdbId) : null;
    const guess: Guess = {
      kind: request.kind,
      title: details?.title ?? request.title!,
      year: details ? details.year : (request.year ?? null),
      seasonNumber: request.kind === 'show' ? request.seasonNumber! : null,
      episodeNumbers: request.kind === 'show' ? request.episodeNumbers! : [],
    };
    this.update(entry, { status: 'filing', reason: null });
    void this.moveToLibrary(entry, { guess, tmdbId: request.tmdbId ?? null });
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async examine(entry: Entry): Promise<void> {
    entry.examined = true;
    try {
      entry.info = await probe(this.config, entry.file.path);
    } catch {
      const reason = 'This file could not be read. It may be damaged, or not completely copied.';
      this.update(entry, { status: 'failed', reason });
      return;
    }
    const guess = guessFromPath(entry.file.relative);
    entry.guess = guess;
    if (!this.tmdb.configured) {
      const reason = 'Looking films up is not set up yet, so please check the name.';
      this.update(entry, { status: 'needs-checking', reason });
      return;
    }
    try {
      const { match, candidates } = await this.tmdb.identify(guess);
      entry.suggestions = candidates.map(toResult);
      if (match) {
        this.update(entry, { status: 'filing', reason: null });
        const identified = { ...guess, title: match.title, year: match.year };
        await this.moveToLibrary(entry, { guess: identified, tmdbId: match.tmdbId });
      } else {
        const reason = candidates.length
          ? 'More than one title could fit.'
          : 'No title with this name was found.';
        this.update(entry, { status: 'needs-checking', reason });
      }
    } catch (error) {
      this.update(entry, { status: 'needs-checking', reason: errorText(error) });
    }
  }

  /** Moves happen one at a time, which is quickest for a single drive. */
  private moveToLibrary(entry: Entry, identity: Identity): Promise<void> {
    this.queue = this.queue.then(async () => {
      try {
        const target = await this.targetFor(entry, identity.guess);
        await mkdir(path.dirname(target), { recursive: true });
        await moveFile(entry.file.path, target);
        await this.moveSubtitles(entry, target);

        const { size, mtimeMs } = await stat(target);
        const moved = await walk(path.dirname(target));
        const sideSubtitles = moved.files.find((file) => file.path === target)?.sideSubtitles ?? [];
        await this.scanner.addFile(
          { path: target, relative: '', size, modifiedMs: Math.round(mtimeMs), sideSubtitles },
          identity,
        );
        this.entries.delete(entry.id);
        await this.removeEmptyFolders(path.dirname(entry.file.path));
        this.log.info({ from: entry.fileName, to: target }, 'Filed a new video');
        this.events.announce('library.changed');
        this.events.announce('review.changed');
        void this.scanner.scan();
      } catch (error) {
        this.log.warn({ file: entry.fileName, reason: errorText(error) }, 'Could not file a video');
        this.update(entry, { status: 'failed', reason: errorText(error) });
      }
    });
    return this.queue;
  }

  private async targetFor(entry: Entry, guess: Guess): Promise<string> {
    const root = this.config.mediaDirs[0]!;
    if (!existsSync(root)) throw new Error('The library drive is not connected.');
    const extension = path.extname(entry.file.path).toLowerCase();
    const title = safeFileName(guess.title);
    const named = guess.year ? `${title} (${guess.year})` : title;

    let base: string;
    if (guess.kind === 'movie') {
      base = path.join(root, await existingFolder(root, /^(movies|films)$/i, 'Movies'), named, named);
    } else {
      const two = (value: number) => String(value).padStart(2, '0');
      const season = guess.seasonNumber ?? 1;
      const episodes = guess.episodeNumbers.map((number) => `E${two(number)}`).join('');
      base = path.join(
        root,
        await existingFolder(root, /^(tv|tv[ ._-]?shows?|shows|series)$/i, 'TV Shows'),
        named,
        season === 0 ? 'Specials' : `Season ${two(season)}`,
        `${title} - S${two(season)}${episodes}`,
      );
    }
    // A second copy in another quality is welcome, but nothing is ever replaced.
    const { resolution } = quality(entry.info!.video);
    const free = [base + extension, `${base} - ${resolution}${extension}`].find((file) => !existsSync(file));
    if (!free) throw new Error('This is already in the library, so the new copy was left in the Inbox.');
    return free;
  }

  private async moveSubtitles(entry: Entry, video: string): Promise<void> {
    const { dir, name } = path.parse(video);
    for (const subtitle of entry.file.sideSubtitles) {
      const suffix = [subtitle.language, subtitle.forced ? 'forced' : null].filter(Boolean);
      const extension = path.extname(subtitle.path).toLowerCase();
      const target = path.join(dir, [name, ...suffix].join('.') + extension);
      if (!existsSync(target)) await moveFile(subtitle.path, target);
    }
  }

  private async removeEmptyFolders(folder: string): Promise<void> {
    const root = this.config.inboxDir!;
    for (
      let current = folder;
      current !== root && current.startsWith(root);
      current = path.dirname(current)
    ) {
      // This only succeeds on an empty folder, so nothing can be lost.
      const removed = await rmdir(current).then(
        () => true,
        () => false,
      );
      if (!removed) return;
    }
  }

  private update(entry: Entry, changes: Partial<InboxItem>): void {
    Object.assign(entry, changes);
    this.events.announce('review.changed');
  }
}

const newEntry = (id: string, file: FoundFile): Entry => ({
  id,
  fileName: file.relative,
  sizeBytes: file.size,
  status: 'arriving',
  reason: null,
  guess: null,
  suggestions: [],
  file,
  unchangedSince: Date.now(),
  examined: false,
  info: null,
});

export const toResult = (candidate: Candidate): MetadataResult => ({
  tmdbId: candidate.tmdbId,
  kind: candidate.kind,
  title: candidate.title,
  year: candidate.year,
  overview: candidate.overview,
  poster: artwork('poster', candidate.posterPath),
});

async function existingFolder(root: string, pattern: RegExp, fallback: string): Promise<string> {
  const entries = await readdir(root, { withFileTypes: true });
  return entries.find((entry) => entry.isDirectory() && pattern.test(entry.name))?.name ?? fallback;
}

/** Moves a file without ever replacing another one. The original goes only once the copy is complete. */
export async function moveFile(from: string, to: string): Promise<void> {
  if (existsSync(to)) throw new Error(`There is already a file at ${to}.`);
  try {
    await rename(from, to);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
  }
  // The two folders are on different drives, so it has to be copied.
  const partial = `${to}.partial`;
  try {
    await rm(partial, { force: true }); // Left behind if the server stopped half way.
    await copyFile(from, partial, constants.COPYFILE_EXCL);
    const [source, copy] = await Promise.all([stat(from), stat(partial)]);
    if (source.size !== copy.size) throw new Error('The copy is not complete.');
    await utimes(partial, source.atime, source.mtime);
    await rename(partial, to);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
  await rm(from);
}
