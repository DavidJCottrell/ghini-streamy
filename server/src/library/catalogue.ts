import path from 'node:path';
import type { Guess } from '../api/schemas.js';
import type { Database } from '../db.js';
import { normalise, sortTitle } from '../media/names.js';
import type { TitleDetails, Tmdb } from '../metadata/tmdb.js';
import { errorText, type Logger, newId, notFound, now } from '../util.js';

type Kind = 'movie' | 'show';

interface TitleRow {
  id: string;
  kind: Kind;
  title: string;
  year: number | null;
  tmdb_id: number | null;
}

const DAY = 24 * 60 * 60 * 1000;
const RETRY_UNKNOWN_AFTER = 7 * DAY;
const REFRESH_AFTER = 90 * DAY;

/** Writes films, shows and episodes: linking files to them and filling in their details. */
export class Catalogue {
  constructor(
    private readonly db: Database,
    private readonly tmdb: Tmdb,
    private readonly log: Logger,
  ) {}

  /**
   * Connects a file to its film or episodes, creating them when they are new. `addedAt` is the date
   * of the file, so a first scan of an old collection still sorts sensibly by newest.
   */
  link(fileId: string, guess: Guess, tmdbId: number | null, addedAt: string): void {
    this.db.transaction(() => {
      const titleId = this.titleFor(guess, tmdbId, addedAt);
      const items =
        guess.kind === 'movie'
          ? [titleId]
          : guess.episodeNumbers.map((number) =>
              this.episodeFor(titleId, guess.seasonNumber ?? 1, number, addedAt),
            );
      this.db.run('DELETE FROM file_items WHERE file_id = ?', [fileId]);
      for (const item of new Set(items)) this.db.run('INSERT INTO file_items VALUES (?, ?)', [fileId, item]);
    });
  }

  /** Looks up everything that is new or out of date. `onChange` is called as details arrive. */
  async lookUpMissing(onChange: () => void): Promise<void> {
    if (!this.tmdb.configured) return;
    const before = (age: number) => new Date(Date.now() - age).toISOString();
    const titles = this.db.all<TitleRow>(
      `SELECT * FROM titles t WHERE (looked_up_at IS NULL
         OR (tmdb_id IS NULL AND looked_up_at < ?) OR looked_up_at < ?)
       AND (EXISTS (SELECT 1 FROM file_items WHERE item_id = t.id)
         OR EXISTS (SELECT 1 FROM episodes WHERE show_id = t.id))`,
      [before(RETRY_UNKNOWN_AFTER), before(REFRESH_AFTER)],
    );
    for (const title of titles) {
      try {
        const tmdbId = title.tmdb_id ?? (await this.identify(title));
        if (tmdbId) await this.match(title.id, tmdbId);
        else this.db.run('UPDATE titles SET looked_up_at = ? WHERE id = ?', [now(), title.id]);
        onChange();
      } catch (error) {
        // One bad title should not stop the rest. It is tried again on the next scan.
        this.log.warn({ title: title.title, reason: errorText(error) }, 'Could not look up a title');
      }
    }

    const seasons = this.db.all<{ show_id: string; season: number; tmdb_id: number }>(
      `SELECT DISTINCT e.show_id, e.season, t.tmdb_id FROM episodes e
       JOIN titles t ON t.id = e.show_id
       LEFT JOIN seasons s ON s.show_id = e.show_id AND s.number = e.season
       WHERE t.tmdb_id IS NOT NULL AND (s.looked_up_at IS NULL OR s.looked_up_at < ?)`,
      [before(REFRESH_AFTER)],
    );
    for (const { show_id, season, tmdb_id } of seasons) {
      try {
        await this.lookUpSeason(show_id, season, tmdb_id);
        onChange();
      } catch (error) {
        this.log.warn({ show: show_id, season, reason: errorText(error) }, 'Could not look up a season');
      }
    }
  }

  /** Sets what a title is. Returns its id, which changes when it joins one already in the library. */
  async match(titleId: string, tmdbId: number): Promise<string> {
    const title = this.db.get<TitleRow>('SELECT * FROM titles WHERE id = ?', [titleId]);
    if (!title) throw notFound('That title');
    const details = await this.tmdb.details(title.kind, tmdbId);

    return this.db.transaction(() => {
      const twin = this.db.get<{ id: string }>(
        'SELECT id FROM titles WHERE kind = ? AND tmdb_id = ? AND id <> ?',
        [title.kind, tmdbId, titleId],
      );
      const id = twin?.id ?? titleId;
      if (twin) this.merge(titleId, twin.id);
      if (title.tmdb_id !== tmdbId) {
        // The old names and pictures belong to a different show.
        this.db.run('DELETE FROM seasons WHERE show_id = ?', [id]);
      }
      this.saveDetails(id, details);
      return id;
    });
  }

  /** Fetches details again on the next scan, after a change of language or country. */
  forgetLookups(): void {
    this.db.run('UPDATE titles SET looked_up_at = NULL');
    this.db.run('UPDATE seasons SET looked_up_at = NULL');
  }

  /** Titles with files that TMDB could not identify. */
  unidentified(): { id: string; kind: Kind; title: string; year: number | null; fileNames: string[] }[] {
    const rows = this.db.all<TitleRow & { path: string }>(
      `SELECT DISTINCT t.*, f.path FROM titles t
       LEFT JOIN episodes e ON e.show_id = t.id
       JOIN file_items i ON i.item_id = coalesce(e.id, t.id)
       JOIN files f ON f.id = i.file_id AND f.missing = 0
       WHERE t.tmdb_id IS NULL ORDER BY t.sort_title, f.path`,
    );
    const titles = new Map<string, ReturnType<Catalogue['unidentified']>[number]>();
    for (const { id, kind, title, year, path: file } of rows) {
      const entry = titles.get(id) ?? { id, kind, title, year, fileNames: [] };
      entry.fileNames.push(path.basename(file));
      titles.set(id, entry);
    }
    return [...titles.values()];
  }

  private async identify(title: TitleRow): Promise<number | null> {
    const { match } = await this.tmdb.identify({
      kind: title.kind,
      title: title.title,
      year: title.year,
      seasonNumber: null,
      episodeNumbers: [],
    });
    return match?.tmdbId ?? null;
  }

  private titleFor(guess: Guess, tmdbId: number | null, addedAt: string): string {
    const key = `${guess.kind}:${normalise(guess.title) || guess.title}:${guess.year ?? ''}`;
    const known =
      tmdbId === null
        ? this.db.get<{ id: string }>('SELECT title_id AS id FROM title_keys WHERE key = ?', [key])
        : this.db.get<{ id: string }>('SELECT id FROM titles WHERE kind = ? AND tmdb_id = ?', [
            guess.kind,
            tmdbId,
          ]);
    const id = known?.id ?? newId(guess.kind === 'movie' ? 'mov' : 'sho');
    if (!known) {
      this.db.run(
        `INSERT INTO titles (id, kind, title, sort_title, search_text, year, tmdb_id, added_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          guess.kind,
          guess.title,
          sortTitle(guess.title),
          normalise(guess.title),
          guess.year,
          tmdbId,
          addedAt,
        ],
      );
    }
    this.db.run(
      'INSERT INTO title_keys VALUES (?, ?) ON CONFLICT DO UPDATE SET title_id = excluded.title_id',
      [key, id],
    );
    return id;
  }

  private episodeFor(showId: string, season: number, number: number, addedAt: string): string {
    const find = () =>
      this.db.get<{ id: string }>('SELECT id FROM episodes WHERE show_id = ? AND season = ? AND number = ?', [
        showId,
        season,
        number,
      ])?.id;
    const existing = find();
    if (existing) return existing;
    const id = newId('ep');
    this.db.run('INSERT INTO episodes (id, show_id, season, number, added_at) VALUES (?, ?, ?, ?, ?)', [
      id,
      showId,
      season,
      number,
      addedAt,
    ]);
    // Looks the season up again, to get the new episode's name.
    this.db.run('UPDATE seasons SET looked_up_at = NULL WHERE show_id = ? AND number = ?', [showId, season]);
    return id;
  }

  private async lookUpSeason(showId: string, number: number, tmdbId: number): Promise<void> {
    const season = await this.tmdb.season(tmdbId, number);
    this.db.transaction(() => {
      this.db.run(
        `INSERT INTO seasons VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET name = excluded.name,
           overview = excluded.overview, poster_path = excluded.poster_path,
           looked_up_at = excluded.looked_up_at`,
        [showId, number, season?.name ?? null, season?.overview ?? null, season?.posterPath ?? null, now()],
      );
      for (const episode of season?.episodes ?? []) {
        this.db.run(
          `UPDATE episodes SET title = ?, overview = ?, air_date = ?, runtime_minutes = ?, still_path = ?
           WHERE show_id = ? AND season = ? AND number = ?`,
          [
            episode.title,
            episode.overview,
            episode.airDate,
            episode.runtimeMinutes,
            episode.stillPath,
            showId,
            number,
            episode.number,
          ],
        );
      }
    });
  }

  private saveDetails(id: string, details: TitleDetails): void {
    const names = [details.title, details.originalTitle, ...details.cast.map((person) => person.name)];
    this.db.run(
      `UPDATE titles SET title = :title, sort_title = :sortTitle, search_text = :searchText,
         original_title = :originalTitle, year = :year, overview = :overview, tagline = :tagline,
         runtime_minutes = :runtime, certification = :certification, rating = :rating, genres = :genres,
         cast_members = :cast, directors = :directors, poster_path = :poster, backdrop_path = :backdrop,
         tmdb_id = :tmdbId, looked_up_at = :time
       WHERE id = :id`,
      {
        id,
        title: details.title,
        sortTitle: sortTitle(details.title),
        searchText: names.map((name) => normalise(name ?? '')).join(' '),
        originalTitle: details.originalTitle,
        year: details.year,
        overview: details.overview,
        tagline: details.tagline,
        runtime: details.runtimeMinutes,
        certification: details.certification,
        rating: details.rating,
        genres: JSON.stringify(details.genres),
        cast: JSON.stringify(details.cast),
        directors: JSON.stringify(details.directors),
        poster: details.posterPath,
        backdrop: details.backdropPath,
        tmdbId: details.tmdbId,
        time: now(),
      },
    );
  }

  /** Joins two entries for the same title, keeping everyone's progress and favorites. */
  private merge(from: string, into: string): void {
    this.moveItem(from, into);
    // Any left behind, because both were favorites, go when the title does.
    this.db.run('UPDATE OR IGNORE favorites SET title_id = ? WHERE title_id = ?', [into, from]);
    const episodes = this.db.all<{ id: string; season: number; number: number }>(
      'SELECT id, season, number FROM episodes WHERE show_id = ?',
      [from],
    );
    for (const episode of episodes) {
      const twin = this.db.get<{ id: string }>(
        'SELECT id FROM episodes WHERE show_id = ? AND season = ? AND number = ?',
        [into, episode.season, episode.number],
      );
      if (twin) this.moveItem(episode.id, twin.id);
      else this.db.run('UPDATE episodes SET show_id = ? WHERE id = ?', [into, episode.id]);
    }
    this.db.run('UPDATE title_keys SET title_id = ? WHERE title_id = ?', [into, from]);
    this.db.run('DELETE FROM titles WHERE id = ?', [from]);
  }

  private moveItem(from: string, into: string): void {
    this.db.run('UPDATE OR IGNORE file_items SET item_id = ? WHERE item_id = ?', [into, from]);
    this.db.run('DELETE FROM file_items WHERE item_id = ?', [from]);
    this.db.run('UPDATE OR IGNORE progress SET item_id = ? WHERE item_id = ?', [into, from]);
    this.db.run('DELETE FROM progress WHERE item_id = ?', [from]);
  }
}
