import { ApiFailure } from '../../api/client';
import type { Capabilities, Playback, StartPlaybackRequest } from '../../api/types';
import { SAFEST } from './capabilities';

const PROGRESS_EVERY_MS = 10_000;
/** After playing this long without trouble, earlier failures are forgotten. */
const SETTLED_AFTER_MS = 60_000;

export interface PlayerServer {
  start: (request: StartPlaybackRequest) => Promise<Playback>;
  progress: (id: string, position: number, paused: boolean) => Promise<unknown>;
  stop: (id: string, position: number) => Promise<unknown>;
  /** Sends a stop that survives the page closing. */
  stopOnExit: (id: string, position: number) => void;
}

export type AttachSource = (
  video: HTMLVideoElement,
  playback: Playback,
  options: { signal: AbortSignal; onFailure: () => void },
) => Promise<() => void>;

/** What to play and how. Choices that are left out are the server's to make. */
export interface PlayRequest {
  fileId?: string;
  audioTrackId?: string;
  subtitleTrackId?: string;
  startSeconds?: number;
  capabilities: Capabilities;
}

export interface SessionState {
  /** Null until the server has answered for the first time. */
  playback: Playback | null;
  loading: boolean;
  error: unknown;
}

/**
 * Looks after one film or episode from start to finish: asks the server for it, saves progress, and
 * starts again at the same moment when a stream stops working. It knows nothing about how the player looks.
 */
export class PlayerSession {
  state: SessionState = { playback: null, loading: true, error: null };

  private request: PlayRequest | null = null;
  private attempt = new AbortController();
  private detach: (() => void) | null = null;
  private readonly listening = new AbortController();
  private readonly timer: number;
  private failures = 0;
  private lastFailureAt = 0;
  /**
   * Where playback should be while the video is still getting there. Until it arrives its clock reads zero,
   * and saving that would lose the person's place.
   */
  private heading: number | null = null;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly itemId: string,
    private readonly server: PlayerServer,
    private readonly attach: AttachSource,
    private readonly onChange: (state: SessionState) => void,
  ) {
    const { signal } = this.listening;
    video.addEventListener('playing', () => this.arrive(), { signal });
    video.addEventListener('timeupdate', () => this.arrive(), { signal });
    video.addEventListener('pause', () => this.report(), { signal });
    video.addEventListener(
      'seeked',
      () => {
        this.arrive();
        this.report();
      },
      { signal },
    );
    video.addEventListener('error', () => this.fail(), { signal });
    window.addEventListener('pagehide', () => this.leavePage(), { signal });
    window.addEventListener(
      'pageshow',
      (event) => {
        if (event.persisted) this.restart();
      },
      { signal },
    );
    // Paused players report too, which is what keeps the stream open on the server.
    this.timer = window.setInterval(() => this.report(), PROGRESS_EVERY_MS);
  }

  get position(): number {
    return this.heading ?? this.video.currentTime;
  }

  /** Starts, or swaps to a different track or quality. Without `startSeconds` a swap carries on from here. */
  async play(request: PlayRequest, { paused = false } = {}): Promise<void> {
    this.attempt.abort();
    const attempt = new AbortController();
    this.attempt = attempt;

    const previous = this.state.playback;
    const startSeconds = request.startSeconds ?? (previous ? this.position : undefined);
    const previousPosition = previous ? this.position : 0;
    this.request = { ...request, startSeconds: undefined };
    this.update({ loading: true, error: null });

    let playback: Playback;
    try {
      playback = await this.server.start({ ...request, itemId: this.itemId, startSeconds });
    } catch (error) {
      if (!attempt.signal.aborted) this.update({ loading: false, error });
      return;
    }
    if (attempt.signal.aborted) {
      // Something newer was asked for in the meantime, or the player was closed.
      void this.server.stop(playback.id, playback.startSeconds).catch(() => {});
      return;
    }

    this.heading = playback.startSeconds;
    this.release();
    if (previous) void this.server.stop(previous.id, previousPosition).catch(() => {});
    this.update({ playback, loading: false });

    const detach = await this.attach(this.video, playback, {
      signal: attempt.signal,
      onFailure: () => {
        if (!attempt.signal.aborted) this.fail();
      },
    });
    if (attempt.signal.aborted) {
      detach();
      return;
    }
    this.detach = detach;
    // Phones can refuse to start by themselves. The play button is on screen, so that is not an error.
    if (!paused) await this.video.play().catch(() => {});
  }

  /** Tries again after an error the person has seen. */
  retry(): void {
    this.failures = 0;
    this.restart();
  }

  /** Saves the final position. Resolves once the server has it, so that lists can be refreshed. */
  async close(): Promise<void> {
    this.listening.abort();
    this.attempt.abort();
    window.clearInterval(this.timer);
    const { playback } = this.state;
    const position = this.position;
    this.release();
    if (playback) await this.server.stop(playback.id, position).catch(() => {});
  }

  private update(change: Partial<SessionState>): void {
    this.state = { ...this.state, ...change };
    this.onChange(this.state);
  }

  private release(): void {
    this.detach?.();
    this.detach = null;
  }

  private arrive(): void {
    if (this.heading === null) return;
    // An early event at zero is the video loading, not the person going back to the beginning.
    if (this.heading > 1 && this.video.currentTime < 1) return;
    this.heading = null;
  }

  private restart(): void {
    if (!this.request) return;
    const paused = this.video.paused && this.heading === null;
    void this.play({ ...this.request, startSeconds: this.position }, { paused });
  }

  private report(): void {
    const { playback, loading } = this.state;
    if (!playback || loading) return;
    this.server.progress(playback.id, this.position, this.video.paused).catch((error) => {
      // The server ends a playback it has not heard from for a while, such as after a phone slept.
      const ended = error instanceof ApiFailure && error.status === 404;
      if (ended && this.state.playback?.id === playback.id && !this.state.loading) this.restart();
    });
  }

  private fail(): void {
    if (this.state.loading || this.state.error || !this.request) return;
    const now = Date.now();
    if (now - this.lastFailureAt > SETTLED_AFTER_MS) this.failures = 0;
    this.lastFailureAt = now;
    this.failures += 1;

    // First assume the stream ended, then that this browser cannot really play what it said it could.
    if (this.failures === 1) {
      this.restart();
    } else if (this.failures === 2) {
      const { maxHeight, maxBitrateKbps } = this.request.capabilities;
      this.request.capabilities = { ...SAFEST, maxHeight, maxBitrateKbps };
      this.restart();
    } else {
      this.update({ error: new Error('This will not play on this device at the moment.') });
    }
  }

  private leavePage(): void {
    const { playback } = this.state;
    if (playback) this.server.stopOnExit(playback.id, this.position);
  }
}
