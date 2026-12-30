import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { Accounts } from './accounts.js';
import type { Config } from './config.js';
import { Database } from './db.js';
import { Events } from './events.js';
import { Groups } from './groups.js';
import { Catalogue } from './library/catalogue.js';
import { MediaFolders } from './library/folders.js';
import { Inbox } from './library/inbox.js';
import { Library } from './library/library.js';
import { Scanner } from './library/scanner.js';
import { ArtworkCache } from './metadata/artwork.js';
import { Tmdb } from './metadata/tmdb.js';
import { ContentWarnings } from './metadata/warnings.js';
import { Downloads } from './playback/downloads.js';
import { chooseEncoder } from './playback/encoder.js';
import { Playbacks } from './playback/playbacks.js';
import { Subtitles } from './playback/subtitles.js';
import { Swiping } from './swipe.js';
import { TvApp } from './tv-app.js';
import { Updates } from './updates.js';
import { errorText, type Logger } from './util.js';

const BACKUPS_KEPT = 7;
const TV_APP_CHECK_MINUTES = 30;

/** All the parts of the server, connected together. */
export class Services {
  readonly db: Database;
  readonly events = new Events();
  readonly accounts: Accounts;
  readonly tmdb: Tmdb;
  readonly warnings: ContentWarnings;
  readonly artwork: ArtworkCache;
  readonly library: Library;
  readonly catalogue: Catalogue;
  readonly folders: MediaFolders;
  readonly scanner: Scanner;
  readonly inbox: Inbox;
  readonly subtitles: Subtitles;
  readonly playbacks: Playbacks;
  readonly downloads: Downloads;
  readonly groups: Groups;
  readonly swiping: Swiping;
  readonly tvApp: TvApp;
  readonly updates: Updates;
  private readonly timers: NodeJS.Timeout[] = [];

  constructor(
    readonly config: Config,
    readonly log: Logger,
  ) {
    this.db = new Database(path.join(config.dataDir, 'ghini-streamy.db'));
    this.accounts = new Accounts(this.db);
    this.tmdb = new Tmdb(config, this.db);
    this.warnings = new ContentWarnings(config, this.db, log);
    this.artwork = new ArtworkCache(config);
    this.library = new Library(this.db);
    this.catalogue = new Catalogue(this.db, this.tmdb, log);
    this.folders = new MediaFolders(config, this.db);
    this.scanner = new Scanner(config, this.folders, this.db, this.catalogue, this.events, log);
    this.inbox = new Inbox(config, this.tmdb, this.scanner, this.events, log);
    this.subtitles = new Subtitles(config, this.db, log);
    this.playbacks = new Playbacks(config, this.library, this.subtitles, log);
    this.downloads = new Downloads(config, this.library, () => this.playbacks.encoder, log);
    this.groups = new Groups(this.db, this.accounts, this.events);
    this.swiping = new Swiping(this.db, this.accounts, this.groups, this.library, this.events);
    this.tvApp = new TvApp(config, log);
    const working = () => this.playbacks.busy || this.downloads.busy || this.inbox.busy;
    this.updates = new Updates(config, this.db, working, log);
  }

  /** Begins the work that goes on in the background. */
  async start(): Promise<void> {
    await this.updates.start();
    await this.playbacks.cleanUp();
    this.playbacks.encoder = await chooseEncoder(this.config, this.log);
    this.log.info({ encoder: this.playbacks.encoder }, 'Chose how to convert video');

    await this.downloads.cleanUp();
    this.every(60, () => this.downloads.cleanUp());
    void this.warnings.cleanUp();
    this.every(24 * 60, () => this.warnings.cleanUp());
    this.backUp();
    this.every(24 * 60, () => this.backUp());
    void this.tvApp.check();
    this.every(TV_APP_CHECK_MINUTES, () => this.tvApp.check());
    void this.scan();
    if (this.config.scanIntervalMinutes > 0) this.every(this.config.scanIntervalMinutes, () => this.scan());
  }

  async scan(): Promise<void> {
    await this.scanner.scan();
    await this.subtitles.prepareAll(() => this.playbacks.busy);
  }

  async close(): Promise<void> {
    for (const timer of this.timers) clearInterval(timer);
    this.inbox.close();
    await this.downloads.close();
    await this.playbacks.close();
    await this.updates.close();
    this.db.close();
  }

  /** Accounts, progress and corrections cannot be rebuilt by scanning, so keep a week of copies. */
  private backUp(): void {
    try {
      const folder = path.join(this.config.dataDir, 'backups');
      mkdirSync(folder, { recursive: true });
      const target = path.join(folder, `${new Date().toISOString().slice(0, 10)}.db`);
      rmSync(target, { force: true });
      this.db.backup(target);
      const copies = readdirSync(folder)
        .filter((name) => /^\d{4}-\d{2}-\d{2}\.db$/.test(name))
        .sort();
      for (const old of copies.slice(0, -BACKUPS_KEPT)) rmSync(path.join(folder, old));
    } catch (error) {
      this.log.error({ reason: errorText(error) }, 'Could not back up the database');
    }
  }

  private every(minutes: number, work: () => unknown): void {
    const timer = setInterval(() => void work(), minutes * 60_000);
    timer.unref();
    this.timers.push(timer);
  }
}
