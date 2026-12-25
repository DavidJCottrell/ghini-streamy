import { type ChildProcess, spawn } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Config } from '../config.js';
import { AppError, type Logger } from '../util.js';
import { ffmpegArgs, type Job, TIMELINE_OFFSET } from './encoder.js';
import { Fmp4Splitter, type Fragment } from './fmp4.js';

export const SEGMENT_SECONDS = 4;
/** How much finished video to keep ready, and how much to keep in case someone skips back. */
const AHEAD_SECONDS = 60;
const BEHIND_SECONDS = 120;
/** A request this close ahead is worth waiting for, rather than starting again from there. */
const WAIT_SECONDS = 24;
const REQUEST_TIMEOUT_MS = 60_000;

interface Run {
  child: ChildProcess;
  /** The piece being collected. */
  index: number;
  fragments: Buffer[];
  producedAnything: boolean;
}

interface Waiter {
  resolve: (file: string) => void;
  reject: (error: Error) => void;
}

/** Decides where the pieces start. With keyframes given, pieces can only start on those. */
export function planSegments(durationSeconds: number, keyframes: number[] | null): number[] {
  if (!keyframes) {
    const count = Math.max(1, Math.ceil(durationSeconds / SEGMENT_SECONDS - 0.05));
    return Array.from({ length: count }, (_, index) => index * SEGMENT_SECONDS);
  }
  const starts = [0];
  // The first keyframe is the start of the film, even when it is a few milliseconds in.
  for (const time of keyframes.slice(1)) {
    if (time - starts.at(-1)! >= SEGMENT_SECONDS && time < durationSeconds) starts.push(time);
  }
  return starts;
}

/**
 * Produces the pieces of an HLS stream as a player asks for them. One FFmpeg process works a little
 * ahead of the player. Skipping somewhere else restarts it there.
 */
export class SegmentStream {
  private readonly ready = new Set<number>();
  /** Finished, but still being written to disk. */
  private readonly writing = new Set<number>();
  private readonly waiters = new Map<number, Waiter[]>();
  private readonly init: {
    promise: Promise<Buffer>;
    resolve: (data: Buffer) => void;
    reject: (e: Error) => void;
  };
  private run: Run | null = null;
  private lastRequested = 0;
  private closed = false;

  constructor(
    private readonly config: Config,
    private readonly log: Logger,
    private readonly folder: string,
    private readonly job: Job,
    readonly starts: number[],
    readonly durationSeconds: number,
    private readonly keyframes: number[] | null,
  ) {
    this.init = Promise.withResolvers<Buffer>();
    // Failure is reported to whoever asks. Nobody asking is not an error.
    this.init.promise.catch(() => {});
  }

  /** Starts working before the player asks, so playback begins sooner. */
  async begin(startSeconds: number): Promise<void> {
    await mkdir(this.folder, { recursive: true });
    this.lastRequested = this.indexAt(startSeconds);
    this.startRun(this.lastRequested);
  }

  header(): Promise<Buffer> {
    return withTimeout(this.init.promise);
  }

  /** Returns the file holding a piece, waiting for it to be made if necessary. */
  async segment(index: number): Promise<string> {
    if (this.closed || index < 0 || index >= this.starts.length) {
      throw new AppError(404, 'not_found', 'There is no such part of this video.');
    }
    this.lastRequested = index;
    if (this.ready.has(index)) {
      this.run?.child.stdout?.resume();
      return this.fileFor(index);
    }
    const waiting = new Promise<string>((resolve, reject) => {
      this.waiters.set(index, [...(this.waiters.get(index) ?? []), { resolve, reject }]);
    });
    const run = this.run;
    const comingSoon =
      run && index >= run.index && this.starts[index]! - this.starts[run.index]! <= WAIT_SECONDS;
    if (comingSoon) run.child.stdout?.resume();
    else if (!this.writing.has(index)) this.startRun(index);
    return withTimeout(waiting);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.stopRun();
    const ended = new AppError(404, 'playback_ended', 'This playback has ended.');
    this.init.reject(ended);
    this.failWaiters(ended);
    await rm(this.folder, { recursive: true, force: true, maxRetries: 3 });
  }

  private indexAt(seconds: number): number {
    // A few milliseconds of rounding must not put a keyframe in the piece before.
    const after = this.starts.findIndex((start) => start > seconds + 0.02);
    return after === -1 ? this.starts.length - 1 : Math.max(0, after - 1);
  }

  private startRun(index: number): void {
    this.stopRun();
    const start = this.starts[index]!;
    const nextKeyframe = this.keyframes?.find((time) => time > start + 0.02) ?? null;
    const child = spawn(this.config.ffmpeg, ffmpegArgs(this.config, this.job, start, nextKeyframe), {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const run: Run = { child, index, fragments: [], producedAnything: false };
    this.run = run;

    let problems = '';
    const splitter = new Fmp4Splitter(
      (init) => this.init.resolve(init),
      (fragment) => this.addFragment(run, fragment),
    );
    child.stdout.on('data', (chunk: Buffer) => {
      if (this.run !== run) return;
      try {
        splitter.push(chunk);
      } catch (error) {
        problems += String(error);
        child.kill('SIGKILL');
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      problems = (problems + chunk.toString()).slice(-2000);
    });
    child.on('error', (error) => {
      problems += error.message;
    });
    child.on('close', (code) => {
      if (this.run === run) this.finishRun(run, code, problems);
    });
  }

  private stopRun(): void {
    const { run } = this;
    this.run = null;
    if (run) {
      run.child.kill('SIGKILL');
      run.child.stdout?.destroy();
    }
  }

  private addFragment(run: Run, { startSeconds, data }: Fragment): void {
    const index = this.indexAt(startSeconds - TIMELINE_OFFSET);
    if (index < run.index) return;
    if (index > run.index) {
      this.finishSegment(run);
      run.index = index;
    }
    run.fragments.push(data);
    if (this.starts[index]! - this.starts[this.lastRequested]! > AHEAD_SECONDS) {
      // FFmpeg waits by itself once nobody reads what it writes.
      run.child.stdout?.pause();
    }
  }

  private finishSegment(run: Run): void {
    if (run.fragments.length === 0) return;
    const { index } = run;
    const data = Buffer.concat(run.fragments);
    run.fragments = [];
    run.producedAnything = true;
    this.writing.add(index);
    writeFile(this.fileFor(index), data).then(
      () => {
        this.writing.delete(index);
        if (this.closed) return;
        this.ready.add(index);
        for (const waiter of this.takeWaiters(index)) waiter.resolve(this.fileFor(index));
        this.removeDistant();
      },
      (error: Error) => {
        this.writing.delete(index);
        this.log.error({ reason: error.message }, 'Could not store video. Is the disk full?');
        for (const waiter of this.takeWaiters(index)) waiter.reject(error);
      },
    );
  }

  private finishRun(run: Run, code: number | null, problems: string): void {
    this.run = null;
    if (code === 0) {
      this.finishSegment(run);
      const missing = new AppError(404, 'not_found', 'The video ends before this point.');
      for (const index of [...this.waiters.keys()]) {
        if (index > run.index) for (const waiter of this.takeWaiters(index)) waiter.reject(missing);
      }
      return;
    }
    if (this.job.picture?.encoder === 'vaapi' && !run.producedAnything) {
      this.log.warn({ problems }, 'The graphics chip could not convert this film. Using the processor.');
      this.job.picture.encoder = 'software';
      this.startRun(run.index);
      return;
    }
    this.log.error({ file: this.job.file, problems }, 'FFmpeg stopped unexpectedly');
    const error = new AppError(500, 'conversion_failed', 'The server could not prepare this video.');
    this.init.reject(error);
    this.failWaiters(error);
  }

  private takeWaiters(index: number): Waiter[] {
    const waiters = this.waiters.get(index) ?? [];
    this.waiters.delete(index);
    return waiters;
  }

  private failWaiters(error: Error): void {
    for (const index of [...this.waiters.keys()]) {
      for (const waiter of this.takeWaiters(index)) waiter.reject(error);
    }
  }

  /** A repackaged 4K film can be 60 GB, so only the part around the player is kept. */
  private removeDistant(): void {
    const here = this.starts[this.lastRequested]!;
    for (const index of this.ready) {
      const distance = this.starts[index]! - here;
      if (distance >= -BEHIND_SECONDS && distance <= AHEAD_SECONDS * 2) continue;
      this.ready.delete(index);
      rm(this.fileFor(index), { force: true }).catch(() => {});
    }
  }

  private fileFor(index: number): string {
    return path.join(this.folder, `${index}.m4s`);
  }
}

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new AppError(503, 'too_slow', 'The server is taking too long to prepare this video.')),
      REQUEST_TIMEOUT_MS,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
