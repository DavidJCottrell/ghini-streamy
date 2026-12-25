import type { Guess } from '../api/schemas.js';
import type { Config } from '../config.js';
import type { Database } from '../db.js';
import { normalise } from '../media/names.js';
import { AppError } from '../util.js';

type Kind = 'movie' | 'show';

export interface Candidate {
  tmdbId: number;
  kind: Kind;
  title: string;
  originalTitle: string | null;
  year: number | null;
  overview: string | null;
  posterPath: string | null;
  votes: number;
}

export interface TitleDetails {
  tmdbId: number;
  title: string;
  originalTitle: string | null;
  year: number | null;
  overview: string | null;
  tagline: string | null;
  runtimeMinutes: number | null;
  certification: string | null;
  rating: number | null;
  genres: string[];
  cast: { name: string; character: string | null; photoPath: string | null }[];
  directors: string[];
  posterPath: string | null;
  backdropPath: string | null;
}

export interface SeasonDetails {
  name: string | null;
  overview: string | null;
  posterPath: string | null;
  episodes: {
    number: number;
    title: string | null;
    overview: string | null;
    airDate: string | null;
    runtimeMinutes: number | null;
    stillPath: string | null;
  }[];
}

/** The parts of TMDB's answers that are used. Anything may be missing. */
interface RawTitle {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  overview?: string;
  tagline?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_count?: number;
  vote_average?: number;
  runtime?: number;
  episode_run_time?: number[];
  genres?: { name: string }[];
  created_by?: { name: string }[];
  credits?: {
    cast?: { name: string; character?: string; profile_path?: string | null }[];
    crew?: { name: string; job: string }[];
  };
  release_dates?: { results?: { iso_3166_1: string; release_dates: { certification: string }[] }[] };
  content_ratings?: { results?: { iso_3166_1: string; rating: string }[] };
}

interface RawSeason {
  name?: string;
  overview?: string;
  poster_path?: string | null;
  episodes?: {
    episode_number: number;
    name?: string;
    overview?: string;
    air_date?: string | null;
    runtime?: number | null;
    still_path?: string | null;
  }[];
}

/** Looks films and shows up on The Movie Database. */
export class Tmdb {
  constructor(
    private readonly config: Config,
    private readonly db: Database,
  ) {}

  get configured(): boolean {
    return this.token() !== null;
  }

  get language(): string {
    return this.setting('language') ?? 'en-GB';
  }

  get country(): string {
    return this.setting('country') ?? 'GB';
  }

  save(changes: { tmdbToken?: string; language?: string; country?: string }): void {
    const values = {
      tmdb_token: changes.tmdbToken?.trim(),
      language: changes.language,
      country: changes.country,
    };
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) continue;
      this.db.run('INSERT INTO settings VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value', [
        key,
        value,
      ]);
    }
  }

  /** Throws a readable error when TMDB rejects the token. */
  async checkToken(token: string): Promise<void> {
    await this.fetch('/configuration', {}, token);
  }

  async search(kind: Kind, query: string, year?: number | null): Promise<Candidate[]> {
    const yearName = kind === 'movie' ? 'primary_release_year' : 'first_air_date_year';
    const { results = [] } = await this.fetch<{ results?: RawTitle[] }>(
      `/search/${kind === 'movie' ? 'movie' : 'tv'}`,
      { query, include_adult: 'false', ...(year ? { [yearName]: String(year) } : {}) },
    );
    return results.map((raw) => ({
      tmdbId: raw.id,
      kind,
      ...names(raw),
      overview: raw.overview || null,
      posterPath: raw.poster_path ?? null,
      votes: raw.vote_count ?? 0,
    }));
  }

  /** Finds what a guess refers to. `match` is null unless there is one clear answer. */
  async identify(guess: Guess): Promise<{ match: Candidate | null; candidates: Candidate[] }> {
    const candidates = await this.search(guess.kind, guess.title, guess.year);
    let match = pickMatch(guess, candidates);
    if (!match && guess.year !== null) {
      // The year may be off by one, or be part of the name, as in "Wonder Woman 1984".
      const [anyYear, withYear] = await Promise.all([
        this.search(guess.kind, guess.title),
        this.search(guess.kind, `${guess.title} ${guess.year}`),
      ]);
      match =
        pickMatch(guess, anyYear) ??
        pickMatch({ ...guess, title: `${guess.title} ${guess.year}`, year: null }, withYear);
      const known = new Set(candidates.map((candidate) => candidate.tmdbId));
      for (const extra of [...anyYear, ...withYear]) {
        if (!known.has(extra.tmdbId)) candidates.push(extra);
        known.add(extra.tmdbId);
      }
    }
    return { match, candidates: candidates.slice(0, 8) };
  }

  async details(kind: Kind, tmdbId: number): Promise<TitleDetails> {
    const raw = await this.fetch<RawTitle>(`/${kind === 'movie' ? 'movie' : 'tv'}/${tmdbId}`, {
      append_to_response: kind === 'movie' ? 'credits,release_dates' : 'credits,content_ratings',
    });
    return {
      tmdbId: raw.id,
      ...names(raw),
      overview: raw.overview || null,
      tagline: raw.tagline || null,
      runtimeMinutes: raw.runtime || raw.episode_run_time?.[0] || null,
      certification: this.certification(raw),
      rating: raw.vote_count ? Math.round((raw.vote_average ?? 0) * 10) / 10 : null,
      genres: (raw.genres ?? []).map((genre) => genre.name),
      cast: (raw.credits?.cast ?? []).slice(0, 20).map((person) => ({
        name: person.name,
        character: person.character || null,
        photoPath: person.profile_path ?? null,
      })),
      directors:
        kind === 'movie'
          ? (raw.credits?.crew ?? []).filter(({ job }) => job === 'Director').map(({ name }) => name)
          : (raw.created_by ?? []).map(({ name }) => name),
      posterPath: raw.poster_path ?? null,
      backdropPath: raw.backdrop_path ?? null,
    };
  }

  /** Null when TMDB has no such season, which happens when files are numbered differently. */
  async season(showTmdbId: number, number: number): Promise<SeasonDetails | null> {
    let raw: RawSeason;
    try {
      raw = await this.fetch<RawSeason>(`/tv/${showTmdbId}/season/${number}`);
    } catch (error) {
      if (error instanceof AppError && error.code === 'tmdb_not_found') return null;
      throw error;
    }
    return {
      name: raw.name || null,
      overview: raw.overview || null,
      posterPath: raw.poster_path ?? null,
      episodes: (raw.episodes ?? []).map((episode) => ({
        number: episode.episode_number,
        title: episode.name || null,
        overview: episode.overview || null,
        airDate: episode.air_date || null,
        runtimeMinutes: episode.runtime ?? null,
        stillPath: episode.still_path ?? null,
      })),
    };
  }

  private certification(raw: RawTitle): string | null {
    const release = raw.release_dates?.results?.find((entry) => entry.iso_3166_1 === this.country);
    const film = release?.release_dates.find((entry) => entry.certification)?.certification;
    const show = raw.content_ratings?.results?.find((entry) => entry.iso_3166_1 === this.country)?.rating;
    return film || show || null;
  }

  private token(): string | null {
    return this.config.tmdbToken ?? (this.setting('tmdb_token') || null);
  }

  private setting(key: string): string | undefined {
    return this.db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])?.value;
  }

  private async fetch<T>(path: string, query: Record<string, string> = {}, token = this.token()): Promise<T> {
    if (!token) {
      throw new AppError(
        409,
        'tmdb_not_configured',
        'Add a TMDB token in settings to look up films and shows.',
      );
    }
    const url = new URL(this.config.tmdbUrl + path);
    url.search = new URLSearchParams({ language: this.language, ...query }).toString();

    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await fetch(url, {
          headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
          signal: AbortSignal.timeout(15_000),
        });
      } catch {
        throw new AppError(
          502,
          'tmdb_unreachable',
          'TMDB could not be reached. Check the internet connection.',
        );
      }
      if (response.ok) return (await response.json()) as T;
      await response.body?.cancel();
      if (response.status === 401) {
        throw new AppError(400, 'tmdb_token_rejected', 'TMDB did not accept that token.');
      }
      if (response.status === 404) throw new AppError(404, 'tmdb_not_found', 'TMDB has no such title.');
      if (response.status !== 429 || attempt === 3) {
        throw new AppError(502, 'tmdb_error', `TMDB answered with error ${response.status}.`);
      }
      const wait = Math.min(Number(response.headers.get('retry-after')) || 2 ** attempt, 20);
      await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    }
  }
}

function names(raw: RawTitle) {
  const date = raw.release_date ?? raw.first_air_date ?? '';
  return {
    title: raw.title ?? raw.name ?? 'Untitled',
    originalTitle: raw.original_title ?? raw.original_name ?? null,
    year: /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null,
  };
}

/** A wrong match is worse than none, so this only answers when the name fits and one title stands out. */
export function pickMatch(guess: Guess, candidates: Candidate[]): Candidate | null {
  const wanted = normalise(guess.title);
  const fitting = candidates
    .filter(({ title, originalTitle }) =>
      [title, originalTitle ?? ''].some((name) => normalise(name) === wanted),
    )
    .filter(({ year }) => guess.year === null || (year !== null && Math.abs(year - guess.year) <= 1))
    .sort(
      (a, b) =>
        // With a known year, the exact year beats popularity.
        (guess.year === null ? 0 : Number(b.year === guess.year) - Number(a.year === guess.year)) ||
        b.votes - a.votes,
    );
  const [best, second] = fitting;
  if (!best) return null;
  const sameYear =
    second && (guess.year === null || (second.year === guess.year) === (best.year === guess.year));
  return !sameYear || best.votes >= Math.max(20, second.votes * 10) ? best : null;
}
