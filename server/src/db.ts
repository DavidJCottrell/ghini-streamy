import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

/** Each entry upgrades the database by one version. Never edit one that has been released. */
const migrations = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    color TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    is_admin INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE devices (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    client TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  );
  CREATE INDEX devices_user ON devices(user_id);

  CREATE TABLE titles (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    sort_title TEXT NOT NULL,
    search_text TEXT NOT NULL,
    original_title TEXT,
    year INTEGER,
    overview TEXT,
    tagline TEXT,
    runtime_minutes INTEGER,
    certification TEXT,
    rating REAL,
    genres TEXT NOT NULL DEFAULT '[]',
    cast_members TEXT NOT NULL DEFAULT '[]',
    directors TEXT NOT NULL DEFAULT '[]',
    poster_path TEXT,
    backdrop_path TEXT,
    tmdb_id INTEGER,
    added_at TEXT NOT NULL,
    looked_up_at TEXT
  );
  CREATE UNIQUE INDEX titles_tmdb ON titles(kind, tmdb_id) WHERE tmdb_id IS NOT NULL;

  -- Remembers which title each file name leads to, including corrections people make.
  CREATE TABLE title_keys (
    key TEXT PRIMARY KEY,
    title_id TEXT NOT NULL REFERENCES titles(id) ON DELETE CASCADE
  );

  CREATE TABLE seasons (
    show_id TEXT NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    name TEXT,
    overview TEXT,
    poster_path TEXT,
    looked_up_at TEXT,
    PRIMARY KEY (show_id, number)
  );
  CREATE TABLE episodes (
    id TEXT PRIMARY KEY,
    show_id TEXT NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
    season INTEGER NOT NULL,
    number INTEGER NOT NULL,
    title TEXT,
    overview TEXT,
    air_date TEXT,
    runtime_minutes INTEGER,
    still_path TEXT,
    added_at TEXT NOT NULL,
    UNIQUE (show_id, season, number)
  );

  CREATE TABLE files (
    id TEXT PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    size INTEGER NOT NULL,
    modified_ms INTEGER NOT NULL,
    info TEXT,
    side_subtitles TEXT NOT NULL DEFAULT '[]',
    error TEXT,
    missing INTEGER NOT NULL DEFAULT 0,
    added_at TEXT NOT NULL
  );
  -- One file can hold two episodes, and one film can have several files.
  CREATE TABLE file_items (
    file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    PRIMARY KEY (file_id, item_id)
  );
  CREATE INDEX file_items_item ON file_items(item_id);

  CREATE TABLE progress (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    position REAL NOT NULL,
    duration REAL NOT NULL,
    watched INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, item_id)
  );

  CREATE TABLE swipe_rounds (
    id TEXT PRIMARY KEY,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    closed_at TEXT,
    filters TEXT NOT NULL
  );
  CREATE TABLE swipe_people (
    round_id TEXT NOT NULL REFERENCES swipe_rounds(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (round_id, user_id)
  );
  CREATE TABLE swipe_cards (
    round_id TEXT NOT NULL REFERENCES swipe_rounds(id) ON DELETE CASCADE,
    movie_id TEXT NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    PRIMARY KEY (round_id, movie_id)
  );
  CREATE TABLE swipe_votes (
    round_id TEXT NOT NULL,
    movie_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    liked INTEGER NOT NULL,
    voted_at TEXT NOT NULL,
    PRIMARY KEY (round_id, movie_id, user_id),
    FOREIGN KEY (round_id, movie_id) REFERENCES swipe_cards(round_id, movie_id) ON DELETE CASCADE
  );
  `,
  `
  CREATE TABLE favorites (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title_id TEXT NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
    added_at TEXT NOT NULL,
    PRIMARY KEY (user_id, title_id)
  );
  `,
  `
  -- What each person wants to be warned about, by its number on DoesTheDogDie.com.
  CREATE TABLE triggers (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    topic_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, topic_id)
  );
  `,
  `
  -- A group account. Nobody can sign in to one: people sign in as themselves and join it.
  CREATE TABLE groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  -- Without joined_at, the person has been invited and has not answered. Whoever joined first is in charge.
  CREATE TABLE group_members (
    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invited_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    joined_at TEXT,
    PRIMARY KEY (group_id, user_id)
  );
  CREATE INDEX group_members_user ON group_members(user_id);
  -- Rounds from before there were groups have none, and stay with the people who were in them.
  ALTER TABLE swipe_rounds ADD COLUMN group_id TEXT REFERENCES groups(id) ON DELETE CASCADE;

  -- The group a device is watching as, if any. Who is signed in on it stays the same.
  ALTER TABLE devices ADD COLUMN watching TEXT REFERENCES groups(id) ON DELETE SET NULL;

  -- A group has its own history, favorites and warnings, so user_id in these now holds a person's id or a
  -- group's. That rules out a foreign key, and triggers do the tidying up instead.
  CREATE TABLE progress_new (
    user_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    position REAL NOT NULL,
    duration REAL NOT NULL,
    watched INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, item_id)
  );
  INSERT INTO progress_new SELECT * FROM progress ORDER BY rowid;
  DROP TABLE progress;
  ALTER TABLE progress_new RENAME TO progress;

  CREATE TABLE favorites_new (
    user_id TEXT NOT NULL,
    title_id TEXT NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
    added_at TEXT NOT NULL,
    PRIMARY KEY (user_id, title_id)
  );
  INSERT INTO favorites_new SELECT * FROM favorites ORDER BY rowid;
  DROP TABLE favorites;
  ALTER TABLE favorites_new RENAME TO favorites;

  CREATE TABLE triggers_new (
    user_id TEXT NOT NULL,
    topic_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, topic_id)
  );
  INSERT INTO triggers_new SELECT * FROM triggers;
  DROP TABLE triggers;
  ALTER TABLE triggers_new RENAME TO triggers;

  CREATE TRIGGER user_deleted AFTER DELETE ON users BEGIN
    DELETE FROM progress WHERE user_id = OLD.id;
    DELETE FROM favorites WHERE user_id = OLD.id;
    DELETE FROM triggers WHERE user_id = OLD.id;
  END;
  CREATE TRIGGER group_deleted AFTER DELETE ON groups BEGIN
    DELETE FROM progress WHERE user_id = OLD.id;
    DELETE FROM favorites WHERE user_id = OLD.id;
    DELETE FROM triggers WHERE user_id = OLD.id;
  END;
  `,
  `
  -- Accounts people have asked for, which an admin has yet to approve. They are kept apart from users, so that
  -- until then there is no account to sign in to, invite or swipe with.
  CREATE TABLE signups (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    address TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  `,
];

type Params = Record<string, SQLInputValue> | SQLInputValue[];

/** A thin layer over Node's built-in SQLite, so the server needs no compiled add-ons. */
export class Database {
  private readonly raw: DatabaseSync;
  private readonly statements = new Map<string, StatementSync>();
  private depth = 0;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    this.raw = new DatabaseSync(file);
    this.raw.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');
    this.migrate();
  }

  all<T>(sql: string, params: Params = []): T[] {
    return this.execute(sql, params, (statement, args) => statement.all(...args)) as T[];
  }

  get<T>(sql: string, params: Params = []): T | undefined {
    return this.execute(sql, params, (statement, args) => statement.get(...args)) as T | undefined;
  }

  run(sql: string, params: Params = []): number {
    return Number(this.execute(sql, params, (statement, args) => statement.run(...args)).changes);
  }

  /** Everything inside happens, or none of it does. The work must not be asynchronous. */
  transaction<T>(work: () => T): T {
    if (this.depth > 0) return work();
    this.raw.exec('BEGIN IMMEDIATE');
    this.depth++;
    try {
      const result = work();
      this.raw.exec('COMMIT');
      return result;
    } catch (error) {
      this.raw.exec('ROLLBACK');
      throw error;
    } finally {
      this.depth--;
    }
  }

  /** Writes a complete copy of the database, safe to do while it is in use. */
  backup(file: string): void {
    this.raw.prepare('VACUUM INTO ?').run(file);
  }

  close(): void {
    this.raw.close();
  }

  private execute<R>(
    sql: string,
    params: Params,
    action: (statement: StatementSync, args: SQLInputValue[]) => R,
  ): R {
    let statement = this.statements.get(sql);
    if (!statement) {
      statement = this.raw.prepare(sql);
      this.statements.set(sql, statement);
    }
    // Named parameters travel as a single object, which the types describe separately.
    const args = Array.isArray(params) ? params : ([params] as unknown as SQLInputValue[]);
    return action(statement, args);
  }

  private migrate(): void {
    const { user_version: current } = this.raw.prepare('PRAGMA user_version').get() as {
      user_version: number;
    };
    if (current > migrations.length) {
      throw new Error('This database was made by a newer version of GhiniStreamy. Update the server.');
    }
    migrations.slice(current).forEach((sql, index) => {
      this.transaction(() => this.raw.exec(`${sql}; PRAGMA user_version = ${current + index + 1};`));
    });
  }
}
