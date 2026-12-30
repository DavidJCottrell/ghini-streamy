import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  Moment,
  TitleWarnings,
  Topic,
  Triggers,
  Warning,
  WarningComment,
  WarningMarks,
} from '../api/schemas.js';
import type { Config } from '../config.js';
import type { Database } from '../db.js';
import { normalise } from '../media/names.js';
import { AppError, errorText, type Logger, newId, notFound } from '../util.js';
import { marksFor, type Playing } from './warningTimes.js';

interface TitleRow {
  kind: 'movie' | 'show';
  title: string;
  original_title: string | null;
  year: number | null;
  tmdb_id: number | null;
}

/** The parts of DoesTheDogDie.com's answers that are used. Anything may be missing. */
interface RawTopic {
  id: number;
  name?: string;
  keywords?: string | null;
}
interface RawItem {
  id: number;
  name?: string;
  releaseYear?: number | string | null;
  itemTypeId?: number;
  itemTypeName?: string;
  tmdbId?: number | null;
}
interface RawItemDetail extends RawItem {
  topicItemStats?: { topicId: number; yesSum?: number; noSum?: number }[];
}
interface RawRating {
  yes?: number;
  no?: number;
  /** How helpful others found it. */
  voteSum?: number;
  /** The comment. */
  triggerDescription?: string | null;
  index1?: number | null;
  index2?: number | null;
  position1?: number | null;
  position2?: number | null;
  position3?: number | null;
  safePosition1?: number | null;
  safePosition2?: number | null;
  safePosition3?: number | null;
  cueDescription?: string | null;
}

/** What people voted about one title. `itemId` is null when the site does not have it. */
interface Votes {
  itemId: number | null;
  topics: Record<string, { yes: number; no: number }>;
}

/** What people wrote about one topic in one title. */
interface Details {
  moments: Moment[];
  comments: WarningComment[];
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const FRESH = 7 * DAY;
/** Someone may add a missing title or be the first to vote, so those are asked about again sooner. */
const FRESH_WHEN_EMPTY = DAY;
/** Their terms allow copies for speed, but none older than 30 days. */
const OLDEST = 28 * DAY;
/** The free tier allows 30 requests a minute. */
const PER_MINUTE = 28;
const MOST_DETAILS = 50;
/** With fewer votes than this, "no" is one or two people's memory. */
const ENOUGH_VOTES = 5;
/** From this share of yes votes, people disagree too much to call it a "no". */
const DISPUTED_SHARE = 0.2;

/**
 * Personal content warnings, from the votes on DoesTheDogDie.com. People rely on these, so anything that is not
 * certain is reported as not known, and never as a "no".
 */
export class ContentWarnings {
  private readonly lookups = new Map<string, Promise<unknown>>();
  private sent: number[] = [];
  private pausedUntil = 0;

  constructor(
    private readonly config: Config,
    private readonly db: Database,
    private readonly log: Logger,
  ) {}

  get configured(): boolean {
    return this.key() !== null;
  }

  /** An empty key switches the warnings off. Throws a readable error when a new one is refused. */
  async saveKey(key: string): Promise<void> {
    this.pausedUntil = 0;
    if (key) await this.request('/topics', key);
    this.db.run('INSERT INTO settings VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value', [
      'dtdd_key',
      key,
    ]);
    // Without a key, their terms leave no right to keep any of it.
    if (!this.configured) await rm(this.folder, { recursive: true, force: true });
  }

  async triggers(user: string): Promise<Triggers> {
    return {
      available: this.configured,
      topics: this.configured ? await this.topics() : [],
      chosen: this.chosen(user),
    };
  }

  choose(user: string, topicIds: number[]): void {
    this.db.transaction(() => {
      this.db.run('DELETE FROM triggers WHERE user_id = ?', [user]);
      for (const topic of new Set(topicIds)) this.db.run('INSERT INTO triggers VALUES (?, ?)', [user, topic]);
    });
  }

  /** When the warnings happen in a film or episode, as far as anyone has said. */
  async marks(who: string | string[], itemId: string): Promise<WarningMarks> {
    const item = this.db.get<{
      title_id: string;
      season: number | null;
      number: number | null;
      runtime_minutes: number | null;
    }>(
      `SELECT id AS title_id, NULL AS season, NULL AS number, runtime_minutes
         FROM titles WHERE id = ? AND kind = 'movie'
       UNION ALL
       SELECT show_id, season, number, runtime_minutes FROM episodes WHERE id = ?`,
      [itemId, itemId],
    );
    if (!item) throw notFound('That film or episode');
    const found = await this.forTitle(who, item.title_id, true, Number.POSITIVE_INFINITY);
    if (found.state === 'off') return { state: 'off', marks: [], untimed: [] };
    if (found.state === 'unavailable') return { state: 'unavailable', marks: [], untimed: [] };

    const playing: Playing = {
      episode:
        item.season === null || item.number === null ? null : { season: item.season, number: item.number },
      runtimeMinutes: item.runtime_minutes,
    };
    let state: WarningMarks['state'] = 'ready';
    const untimed: string[] = [];
    const marks = found.warnings.flatMap((warning) => {
      // Someone's comments could not be fetched, so there may be times that are missing.
      if (warning.yesVotes > 0 && warning.moments === null) state = 'unavailable';
      const own = marksFor(warning.name, warning.moments ?? [], warning.comments ?? [], playing);
      if (own.length === 0 && warning.answer !== 'no') untimed.push(warning.name);
      return own;
    });
    marks.sort((a, b) => a.seconds - b.seconds);
    return { state, marks, untimed };
  }

  /** Warnings about a film or show, for only what this person chose. */
  async forTitle(
    who: string | string[],
    titleId: string,
    withMoments: boolean,
    mostDetails = MOST_DETAILS,
  ): Promise<TitleWarnings> {
    const title = this.db.get<TitleRow>(
      'SELECT kind, title, original_title, year, tmdb_id FROM titles WHERE id = ?',
      [titleId],
    );
    if (!title) throw notFound('That film or show');
    const chosen = [...new Set([who].flat().flatMap((id) => this.chosen(id)))].sort((a, b) => a - b);
    if (chosen.length === 0) return { state: 'off', message: null, url: null, warnings: [] };

    try {
      const topics = new Map((await this.topics()).map((topic) => [topic.id, topic.name]));
      const what = title.kind === 'movie' ? 'film' : 'show';
      const votes = title.tmdb_id === null ? null : await this.votes(title, title.tmdb_id);
      const itemId = votes?.itemId ?? null;
      const warnings: Warning[] = await Promise.all(
        chosen.map(async (topicId) => {
          const { yes, no } = votes?.topics[topicId] ?? { yes: 0, no: 0 };
          const details =
            withMoments && itemId !== null && yes > 0 ? await this.details(itemId, topicId) : null;
          return {
            topicId,
            name: topics.get(topicId) ?? 'Something no longer listed on DoesTheDogDie.com',
            answer: judge(yes, no),
            yesVotes: yes,
            noVotes: no,
            moments: details?.moments.slice(0, mostDetails) ?? null,
            comments: details?.comments.slice(0, mostDetails) ?? null,
          };
        }),
      );
      warnings.sort((a, b) => ORDER.indexOf(a.answer) - ORDER.indexOf(b.answer));
      return {
        state: itemId === null ? 'unlisted' : 'ready',
        message:
          title.tmdb_id === null
            ? `This ${what} could not be identified, so nothing is known about what is in it.`
            : itemId === null
              ? `DoesTheDogDie.com does not have this ${what}, so nothing is known about what is in it.`
              : null,
        url: itemId === null ? null : `https://www.doesthedogdie.com/media/${itemId}`,
        warnings,
      };
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return { state: 'unavailable', message: error.message, url: null, warnings: [] };
    }
  }

  /** Deletes copies that are too old to keep, including those of titles nobody looks at any more. */
  async cleanUp(): Promise<void> {
    for (const name of await readdir(this.folder).catch(() => [])) {
      const file = path.join(this.folder, name);
      if (!(await readCopy(file))) await rm(file, { force: true });
    }
  }

  // --- Lookups ---

  private topics(): Promise<Topic[]> {
    return this.cached('topics', async () => {
      const topics = asList<RawTopic>(await this.request('/topics'))
        .filter((topic) => Number.isInteger(topic.id) && topic.name)
        .map(({ id, name, keywords }) => ({ id, name: capitalise(name!), keywords: keywords ?? '' }));
      return topics.sort((a, b) => a.name.localeCompare(b.name));
    });
  }

  private votes(title: TitleRow, tmdbId: number): Promise<Votes> {
    return this.cached(
      `${title.kind}-${tmdbId}`,
      async () => {
        const item = pickItem(title, tmdbId, asList<RawItem>(await this.request(`/items?tmdb=${tmdbId}`)));
        if (!item) return { itemId: null, topics: {} };
        const { topicItemStats } = (await this.request(`/items/${item.id}`)) as RawItemDetail;
        const topics: Votes['topics'] = {};
        for (const { topicId, yesSum, noSum } of asList<NonNullable<typeof topicItemStats>[number]>(
          topicItemStats,
        )) {
          // Without both numbers, a missing "yes" could pass for nobody having said so.
          if (!Number.isFinite(yesSum) || !Number.isFinite(noSum)) continue;
          topics[topicId] = { yes: count(yesSum), no: count(noSum) };
        }
        return { itemId: item.id, topics };
      },
      (votes) => Object.keys(votes.topics).length === 0,
    );
  }

  /** Null when they could not be fetched. The votes are worth showing without them. */
  private async details(itemId: number, topicId: number): Promise<Details | null> {
    try {
      return await this.cached(`details-${itemId}-${topicId}`, async () =>
        toDetails(asList<RawRating>(await this.request(`/items/${itemId}/ratings?topicId=${topicId}`))),
      );
    } catch (error) {
      if (error instanceof AppError) return null;
      throw error;
    }
  }

  /** Answers from the copy on disk while it is fresh, and from an older one when the site cannot be asked. */
  private async cached<T>(
    name: string,
    fetchIt: () => Promise<T>,
    isEmpty: (value: T) => boolean = () => false,
  ): Promise<T> {
    if (!this.configured) {
      throw new AppError(409, 'warnings_not_configured', 'Content warnings are not set up on the server.');
    }
    const file = path.join(this.folder, `${name}.json`);
    const copy = await readCopy<T>(file);
    if (copy && copy.age < (isEmpty(copy.value) ? FRESH_WHEN_EMPTY : FRESH)) return copy.value;

    // Two people looking at the same film need only one lookup.
    let lookup = this.lookups.get(name) as Promise<T> | undefined;
    if (!lookup) {
      lookup = fetchIt()
        .then(async (value) => {
          if (this.configured) await writeCopy(file, value);
          return value;
        })
        .finally(() => this.lookups.delete(name));
      this.lookups.set(name, lookup);
    }
    try {
      return await lookup;
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      this.log.warn({ reason: errorText(error) }, 'Could not look up content warnings');
      if (copy) return copy.value;
      throw error;
    }
  }

  private async request(address: string, key = this.key()): Promise<unknown> {
    const now = Date.now();
    this.sent = this.sent.filter((time) => time > now - MINUTE);
    if (now < this.pausedUntil || this.sent.length >= PER_MINUTE) throw busy();
    this.sent.push(now);

    let response: Response;
    let body: unknown;
    try {
      response = await fetch(this.config.warningsUrl + address, {
        headers: { 'x-api-key': key ?? '', accept: 'application/json' },
        signal: AbortSignal.timeout(8_000),
      });
      body = await response.json().catch(() => null);
    } catch {
      throw new AppError(502, 'warnings_unreachable', 'DoesTheDogDie.com could not be reached.');
    }
    if (response.ok && body !== null) return body;
    if (response.status === 401 || response.status === 403) {
      throw new AppError(400, 'warnings_key_rejected', 'DoesTheDogDie.com did not accept the key.');
    }
    if (response.status === 404 && address.startsWith('/items')) return address.includes('?') ? [] : {};
    if (response.status === 429) {
      const seconds = Number(response.headers.get('retry-after')) || 60;
      // Asks again within the hour at the latest, in case the site means something else by it.
      this.pausedUntil = now + Math.min(seconds, 3600) * 1000;
      throw busy();
    }
    throw new AppError(502, 'warnings_error', `DoesTheDogDie.com answered with error ${response.status}.`);
  }

  // --- Stored here ---

  private chosen(user: string): number[] {
    return this.db
      .all<{ topic_id: number }>('SELECT topic_id FROM triggers WHERE user_id = ? ORDER BY topic_id', [user])
      .map((row) => row.topic_id);
  }

  private key(): string | null {
    const saved = this.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'dtdd_key'");
    return this.config.warningsKey ?? (saved?.value || null);
  }

  /** Kept out of the database, whose backups would hold on to copies for too long. */
  private get folder(): string {
    return path.join(this.config.dataDir, 'content-warnings');
  }
}

const ORDER: Warning['answer'][] = ['yes', 'unclear', 'unknown', 'no'];

const busy = () => new AppError(503, 'warnings_busy', 'DoesTheDogDie.com cannot be asked again just yet.');

/** Leans towards warning: a tie is a "yes", and a "no" needs several votes that mostly agree. */
export function judge(yes: number, no: number): Warning['answer'] {
  if (yes + no === 0) return 'unknown';
  if (yes >= no) return 'yes';
  return yes + no < ENOUGH_VOTES || yes / (yes + no) >= DISPUTED_SHARE ? 'unclear' : 'no';
}

/** TMDB numbers films and shows separately, so the same number can be one of each. */
function pickItem(title: TitleRow, tmdbId: number, items: RawItem[]): RawItem | null {
  const names = [title.title, title.original_title ?? ''].map(normalise).filter(Boolean);
  const fitting = items.filter((item) => {
    const type = item.itemTypeName ?? '';
    const isKind =
      title.kind === 'movie'
        ? item.itemTypeId === 15 || /^(movie|film)/i.test(type)
        : item.itemTypeId === 16 || /^tv/i.test(type);
    const year = Number(item.releaseYear) || null;
    const isNamed = names.includes(normalise(item.name ?? ''));
    const isYear = year !== null && title.year !== null && Math.abs(year - title.year) <= 1;
    return Number.isInteger(item.id) && item.tmdbId === tmdbId && isKind && (isNamed || isYear);
  });
  // Two that fit is a muddle on their side, and guessing between them could hide a warning.
  return fitting.length === 1 ? fitting[0]! : null;
}

/** Most people write the time in their comment instead of filling it in, so every comment is kept. */
function toDetails(ratings: RawRating[]): Details {
  const moments: Moment[] = [];
  const comments: (WarningComment & { helpful: number })[] = [];
  for (const rating of ratings) {
    const [yes, no] = [count(rating.yes), count(rating.no)];
    const seasonNumber = indexOf(rating.index1);
    const episodeNumber = indexOf(rating.index2);
    const seconds = secondsOf(rating.position1, rating.position2, rating.position3);
    const comment = textOf(rating.triggerDescription);
    const cue = textOf(rating.cueDescription);
    if (yes > 0 && yes >= no && (seconds !== null || episodeNumber !== null)) {
      const untilSeconds = secondsOf(rating.safePosition1, rating.safePosition2, rating.safePosition3);
      moments.push({ seasonNumber, episodeNumber, seconds, untilSeconds, cue, comment });
      continue;
    }
    const text = comment ?? (cue && `Just before: ${cue}`);
    if (!text) continue;
    comments.push({
      text,
      saysNo: no > yes,
      seasonNumber,
      episodeNumber,
      helpful: Number(rating.voteSum) || 0,
    });
  }
  moments.sort(
    (a, b) =>
      (a.seasonNumber ?? 0) - (b.seasonNumber ?? 0) ||
      (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0) ||
      (a.seconds ?? 0) - (b.seconds ?? 0),
  );
  comments.sort((a, b) => b.helpful - a.helpful);
  return {
    moments,
    comments: comments.map(({ helpful: _, ...comment }) => comment),
  };
}

const textOf = (value: unknown): string | null => (typeof value === 'string' && value.trim()) || null;

const count = (value: unknown): number => Math.max(0, Number(value) || 0);

/** They write -1 for a season or episode that nobody filled in. */
const indexOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;

function secondsOf(hours: unknown, minutes: unknown, seconds: unknown): number | null {
  return count(hours) * 3600 + count(minutes) * 60 + count(seconds) || null;
}

function asList<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  throw new AppError(502, 'warnings_error', 'DoesTheDogDie.com sent an answer that could not be read.');
}

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

async function readCopy<T>(file: string): Promise<{ age: number; value: T } | null> {
  try {
    const { at, value } = JSON.parse(await readFile(file, 'utf8')) as { at: number; value: T };
    const age = Date.now() - at;
    return age >= 0 && age < OLDEST ? { age, value } : null;
  } catch {
    return null;
  }
}

async function writeCopy(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  // Renamed into place, so a half-written copy is never read.
  const partial = `${file}.${newId('part')}`;
  await writeFile(partial, JSON.stringify({ at: Date.now(), value }));
  await rename(partial, file);
}
