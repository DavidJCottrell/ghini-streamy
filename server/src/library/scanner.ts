import type { Guess, ServerStatus } from '../api/schemas.js';
import type { Config } from '../config.js';
import type { Database } from '../db.js';
import type { Events } from '../events.js';
import { guessFromPath } from '../media/names.js';
import { probe } from '../media/probe.js';
import { eachLimit, errorText, type Logger, newId, now } from '../util.js';
import type { Catalogue } from './catalogue.js';
import { type FoundFile, walk } from './walk.js';

interface FileRow {
  id: string;
  path: string;
  size: number;
  modified_ms: number;
  side_subtitles: string;
  error: string | null;
  missing: number;
}

/** Keeps the database in step with the media folders. It only ever reads them. */
export class Scanner {
  readonly status: ServerStatus['scan'] = {
    running: false,
    filesDone: 0,
    filesTotal: 0,
    lastFinishedAt: null,
    problems: [],
  };
  private current: Promise<void> | null = null;
  private again = false;

  constructor(
    private readonly config: Config,
    private readonly db: Database,
    private readonly catalogue: Catalogue,
    private readonly events: Events,
    private readonly log: Logger,
  ) {}

  /** Starts a scan, or asks the running one to go round once more. Resolves when finished. */
  scan(): Promise<void> {
    if (this.current) {
      this.again = true;
      return this.current;
    }
    this.status.running = true;
    this.current = (async () => {
      try {
        do {
          this.again = false;
          await this.scanOnce();
        } while (this.again);
      } catch (error) {
        this.log.error({ reason: errorText(error) }, 'The scan stopped early');
      } finally {
        this.status.running = false;
        this.status.lastFinishedAt = now();
        this.current = null;
        this.events.announce('library.changed');
        this.events.announce('review.changed');
      }
    })();
    return this.current;
  }

  private async scanOnce(): Promise<void> {
    const problems: { path: string; message: string }[] = [];
    const known = new Map(this.db.all<FileRow>('SELECT * FROM files').map((row) => [row.path, row]));
    const seen = new Set<string>();
    const changed: FoundFile[] = [];

    for (const root of this.config.mediaDirs) {
      const inRoot = [...known.values()].filter((row) => isInside(row.path, root));
      const result = await walk(root, this.config.inboxDir ? [this.config.inboxDir] : []);
      problems.push(...result.problems);
      // An unplugged drive often leaves an empty folder behind. Never treat that as "all deleted".
      const looksUnplugged = result.files.length === 0 && inRoot.length > 0;
      if (looksUnplugged) {
        problems.push({ path: root, message: 'No films were found here. Is the drive plugged in?' });
      }
      if (looksUnplugged || !result.complete) for (const row of inRoot) seen.add(row.path);

      for (const file of result.files) {
        seen.add(file.path);
        const row = known.get(file.path);
        if (!row || row.size !== file.size || row.modified_ms !== file.modifiedMs) {
          changed.push(file);
          continue;
        }
        if (row.error) problems.push({ path: file.path, message: row.error });
        const subtitles = JSON.stringify(file.sideSubtitles);
        if (row.missing || row.side_subtitles !== subtitles) {
          this.db.run('UPDATE files SET missing = 0, side_subtitles = ? WHERE id = ?', [subtitles, row.id]);
          this.events.announce('library.changed');
        }
      }
    }

    // Details and progress are kept, in case the file comes back.
    for (const row of known.values()) {
      if (row.missing || seen.has(row.path)) continue;
      this.db.run('UPDATE files SET missing = 1 WHERE id = ?', [row.id]);
      this.events.announce('library.changed');
    }

    this.status.filesDone = 0;
    this.status.filesTotal = changed.length;
    this.status.problems = problems;
    await eachLimit(changed, 3, async (file) => {
      try {
        const problem = await this.addFile(file);
        if (problem) problems.push({ path: file.path, message: problem });
      } catch (error) {
        problems.push({ path: file.path, message: errorText(error) });
      }
      this.status.filesDone++;
      this.events.announce('library.changed');
    });
    if (changed.length > 0) this.log.info({ files: changed.length }, 'Scanned new and changed files');

    await this.catalogue.lookUpMissing(() => this.events.announce('library.changed'));
  }

  /**
   * Reads one file and stores it. Returns a message when the file cannot be played. `identity` is
   * given when somebody has already worked out what the file is.
   */
  async addFile(file: FoundFile, identity?: { guess: Guess; tmdbId: number | null }): Promise<string | null> {
    let info: string | null = null;
    let problem: string | null = null;
    try {
      info = JSON.stringify(await probe(this.config, file.path));
    } catch (error) {
      problem = errorText(error);
    }
    // Looked up only now, because the Inbox and a scan can both notice the same new file.
    const existing = this.db.get<{ id: string }>('SELECT id FROM files WHERE path = ?', [file.path]);
    const id = existing?.id ?? newId('fil');
    this.db.run(
      `INSERT INTO files (id, path, size, modified_ms, info, side_subtitles, error, missing, added_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
       ON CONFLICT (id) DO UPDATE SET size = excluded.size, modified_ms = excluded.modified_ms,
         info = excluded.info, side_subtitles = excluded.side_subtitles, error = excluded.error, missing = 0`,
      [id, file.path, file.size, file.modifiedMs, info, JSON.stringify(file.sideSubtitles), problem, now()],
    );
    const addedAt = new Date(Math.min(file.modifiedMs, Date.now())).toISOString();
    const linked = this.db.get('SELECT 1 FROM file_items WHERE file_id = ?', [id]);
    if (identity) this.catalogue.link(id, identity.guess, identity.tmdbId, now());
    else if (info && !linked) this.catalogue.link(id, guessFromPath(file.relative), null, addedAt);
    return problem;
  }
}

export function isInside(file: string, folder: string): boolean {
  const separator = folder.includes('\\') ? '\\' : '/';
  return file.startsWith(folder.endsWith(separator) ? folder : folder + separator);
}
