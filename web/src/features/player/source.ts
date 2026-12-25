import type { Playback } from '../../api/types';

const HLS = 'application/vnd.apple.mpegurl';

/**
 * Connects a playback to the video element. Returns a function that disconnects it again.
 * `onFailure` is for problems the video element cannot report itself.
 */
export async function attachSource(
  video: HTMLVideoElement,
  playback: Playback,
  options: { nativeHls: boolean; signal: AbortSignal; onFailure: () => void },
): Promise<() => void> {
  if (playback.mimeType === HLS && !options.nativeHls) {
    const { default: Hls } = await import('hls.js');
    if (options.signal.aborted) return () => {};
    if (Hls.isSupported()) {
      const hls = new Hls({
        startPosition: playback.startSeconds,
        // Films are long: keep a sensible amount in memory on both sides of the current moment.
        maxBufferLength: 60,
        backBufferLength: 60,
        // Subtitles are drawn by the app, from their own files.
        enableWebVTT: false,
        enableIMSC1: false,
        enableCEA708Captions: false,
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        hls.subtitleTrack = -1;
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) options.onFailure();
      });
      hls.loadSource(playback.url);
      hls.attachMedia(video);
      return () => hls.destroy();
    }
  }

  const seekToStart = () => {
    if (playback.startSeconds > 0) video.currentTime = playback.startSeconds;
  };
  video.addEventListener('loadedmetadata', seekToStart, { once: true });
  video.src = playback.url;
  video.load();
  return () => {
    video.removeEventListener('loadedmetadata', seekToStart);
    video.removeAttribute('src');
    video.load();
  };
}
