import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Config } from '../config.js';
import type { Database } from '../db.js';
import type { StoredFile } from '../library/library.js';
import type { MediaInfo } from '../media/probe.js';
import { errorText, type Logger, newId, notFound, run } from '../util.js';
import { TIMELINE_OFFSET } from './encoder.js';

/** Turns text subtitles into WebVTT, which every player understands, and keeps the results. */
export class Subtitles {
  private readonly extracting = new Map<string, Promise<void>>();

  constructor(
    private readonly config: Config,
    private readonly db: Database,
    private readonly log: Logger,
  ) {}

  /** The subtitles as WebVTT. With `forHls`, the text is lined up with the video's own clock. */
  async webVtt(file: StoredFile, trackId: string, forHls: boolean): Promise<string> {
    const target = this.fileFor(file, trackId);
    if (!existsSync(target)) {
      if (trackId.startsWith('x')) await this.convertSideFile(file, trackId, target);
      else await this.extract(file);
    }
    const text = await readFile(target, 'utf8').catch(() => {
      throw notFound('Those subtitles');
    });
    if (!forHls) return text;
    const clock = TIMELINE_OFFSET * 90_000;
    return text.replace(/^WEBVTT[^\n]*\n/, `WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:${clock},LOCAL:00:00:00.000\n`);
  }

  /** Collects every text track in one pass, because each pass reads the whole film. */
  extract(file: StoredFile): Promise<void> {
    const tracks = file.info.subtitles.filter(
      (track) => !track.image && !existsSync(this.fileFor(file, `s${track.index}`)),
    );
    if (tracks.length === 0) return Promise.resolve();
    const running = this.extracting.get(file.id);
    if (running) return running;

    const work = (async () => {
      const temporary = path.join(this.folder, newId('part'));
      await mkdir(temporary, { recursive: true });
      try {
        const outputs = tracks.flatMap(({ index }) => [
          ...['-map', `0:${index}`, '-c:s', 'webvtt', '-f', 'webvtt'],
          path.join(temporary, `${index}.vtt`),
        ]);
        await run(this.config.ffmpeg, ['-v', 'error', '-nostdin', '-i', file.path, ...outputs]);
        for (const { index } of tracks) {
          await rename(path.join(temporary, `${index}.vtt`), this.fileFor(file, `s${index}`));
        }
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
    })().finally(() => this.extracting.delete(file.id));
    this.extracting.set(file.id, work);
    return work;
  }

  /**
   * Collects the subtitles of the whole library while nobody is watching, so they appear at once
   * later. Stops as soon as `busy` says so, and carries on after the next scan.
   */
  async prepareAll(busy: () => boolean): Promise<void> {
    const rows = this.db.all<{ id: string; path: string; size: number; info: string }>(
      'SELECT id, path, size, info FROM files WHERE missing = 0 AND info IS NOT NULL',
    );
    for (const row of rows) {
      if (busy()) return;
      const file: StoredFile = { ...row, info: JSON.parse(row.info) as MediaInfo, sideSubtitles: [] };
      try {
        await this.extract(file);
      } catch (error) {
        this.log.warn({ file: row.path, reason: errorText(error) }, 'Could not read subtitles');
        // Empty files stop it being tried again after every scan.
        for (const track of file.info.subtitles.filter(({ image }) => !image)) {
          await writeFile(this.fileFor(file, `s${track.index}`), 'WEBVTT\n', { flag: 'wx' }).catch(() => {});
        }
      }
    }
  }

  private async convertSideFile(file: StoredFile, trackId: string, target: string): Promise<void> {
    const source = file.sideSubtitles[Number(trackId.slice(1))];
    if (!source) throw notFound('Those subtitles');
    const temporary = path.join(this.folder, newId('part'));
    await mkdir(temporary, { recursive: true });
    try {
      // Older subtitle files are often not Unicode, which would garble accented letters.
      const input = path.join(temporary, `in${path.extname(source.path).toLowerCase()}`);
      const output = path.join(temporary, 'out.vtt');
      await writeFile(input, decodeText(await readFile(source.path)));
      await run(this.config.ffmpeg, ['-v', 'error', '-nostdin', '-i', input, '-f', 'webvtt', output]);
      await rename(output, target);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }

  private get folder(): string {
    return path.join(this.config.dataDir, 'subtitles');
  }

  private fileFor(file: StoredFile, trackId: string): string {
    // The size changes when a film is replaced by a different copy.
    return path.join(this.folder, `${file.id}-${file.size}-${trackId}.vtt`);
  }
}

export function decodeText(data: Buffer): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}
