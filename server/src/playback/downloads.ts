import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat, statfs, utimes } from 'node:fs/promises';
import { setPriority } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { Capabilities, Download } from '../api/schemas.js';
import type { Config } from '../config.js';
import type { Library, StoredFile } from '../library/library.js';
import { AppError, errorText, type Logger, notFound } from '../util.js';
import { type Choice, chooseMethod, defaultAudio } from './decide.js';
import { type Job, planAudio, planPicture, type VideoEncoder, wholeFileArgs } from './encoder.js';

/**
 * What the Photos app on an iPhone accepts. The bitrate keeps a two-hour film under about 9 GB, so
 * anything larger is converted to a sensible size.
 */
const PHOTOS: Capabilities = {
  containers: ['mp4'],
  videoCodecs: ['h264', 'hevc'],
  audioCodecs: ['aac'],
  hdr: ['hdr10', 'hlg', 'dolby-vision'],
  maxAudioChannels: 2,
  maxBitrateKbps: 10_000,
};

const RANK = { direct: 0, remux: 1, transcode: 2 };
const KEPT_MS = 24 * 60 * 60 * 1000;
const KEYFRAME_SECONDS = 4;
/** The computer's own drive must never fill up, because the database is on it too. */
const SPARE_BYTES = 5e9;

interface Source {
  file: StoredFile;
  choice: Choice;
  /** The file to send, which is the original when it already suits a phone. */
  target: string;
}

interface Work {
  source: Source;
  state: 'waiting' | 'preparing' | 'failed';
  startedAt: number;
  share: number;
  message: string | null;
  stop: AbortController;
}

const NOTHING: Download = {
  state: 'none',
  percent: null,
  secondsLeft: null,
  url: null,
  bytes: null,
  message: null,
};

/** Prepares films and episodes to be kept on a phone. Copies are shared by everyone, and made one at a time. */
export class Downloads {
  /** Copies being made, or that could not be made, by where they will be. */
  private readonly work = new Map<string, Work>();
  private readonly addresses = new Map<string, { file: string; name: string }>();
  private running: Promise<void> | null = null;
  private closed = false;

  constructor(
    private readonly config: Config,
    private readonly library: Library,
    private readonly encoder: () => VideoEncoder,
    private readonly log: Logger,
  ) {}

  /** True while copies are being made. */
  get busy(): boolean {
    return [...this.work.values()].some(({ state }) => state !== 'failed');
  }

  async status(itemId: string): Promise<Download> {
    const { target } = this.source(itemId);
    const work = this.work.get(target);
    if (work) return describe(work);
    const found = await stat(target).catch(() => null);
    if (!found) return NOTHING;
    const token = this.address(target, `${this.library.itemTitle(itemId)}.mp4`);
    return { ...NOTHING, state: 'ready', url: `/download/${token}/video.mp4`, bytes: found.size };
  }

  async start(itemId: string): Promise<Download> {
    const source = this.source(itemId);
    const { target, choice } = source;
    if (this.work.get(target)?.state === 'failed') this.work.delete(target);
    const status = await this.status(itemId);
    if (status.state !== 'none') return status;
    if (choice.method === 'direct') {
      throw new AppError(404, 'file_missing', 'The file is not there. Is the drive plugged in?');
    }
    // Someone else may have asked while the drive was being checked.
    if (!this.work.has(target)) {
      this.work.set(target, {
        source,
        state: 'waiting',
        startedAt: 0,
        share: 0,
        message: null,
        stop: new AbortController(),
      });
    }
    this.running ??= this.workThroughQueue().finally(() => {
      this.running = null;
    });
    return this.status(itemId);
  }

  cancel(itemId: string): Promise<Download> {
    const { target } = this.source(itemId);
    this.work.get(target)?.stop.abort();
    this.work.delete(target);
    return this.status(itemId);
  }

  /** Finds a file by the secret in its address. */
  async byToken(token: string): Promise<{ file: string; name: string }> {
    const found = this.addresses.get(token);
    if (!found) {
      throw new AppError(
        404,
        'download_ended',
        'This download has expired. Please start it again in the app.',
      );
    }
    // Being fetched makes a copy last longer. The original files are never touched.
    if (path.dirname(found.file) === this.folder) {
      const time = new Date();
      await utimes(found.file, time, time).catch(() => {});
    }
    return found;
  }

  /** Removes old copies, and anything left half-finished by a crash. */
  async cleanUp(): Promise<void> {
    for (const name of await readdir(this.folder).catch(() => [])) {
      const file = path.join(this.folder, name);
      const found = await stat(file).catch(() => null);
      const old = found && found.mtimeMs < Date.now() - KEPT_MS;
      const abandoned = name.endsWith('.part') && !this.work.has(file.slice(0, -'.part'.length));
      if (!old && !abandoned) continue;
      await rm(file, { force: true });
      for (const [token, address] of this.addresses) if (address.file === file) this.addresses.delete(token);
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const { stop } of this.work.values()) stop.abort();
    await this.running;
  }

  private source(itemId: string): Source {
    // Files are ordered best picture first, and sorting keeps that order between equals.
    const [best] = this.library
      .files(itemId)
      .map((file) => ({ file, choice: chooseMethod(file.info, PHOTOS) }))
      .sort((a, b) => RANK[a.choice.method] - RANK[b.choice.method]);
    if (!best) throw notFound('A file for that title');
    const { file, choice } = best;
    // The size changes when a film is replaced by a different copy.
    const copy = path.join(this.folder, `${file.id}-${file.size}.mp4`);
    return { file, choice, target: choice.method === 'direct' ? file.path : copy };
  }

  private address(file: string, name: string): string {
    for (const [token, known] of this.addresses) {
      if (known.file === file && known.name === name) return token;
    }
    const token = randomBytes(24).toString('base64url');
    this.addresses.set(token, { file, name });
    return token;
  }

  private async workThroughQueue(): Promise<void> {
    while (!this.closed) {
      const next = [...this.work].find(([, { state }]) => state === 'waiting');
      if (!next) return;
      const [target, work] = next;
      work.state = 'preparing';
      work.startedAt = Date.now();
      try {
        await this.prepare(target, work);
        // It may have been cancelled and asked for again in the meantime.
        if (this.work.get(target) === work) this.work.delete(target);
      } catch (error) {
        if (work.stop.signal.aborted) continue;
        this.log.warn(
          { file: work.source.file.path, reason: errorText(error) },
          'Could not prepare a download',
        );
        work.state = 'failed';
        work.message =
          error instanceof AppError
            ? error.message
            : 'This one could not be prepared. Check that the film drive is plugged in, then try again.';
      }
    }
  }

  private async prepare(target: string, work: Work): Promise<void> {
    const { file, choice } = work.source;
    const { durationSeconds } = file.info;
    const job: Job = {
      file: file.path,
      info: file.info,
      picture: choice.method === 'transcode' ? planPicture(PHOTOS, this.encoder(), null) : null,
      audio: planAudio(defaultAudio(file.info), choice.convertAudio, PHOTOS),
      segmentSeconds: KEYFRAME_SECONDS,
    };
    await mkdir(this.folder, { recursive: true });
    const largest = job.picture ? ((job.picture.maxKbps + 200) * 1000 * durationSeconds) / 8 : file.size;
    const disk = await statfs(this.folder);
    if (disk.bavail * disk.bsize < largest + SPARE_BYTES) {
      throw new AppError(507, 'disk_full', 'The server does not have enough free space to prepare this one.');
    }

    // Renamed into place, so a half-finished copy is never offered.
    const partial = `${target}.part`;
    try {
      await this.runFfmpeg(wholeFileArgs(this.config, job, partial), work, durationSeconds);
      work.stop.signal.throwIfAborted();
      await rename(partial, target);
    } finally {
      await rm(partial, { force: true });
    }
  }

  private runFfmpeg(args: string[], work: Work, durationSeconds: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.config.ffmpeg, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        signal: work.stop.signal,
        killSignal: 'SIGKILL',
        windowsHide: true,
      });
      try {
        // Someone watching a film matters more than this does.
        if (child.pid) setPriority(child.pid, 10);
      } catch {
        // It only makes this less polite.
      }
      createInterface(child.stdout).on('line', (line) => {
        const time = /^out_time_us=(\d+)$/.exec(line)?.[1];
        if (time) work.share = Math.min(1, Number(time) / 1e6 / durationSeconds);
      });
      let problems = '';
      child.stderr.on('data', (chunk: Buffer) => {
        problems = (problems + chunk.toString()).slice(-2000);
      });
      let failure: Error | null = null;
      child.on('error', (error) => {
        failure = error;
        // Without a process there is nothing to wait for.
        if (!child.pid) reject(error);
      });
      child.on('close', (code) => {
        if (code === 0 && !failure) resolve();
        else reject(failure ?? new Error(problems.trim() || `FFmpeg stopped with code ${code}`));
      });
    });
  }

  private get folder(): string {
    return path.join(this.config.dataDir, 'downloads');
  }
}

function describe({ state, share, startedAt, message }: Work): Download {
  if (state === 'failed') return { ...NOTHING, state, message };
  if (state === 'waiting') return { ...NOTHING, state };
  const elapsed = (Date.now() - startedAt) / 1000;
  // The first moments say little about the rest.
  const secondsLeft = share > 0.01 && elapsed > 5 ? Math.round((elapsed / share) * (1 - share)) : null;
  // Moving the index to the front comes after the last frame, so it is not finished at 100%.
  return { ...NOTHING, state, percent: Math.min(99, Math.floor(share * 100)), secondsLeft };
}
