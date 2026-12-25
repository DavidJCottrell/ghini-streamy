import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiFailure } from '../src/api/client';
import { SAFEST } from '../src/features/player/capabilities';
import { PlayerSession } from '../src/features/player/playerSession';
import { playback } from './samples';

/** The few parts of a video element that the session uses. */
class FakeVideo extends EventTarget {
  currentTime = 0;
  paused = true;
  play = vi.fn(async () => {
    this.paused = false;
  });

  arriveAt(seconds: number) {
    this.currentTime = seconds;
    this.dispatchEvent(new Event('playing'));
  }
}

const everything = { ...SAFEST, videoCodecs: ['h264', 'hevc'] };

function setUp() {
  let count = 0;
  const video = new FakeVideo();
  const server = {
    start: vi.fn(async ({ startSeconds = 0 }: { startSeconds?: number }) => {
      count += 1;
      return playback(`p${count}`, { startSeconds });
    }),
    progress: vi.fn(async (_id: string, _position: number, _paused: boolean): Promise<unknown> => ({})),
    stop: vi.fn(async () => ({})),
    stopOnExit: vi.fn(),
  };
  const detach = vi.fn();
  const session = new PlayerSession(
    video as unknown as HTMLVideoElement,
    'film',
    server,
    async () => detach,
    () => {},
  );
  return { video, server, session, detach };
}

let current: ReturnType<typeof setUp>;
beforeEach(() => {
  vi.useFakeTimers();
  current = setUp();
});
afterEach(() => current.session.close());

const settle = () => vi.advanceTimersByTimeAsync(0);

describe('saving the place', () => {
  it('never reports zero while the video is still getting to the starting point', async () => {
    const { session, server, video } = current;
    await session.play({ capabilities: everything, startSeconds: 1800 });
    video.dispatchEvent(new Event('timeupdate'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(server.progress).toHaveBeenLastCalledWith('p1', 1800, false);

    video.arriveAt(1801);
    video.currentTime = 1811;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(server.progress).toHaveBeenLastCalledWith('p1', 1811, false);
  });

  it('keeps reporting while paused, and saves the final position on closing', async () => {
    const { session, server, video, detach } = current;
    await session.play({ capabilities: everything });
    video.arriveAt(50);
    video.paused = true;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(server.progress).toHaveBeenCalledTimes(2);
    expect(server.progress).toHaveBeenLastCalledWith('p1', 50, true);

    await session.close();
    expect(server.stop).toHaveBeenCalledWith('p1', 50);
    expect(detach).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(server.progress).toHaveBeenCalledTimes(2);
  });

  it('tells the server when the page closes', async () => {
    const { session, server, video } = current;
    await session.play({ capabilities: everything });
    video.arriveAt(70);
    window.dispatchEvent(new Event('pagehide'));
    expect(server.stopOnExit).toHaveBeenCalledWith('p1', 70);
  });
});

describe('changing track or quality', () => {
  it('carries on from the same moment and stops the old stream', async () => {
    const { session, server, video } = current;
    await session.play({ capabilities: everything });
    video.arriveAt(300);
    await session.play({ capabilities: everything, audioTrackId: 'french' });
    expect(server.start).toHaveBeenLastCalledWith(
      expect.objectContaining({ audioTrackId: 'french', startSeconds: 300 }),
    );
    expect(server.stop).toHaveBeenCalledWith('p1', 300);
  });

  it('stops a stream that arrives after the player has closed', async () => {
    const { session, server } = current;
    const starting = session.play({ capabilities: everything });
    await session.close();
    await starting;
    expect(server.stop).toHaveBeenCalledWith('p1', 0);
  });
});

describe('when a stream stops working', () => {
  it('starts again at the same place when the server has ended it, staying paused if it was', async () => {
    const { session, server, video } = current;
    await session.play({ capabilities: everything });
    video.arriveAt(900);
    video.paused = true;
    video.play.mockClear();
    server.progress.mockRejectedValueOnce(new ApiFailure(404, 'not_found', 'Ended'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(server.start).toHaveBeenLastCalledWith(expect.objectContaining({ startSeconds: 900 }));
    expect(video.play).not.toHaveBeenCalled();
  });

  it('carries on when saving fails for any other reason', async () => {
    const { session, server } = current;
    await session.play({ capabilities: everything });
    server.progress.mockRejectedValueOnce(new ApiFailure(0, 'unreachable', 'No connection'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(server.start).toHaveBeenCalledOnce();
  });

  it('tries again, then asks for the safest formats, then explains, then can be retried', async () => {
    const { session, server, video } = current;
    await session.play({ capabilities: { ...everything, maxHeight: 720 } });

    video.dispatchEvent(new Event('error'));
    await settle();
    expect(server.start).toHaveBeenLastCalledWith(
      expect.objectContaining({ capabilities: { ...everything, maxHeight: 720 } }),
    );
    video.dispatchEvent(new Event('error'));
    await settle();
    expect(server.start).toHaveBeenLastCalledWith(
      expect.objectContaining({
        capabilities: expect.objectContaining({ videoCodecs: ['h264'], maxHeight: 720 }),
      }),
    );
    video.dispatchEvent(new Event('error'));
    await settle();
    expect(server.start).toHaveBeenCalledTimes(3);
    expect(session.state.error).toBeInstanceOf(Error);

    session.retry();
    await settle();
    expect(session.state.error).toBeNull();
    expect(server.start).toHaveBeenCalledTimes(4);
  });
});
