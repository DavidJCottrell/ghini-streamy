import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import path from 'node:path';
import type { Updates as UpdatesInfo } from './api/schemas.js';
import type { Config } from './config.js';
import type { Database } from './db.js';
import { AppError, errorText, type Logger, now } from './util.js';
import { VERSION } from './version.js';

const REPORT_SECONDS = 10;
/** Someone choosing a film has not started it yet, but would still notice a restart. */
const QUIET_MS = 2 * 60_000;
const STATES = ['current', 'waiting', 'needs-setup', 'failed'] as const;

/** What update.sh says about its last look for a new version. */
interface Report {
  state: UpdatesInfo['state'];
  newVersion: string | null;
  checkedAt: string | null;
}

/**
 * The server's half of updating itself. The other half is update.sh, which runs outside the container because
 * replacing a program takes far more power over the computer than the program should have. They only leave notes
 * for each other: this one says whether it is a good moment, and update.sh says what it found.
 */
export class Updates {
  private lastUsed = 0;
  private answering = 0;
  private timer: NodeJS.Timeout | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly config: Config,
    private readonly db: Database,
    private readonly working: () => boolean,
    private readonly log: Logger,
  ) {}

  async start(): Promise<void> {
    if (this.read('server_version') !== VERSION) {
      this.save('server_version', VERSION);
      this.save('server_updated_at', now());
    }
    if (!this.config.updatesDir) return;
    await this.tellUpdater();
    this.timer = setInterval(() => void this.tellUpdater(), REPORT_SECONDS * 1000);
    this.timer.unref();
  }

  async close(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.writing;
  }

  /** Called whenever someone who is signed in asks for anything. */
  used(): void {
    this.lastUsed = Date.now();
  }

  /** Counts an answer until it has been sent, which for a film being saved to a phone takes a while. */
  track(response: ServerResponse): void {
    this.answering++;
    response.once('close', () => {
      this.answering--;
    });
  }

  get busy(): boolean {
    return this.working() || this.answering > 0 || Date.now() - this.lastUsed < QUIET_MS;
  }

  async status(): Promise<UpdatesInfo> {
    const report = await this.report();
    // The note can be older than the version that is running.
    const isNews = report.state !== 'current' && report.newVersion !== VERSION;
    return {
      version: VERSION,
      updatedAt: this.read('server_updated_at') ?? null,
      automatic: this.config.updatesDir ? this.automatic : null,
      state: isNews ? report.state : 'current',
      newVersion: isNews ? report.newVersion : null,
      checkedAt: report.checkedAt,
    };
  }

  async setAutomatic(automatic: boolean): Promise<UpdatesInfo> {
    if (!this.config.updatesDir) {
      throw new AppError(409, 'updates_not_set_up', 'Run setup.sh on the server once to turn this on.');
    }
    this.save('automatic_updates', automatic ? 'on' : 'off');
    await this.tellUpdater();
    return this.status();
  }

  private get automatic(): boolean {
    return this.read('automatic_updates') !== 'off';
  }

  private async report(): Promise<Report> {
    const nothing: Report = { state: 'current', newVersion: null, checkedAt: null };
    if (!this.config.updatesDir) return nothing;
    try {
      const text = await readFile(path.join(this.config.updatesDir, 'status.json'), 'utf8');
      const found = JSON.parse(text) as Partial<Report>;
      return {
        state: STATES.find((state) => state === found.state) ?? 'current',
        newVersion: found.newVersion || null,
        checkedAt: found.checkedAt || null,
      };
    } catch {
      // It has not looked yet.
      return nothing;
    }
  }

  /** One at a time, so an older note never replaces a newer one. */
  private tellUpdater(): Promise<void> {
    this.writing = this.writing.then(async () => {
      try {
        const folder = path.join(this.config.dataDir, 'updates');
        await mkdir(folder, { recursive: true });
        const file = path.join(folder, 'server.json');
        const note = { busy: this.busy, automatic: this.automatic, at: Math.floor(Date.now() / 1000) };
        await writeFile(`${file}.part`, JSON.stringify(note));
        await rename(`${file}.part`, file);
      } catch (error) {
        this.log.warn({ reason: errorText(error) }, 'Could not leave a note for the updater');
      }
    });
    return this.writing;
  }

  private read(key: string): string | undefined {
    return this.db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])?.value;
  }

  private save(key: string, value: string): void {
    this.db.run('INSERT INTO settings VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value', [
      key,
      value,
    ]);
  }
}
