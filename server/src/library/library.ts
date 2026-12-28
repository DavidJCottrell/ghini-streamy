import path from 'node:path';
import type {
  CastMember,
  Episode,
  EpisodeDetail,
  Home,
  MediaFile,
  Movie,
  MovieDetail,
  Show,
  ShowDetail,
  SwipeCard,
  WatchState,
} from '../api/schemas.js';
import type { Database } from '../db.js';
import { normalise } from '../media/names.js';
import { audioTracks, type MediaInfo, quality, type SideSubtitle, subtitleTracks } from '../media/probe.js';
import { artwork } from '../metadata/artwork.js';
import { notFound, now } from '../util.js';

interface ProgressColumns {
  position: number | null;
  duration: number | null;
  watched: number | null;
  progress_at: string | null;
}

interface TitleRow extends ProgressColumns {
  id: string;
  kind: 'movie' | 'show';
  title: string;
  original_title: string | null;
  year: number | null;
  overview: string | null;
  tagline: string | null;
  runtime_minutes: number | null;
  certification: string | null;
  rating: number | null;
  genres: string;
  cast_members: string;
  directors: string;
  poster_path: string | null;
  backdrop_path: string | null;
  tmdb_id: number | null;
  added_at: string;
}

interface ShowRow extends TitleRow {
  season_count: number;
  episode_count: number;
  watched_count: number;
}

interface EpisodeRow extends ProgressColumns {
  id: string;
  show_id: string;
  season: number;
  number: number;
  title: string | null;
  overview: string | null;
  air_date: string | null;
  runtime_minutes: number | null;
  still_path: string | null;
  show_title: string;
  show_poster: string | null;
  show_backdrop: string | null;
}

export interface StoredFile {
  id: string;
  path: string;
  size: number;
  info: MediaInfo;
  sideSubtitles: SideSubtitle[];
}

export interface TitleQuery {
  sort?: 'title' | 'added' | 'year' | 'rating' | 'random';
  genre?: string;
  watched?: boolean;
  limit?: number;
  offset?: number;
}

/** True when an item has at least one readable file on a connected drive. */
const available = (item: string) => `EXISTS (
  SELECT 1 FROM file_items JOIN files ON files.id = file_items.file_id
  WHERE file_items.item_id = ${item} AND files.missing = 0 AND files.info IS NOT NULL)`;

const PROGRESS = 'p.position, p.duration, p.watched, p.updated_at AS progress_at';

const MOVIES = `
  SELECT t.*, ${PROGRESS} FROM titles t
  LEFT JOIN progress p ON p.item_id = t.id AND p.user_id = :user
  WHERE t.kind = 'movie' AND ${available('t.id')}`;

const SHOWS = `
  SELECT t.*, counts.* FROM titles t JOIN (
    SELECT e.show_id, count(DISTINCT e.season) AS season_count, count(*) AS episode_count,
      coalesce(sum(p.watched), 0) AS watched_count, max(e.added_at) AS latest_episode
    FROM episodes e LEFT JOIN progress p ON p.item_id = e.id AND p.user_id = :user
    WHERE ${available('e.id')} GROUP BY e.show_id
  ) counts ON counts.show_id = t.id
  WHERE t.kind = 'show'`;

const EPISODES = `
  SELECT e.*, ${PROGRESS}, t.title AS show_title, t.poster_path AS show_poster,
    t.backdrop_path AS show_backdrop
  FROM episodes e JOIN titles t ON t.id = e.show_id
  LEFT JOIN progress p ON p.item_id = e.id AND p.user_id = :user
  WHERE ${available('e.id')}`;

const ORDER = {
  title: 't.sort_title, t.year',
  added: 't.added_at DESC, t.sort_title',
  year: 't.year DESC, t.sort_title',
  rating: 't.rating DESC, t.sort_title',
  random: 'random()',
};

/** Past this share of the running time only the credits are left, so it counts as watched. */
const WATCHED_SHARE = 0.92;
/** Opening something by mistake should not put it under "continue watching". */
const STARTED_SECONDS = 30;

/** Reads the library as one person sees it, and records what they have watched. */
export class Library {
  constructor(private readonly db: Database) {}

  // --- Films ---

  listMovies(user: string, query: TitleQuery): { items: Movie[]; total: number } {
    const filter = `${query.genre ? 'AND EXISTS (SELECT 1 FROM json_each(t.genres) WHERE value = :genre)' : ''}
      ${query.watched === undefined ? '' : `AND coalesce(p.watched, 0) = ${query.watched ? 1 : 0}`}`;
    const { rows, total } = this.page<TitleRow>(
      `${MOVIES} ${filter}`,
      user,
      query,
      ORDER[query.sort ?? 'title'],
    );
    return { items: this.movies(rows), total };
  }

  /** Films by id, in the order given. Any that are gone are left out. */
  moviesById(user: string, ids: string[]): SwipeCard[] {
    const rows = this.db.all<TitleRow>(`${MOVIES} AND t.id IN (SELECT value FROM json_each(:ids))`, {
      user,
      ids: JSON.stringify(ids),
    });
    const cards = this.movies(rows).map((movie, index) => ({
      ...movie,
      overview: rows[index]!.overview,
      cast: castMembers(rows[index]!),
    }));
    const byId = new Map(cards.map((card) => [card.id, card]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  movie(user: string, id: string): MovieDetail {
    const row = this.db.get<TitleRow>(`${MOVIES} AND t.id = :id`, { user, id });
    if (!row) throw notFound('That film');
    return {
      ...this.movies([row])[0]!,
      ...details(row),
      favorite: this.isFavorite(user, id),
      files: this.files(id).map(describeFile),
    };
  }

  // --- Shows ---

  listShows(user: string, query: TitleQuery): { items: Show[]; total: number } {
    const filter = `${query.genre ? 'AND EXISTS (SELECT 1 FROM json_each(t.genres) WHERE value = :genre)' : ''}
      ${query.watched === undefined ? '' : `AND (watched_count = episode_count) = ${query.watched ? 1 : 0}`}`;
    // A show counts as newly added when it gains an episode.
    const order = query.sort === 'added' ? 'latest_episode DESC, t.sort_title' : ORDER[query.sort ?? 'title'];
    const { rows, total } = this.page<ShowRow>(`${SHOWS} ${filter}`, user, query, order);
    return { items: rows.map(toShow), total };
  }

  show(user: string, id: string): ShowDetail {
    const row = this.db.get<ShowRow>(`${SHOWS} AND t.id = :id`, { user, id });
    if (!row) throw notFound('That show');
    const episodes = this.episodes(user, 'e.show_id = :id ORDER BY e.season, e.number', { id });
    const seasonRows = this.db.all<{
      number: number;
      name: string | null;
      overview: string | null;
      poster_path: string | null;
    }>('SELECT * FROM seasons WHERE show_id = ?', [id]);

    const seasons = [...new Set(episodes.map((episode) => episode.seasonNumber))].map((seasonNumber) => {
      const season = seasonRows.find((candidate) => candidate.number === seasonNumber);
      return {
        seasonNumber,
        name: season?.name ?? (seasonNumber === 0 ? 'Specials' : `Season ${seasonNumber}`),
        overview: season?.overview ?? null,
        poster: artwork('poster', season?.poster_path ?? null),
        episodes: episodes.filter((episode) => episode.seasonNumber === seasonNumber),
      };
    });
    // Specials go last, because few people start there.
    seasons.sort((a, b) => Number(a.seasonNumber === 0) - Number(b.seasonNumber === 0));
    return {
      ...toShow(row),
      ...details(row),
      favorite: this.isFavorite(user, id),
      seasons,
      nextEpisode: nextToWatch(episodes),
    };
  }

  episode(user: string, id: string): EpisodeDetail {
    const episode = this.episodes(user, 'e.id = :id', { id })[0];
    if (!episode) throw notFound('That episode');
    const order = this.episodes(user, 'e.show_id = :show ORDER BY e.season = 0, e.season, e.number', {
      show: episode.showId,
    }).map((other) => other.id);
    const place = order.indexOf(id);
    return {
      ...episode,
      files: this.files(id).map(describeFile),
      previousEpisodeId: order[place - 1] ?? null,
      nextEpisodeId: order[place + 1] ?? null,
    };
  }

  // --- Across the library ---

  home(user: string): Home {
    const partWatched = 'p.position > 0';
    const movies = this.movies(
      this.db.all<TitleRow>(`${MOVIES} AND ${partWatched} ORDER BY p.updated_at DESC LIMIT 20`, { user }),
    );
    const episodes = this.episodes(user, `${partWatched} ORDER BY p.updated_at DESC LIMIT 20`);
    // Only the latest episode of each show, so one show cannot fill the row.
    const latestEpisodes = episodes.filter(
      (episode, index) => episodes.findIndex((other) => other.showId === episode.showId) === index,
    );
    const continueWatching = [...movies, ...latestEpisodes]
      .sort((a, b) => b.watchState!.updatedAt.localeCompare(a.watchState!.updatedAt))
      .slice(0, 20);

    const recentShowIds = this.db.all<{ show_id: string }>(
      `SELECT e.show_id FROM progress p JOIN episodes e ON e.id = p.item_id
       WHERE p.user_id = ? GROUP BY e.show_id ORDER BY max(p.updated_at) DESC LIMIT 40`,
      [user],
    );
    const inProgress = new Set(latestEpisodes.map((episode) => episode.showId));
    const nextUp = recentShowIds
      .filter(({ show_id }) => !inProgress.has(show_id))
      .flatMap(({ show_id }) => {
        const all = this.episodes(user, 'e.show_id = :show ORDER BY e.season, e.number', { show: show_id });
        const next = nextToWatch(all);
        return next && !next.watchState?.watched ? [next] : [];
      })
      .slice(0, 20);

    return {
      continueWatching,
      nextUp,
      recentMovies: this.listMovies(user, { sort: 'added', limit: 20 }).items,
      recentShows: this.listShows(user, { sort: 'added', limit: 20 }).items,
    };
  }

  search(user: string, text: string): { movies: Movie[]; shows: Show[]; episodes: Episode[] } {
    const words = normalise(text).split(' ').filter(Boolean);
    if (words.length === 0) return { movies: [], shows: [], episodes: [] };
    const wanted = words.join(' ');
    const params: Record<string, string> = { user, start: `${wanted}%` };
    words.forEach((word, index) => {
      params[`word${index}`] = `%${word}%`;
    });
    const everyWord = (column: string) =>
      words.map((_, index) => `AND ${column} LIKE :word${index}`).join(' ');
    // Names that start with the search come first, then other names, then cast.
    const order =
      'ORDER BY t.search_text LIKE :start DESC, t.sort_title LIKE :start DESC, t.sort_title LIMIT 40';
    const { start: _, ...episodeParams } = params;

    return {
      movies: this.movies(this.db.all<TitleRow>(`${MOVIES} ${everyWord('t.search_text')} ${order}`, params)),
      shows: this.db.all<ShowRow>(`${SHOWS} ${everyWord('t.search_text')} ${order}`, params).map(toShow),
      episodes: this.episodes(
        user,
        `1 ${everyWord('e.title')} ORDER BY t.sort_title, e.season, e.number LIMIT 40`,
        episodeParams,
      ),
    };
  }

  genres(kind: 'movie' | 'show'): { name: string; count: number }[] {
    const present =
      kind === 'movie'
        ? available('t.id')
        : `EXISTS (SELECT 1 FROM episodes e WHERE e.show_id = t.id AND ${available('e.id')})`;
    return this.db.all(
      `SELECT genre.value AS name, count(*) AS count FROM titles t, json_each(t.genres) genre
       WHERE t.kind = ? AND ${present} GROUP BY genre.value ORDER BY genre.value`,
      [kind],
    );
  }

  counts(): { movies: number; shows: number; episodes: number } {
    const episodes = `episodes e WHERE ${available('e.id')}`;
    return this.db.get<{ movies: number; shows: number; episodes: number }>(
      `SELECT (SELECT count(*) FROM titles t WHERE t.kind = 'movie' AND ${available('t.id')}) AS movies,
        (SELECT count(DISTINCT e.show_id) FROM ${episodes}) AS shows,
        (SELECT count(*) FROM ${episodes}) AS episodes`,
    )!;
  }

  // --- Files ---

  /** The playable files of a film or episode, best picture first. */
  files(itemId: string): StoredFile[] {
    return this.db
      .all<{ id: string; path: string; size: number; info: string; side_subtitles: string }>(
        `SELECT files.* FROM files JOIN file_items ON file_items.file_id = files.id
         WHERE item_id = ? AND missing = 0 AND info IS NOT NULL`,
        [itemId],
      )
      .map((row) => ({
        id: row.id,
        path: row.path,
        size: row.size,
        info: JSON.parse(row.info) as MediaInfo,
        sideSubtitles: JSON.parse(row.side_subtitles) as SideSubtitle[],
      }))
      .sort((a, b) => b.info.video.width - a.info.video.width || b.info.bitrateKbps - a.info.bitrateKbps);
  }

  /** A name for a film or episode, for status screens. */
  itemTitle(itemId: string): string {
    const row = this.db.get<{ title: string }>(
      `SELECT title FROM titles WHERE id = :id UNION ALL
       SELECT t.title || ' S' || e.season || ' E' || e.number FROM episodes e
       JOIN titles t ON t.id = e.show_id WHERE e.id = :id`,
      { id: itemId },
    );
    return row?.title ?? 'Unknown';
  }

  // --- Watching ---

  resumePosition(user: string, itemId: string): number {
    return (
      this.db.get<{ position: number }>('SELECT position FROM progress WHERE user_id = ? AND item_id = ?', [
        user,
        itemId,
      ])?.position ?? 0
    );
  }

  saveProgress(user: string, itemId: string, position: number, duration: number): void {
    const finished = position >= duration * WATCHED_SHARE;
    const started = position >= Math.min(STARTED_SECONDS, duration * 0.05);
    if (!finished && !started && this.resumePosition(user, itemId) === 0) return;
    // Watching something again does not make it unwatched.
    this.db.run(
      `INSERT INTO progress VALUES (:user, :item, :position, :duration, :watched, :time)
       ON CONFLICT DO UPDATE SET position = :position, duration = :duration,
         watched = max(watched, :watched), updated_at = :time`,
      {
        user,
        item: itemId,
        position: finished || !started ? 0 : position,
        duration,
        watched: finished ? 1 : 0,
        time: now(),
      },
    );
  }

  setWatched(user: string, itemId: string, watched: boolean): void {
    const items = this.db.all<{ id: string }>(
      `SELECT id FROM titles WHERE id = :id AND kind = 'movie'
       UNION ALL SELECT id FROM episodes WHERE id = :id
       UNION ALL SELECT e.id FROM episodes e WHERE e.show_id = :id AND ${available('e.id')}`,
      { id: itemId },
    );
    if (items.length === 0) throw notFound('That title');
    this.db.transaction(() => {
      for (const { id } of items) {
        if (watched) {
          this.db.run(
            `INSERT INTO progress VALUES (?, ?, 0, ?, 1, ?)
             ON CONFLICT DO UPDATE SET position = 0, watched = 1, updated_at = excluded.updated_at`,
            [user, id, this.files(id)[0]?.info.durationSeconds ?? 0, now()],
          );
        } else {
          this.db.run('DELETE FROM progress WHERE user_id = ? AND item_id = ?', [user, id]);
        }
      }
    });
  }

  // --- Favorites ---

  /** The latest added first. Any whose files are away are left out until they return. */
  favorites(user: string): (Movie | Show)[] {
    const wanted = 'AND t.id IN (SELECT title_id FROM favorites WHERE user_id = :user)';
    const titles = [
      ...this.movies(this.db.all<TitleRow>(`${MOVIES} ${wanted}`, { user })),
      ...this.db.all<ShowRow>(`${SHOWS} ${wanted}`, { user }).map(toShow),
    ];
    const byId = new Map(titles.map((title) => [title.id, title]));
    return this.db
      .all<{ title_id: string }>(
        'SELECT title_id FROM favorites WHERE user_id = ? ORDER BY added_at DESC, rowid DESC',
        [user],
      )
      .flatMap(({ title_id }) => byId.get(title_id) ?? []);
  }

  setFavorite(user: string, titleId: string, favorite: boolean): void {
    if (!this.db.get('SELECT 1 FROM titles WHERE id = ?', [titleId])) throw notFound('That film or show');
    if (favorite) {
      this.db.run('INSERT INTO favorites VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [user, titleId, now()]);
    } else {
      this.db.run('DELETE FROM favorites WHERE user_id = ? AND title_id = ?', [user, titleId]);
    }
  }

  // --- Helpers ---

  private isFavorite(user: string, titleId: string): boolean {
    return (
      this.db.get('SELECT 1 FROM favorites WHERE user_id = ? AND title_id = ?', [user, titleId]) !== undefined
    );
  }

  private page<T>(sql: string, user: string, query: TitleQuery, order: string): { rows: T[]; total: number } {
    const params = { user, ...(query.genre ? { genre: query.genre } : {}) };
    const { total } = this.db.get<{ total: number }>(`SELECT count(*) AS total FROM (${sql})`, params)!;
    const rows = this.db.all<T>(`${sql} ORDER BY ${order} LIMIT :limit OFFSET :offset`, {
      ...params,
      limit: query.limit ?? 60,
      offset: query.offset ?? 0,
    });
    return { rows, total };
  }

  private movies(rows: TitleRow[]): Movie[] {
    return rows.map((row) => {
      const best = this.files(row.id)[0];
      return {
        kind: 'movie',
        ...titleFields(row),
        runtimeMinutes: row.runtime_minutes ?? (best ? Math.round(best.info.durationSeconds / 60) : null),
        quality: best ? quality(best.info.video) : null,
        watchState: watchState(row),
      };
    });
  }

  private episodes(user: string, where: string, params: Record<string, string> = {}): Episode[] {
    return this.db.all<EpisodeRow>(`${EPISODES} AND ${where}`, { user, ...params }).map((row) => {
      const best = this.files(row.id)[0];
      return {
        kind: 'episode',
        id: row.id,
        showId: row.show_id,
        showTitle: row.show_title,
        seasonNumber: row.season,
        episodeNumber: row.number,
        title: row.title ?? `Episode ${row.number}`,
        overview: row.overview,
        airDate: row.air_date,
        runtimeMinutes: row.runtime_minutes ?? (best ? Math.round(best.info.durationSeconds / 60) : null),
        still: artwork('still', row.still_path),
        showPoster: artwork('poster', row.show_poster),
        showBackdrop: artwork('backdrop', row.show_backdrop),
        quality: best ? quality(best.info.video) : null,
        watchState: watchState(row),
      };
    });
  }
}

/** What pressing Play on a show should start. The episodes must be in order. */
export function nextToWatch(episodes: Episode[]): Episode | null {
  const main = episodes.filter((episode) => episode.seasonNumber > 0);
  const order = main.length > 0 ? main : episodes;
  let latest = -1;
  order.forEach((episode, index) => {
    const time = episode.watchState?.updatedAt;
    // Marking a whole show as watched gives equal times, where the last episode should win.
    if (time && time >= (order[latest]?.watchState?.updatedAt ?? '')) latest = index;
  });
  if (latest === -1) return order[0] ?? null;
  const last = order[latest]!;
  if (last.watchState!.positionSeconds > 0 || !last.watchState!.watched) return last;
  return (
    order.slice(latest + 1).find((episode) => !episode.watchState?.watched) ??
    order.find((episode) => !episode.watchState?.watched) ??
    order[0] ??
    null
  );
}

function titleFields(row: TitleRow) {
  return {
    id: row.id,
    title: row.title,
    year: row.year,
    genres: JSON.parse(row.genres) as string[],
    certification: row.certification,
    rating: row.rating,
    poster: artwork('poster', row.poster_path),
    backdrop: artwork('backdrop', row.backdrop_path),
    addedAt: row.added_at,
    matched: row.tmdb_id !== null,
  };
}

const toShow = (row: ShowRow): Show => ({
  kind: 'show',
  ...titleFields(row),
  seasonCount: row.season_count,
  episodeCount: row.episode_count,
  watchedCount: row.watched_count,
});

const castMembers = (row: TitleRow): CastMember[] =>
  (
    JSON.parse(row.cast_members) as { name: string; character: string | null; photoPath: string | null }[]
  ).map(({ name, character, photoPath }) => ({ name, character, photo: artwork('photo', photoPath) }));

const details = (row: TitleRow) => ({
  overview: row.overview,
  tagline: row.tagline,
  originalTitle: row.original_title,
  cast: castMembers(row),
  directors: JSON.parse(row.directors) as string[],
});

const watchState = (row: ProgressColumns): WatchState | null =>
  row.progress_at === null
    ? null
    : {
        positionSeconds: row.position ?? 0,
        durationSeconds: row.duration ?? 0,
        watched: row.watched === 1,
        updatedAt: row.progress_at,
      };

const describeFile = (file: StoredFile): MediaFile => ({
  id: file.id,
  fileName: path.basename(file.path),
  container: file.info.container,
  sizeBytes: file.size,
  durationSeconds: file.info.durationSeconds,
  width: file.info.video.width,
  height: file.info.video.height,
  videoCodec: file.info.video.codec,
  quality: quality(file.info.video),
  audioTracks: audioTracks(file.info),
  subtitleTracks: subtitleTracks(file.info, file.sideSubtitles),
});
