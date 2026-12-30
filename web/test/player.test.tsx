import { afterEach, describe, expect, test, vi } from 'vitest';
import { leaveVideoFullscreen, toggleFullscreen } from '../src/features/player/screen';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('full screen', () => {
  test('uses the older name on an iPad that only has that', async () => {
    const webkitRequestFullscreen = vi.fn();
    const container = Object.assign(document.createElement('div'), { webkitRequestFullscreen });
    Object.defineProperty(container, 'requestFullscreen', { value: undefined });
    await toggleFullscreen(container, document.createElement('video'));
    expect(webkitRequestFullscreen).toHaveBeenCalled();
  });

  test("closes an iPhone's own player only when it is showing", () => {
    const video = Object.assign(document.createElement('video'), {
      webkitExitFullscreen: vi.fn(),
      webkitDisplayingFullscreen: false,
    });
    leaveVideoFullscreen(video);
    expect(video.webkitExitFullscreen).not.toHaveBeenCalled();
    video.webkitDisplayingFullscreen = true;
    leaveVideoFullscreen(video);
    expect(video.webkitExitFullscreen).toHaveBeenCalled();
  });
});
