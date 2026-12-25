import type { Capabilities } from '../../api/types';

export type QualityChoice = 'original' | '1080' | '720' | '480';

export const qualities: { value: QualityChoice; label: string; limits: Partial<Capabilities> }[] = [
  { value: 'original', label: 'Best available', limits: {} },
  { value: '1080', label: '1080p', limits: { maxHeight: 1080, maxBitrateKbps: 8000 } },
  { value: '720', label: '720p', limits: { maxHeight: 720, maxBitrateKbps: 4000 } },
  { value: '480', label: '480p, for slow connections', limits: { maxHeight: 480, maxBitrateKbps: 1500 } },
];

/** What a browser can be asked about itself. Separate from the browser so that tests can stand in for one. */
export interface BrowserSupport {
  canPlay: (type: string) => boolean;
  /** Whether the browser plays HLS well by itself, as Safari does. */
  nativeHls: boolean;
  hdrScreen: boolean;
}

const VIDEO: Record<string, string> = {
  h264: 'video/mp4; codecs="avc1.640029"',
  // Ten-bit, because most HEVC films are.
  hevc: 'video/mp4; codecs="hvc1.2.4.L153.B0"',
  av1: 'video/mp4; codecs="av01.0.12M.10"',
  vp9: 'video/mp4; codecs="vp09.00.50.08"',
};

const AUDIO: Record<string, string> = {
  aac: 'audio/mp4; codecs="mp4a.40.2"',
  mp3: 'audio/mpeg',
  ac3: 'audio/mp4; codecs="ac-3"',
  eac3: 'audio/mp4; codecs="ec-3"',
  flac: 'audio/mp4; codecs="flac"',
  opus: 'audio/mp4; codecs="opus"',
};

const DOLBY_VISION = 'video/mp4; codecs="dvh1.05.06"';

/** Plays in every browser that can run this app. Used after something else has failed. */
export const SAFEST: Capabilities = {
  containers: ['mp4'],
  videoCodecs: ['h264'],
  audioCodecs: ['aac'],
  hdr: [],
  maxAudioChannels: 2,
};

export function detectCapabilities(browser: BrowserSupport): Capabilities {
  const supported = (types: Record<string, string>) =>
    Object.keys(types).filter((name) => browser.canPlay(types[name]!));

  const videoCodecs = supported(VIDEO);
  const audioCodecs = supported(AUDIO);
  const hdr: Capabilities['hdr'] = [];
  if (browser.hdrScreen && videoCodecs.some((codec) => codec === 'hevc' || codec === 'av1')) {
    hdr.push('hdr10', 'hlg');
    if (browser.canPlay(DOLBY_VISION)) hdr.push('dolby-vision');
  }

  return {
    containers: browser.canPlay('video/webm; codecs="vp9,opus"') ? ['mp4', 'webm'] : ['mp4'],
    videoCodecs: videoCodecs.length > 0 ? videoCodecs : SAFEST.videoCodecs,
    audioCodecs: audioCodecs.length > 0 ? audioCodecs : SAFEST.audioCodecs,
    hdr,
    maxAudioChannels: browser.nativeHls ? 6 : 2,
  };
}

export function askBrowser(video: HTMLVideoElement): BrowserSupport {
  // Only Safari has this. Other browsers claim to play HLS too, but hls.js does it better there.
  const nativeHls = 'webkitShowPlaybackTargetPicker' in video;
  return {
    nativeHls,
    hdrScreen: window.matchMedia('(dynamic-range: high)').matches,
    canPlay: (type) => {
      if (video.canPlayType(type) === '') return false;
      // hls.js feeds video in through MediaSource, which can support less than a plain file does.
      if (nativeHls || typeof MediaSource === 'undefined') return true;
      return MediaSource.isTypeSupported(type);
    },
  };
}
