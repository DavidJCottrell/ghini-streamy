import type { Capabilities } from '../api/schemas.js';
import type { AudioInfo, MediaInfo } from '../media/probe.js';

export interface Choice {
  method: 'direct' | 'remux' | 'transcode';
  /** Set when the audio must be converted, whatever happens to the picture. */
  convertAudio: boolean;
  /** Plain-English reasons for not sending the original file. */
  reasons: string[];
}

export interface Selection {
  audio?: AudioInfo | null;
  /** The chosen subtitles are pictures that the player cannot draw. */
  burnSubtitles?: boolean;
}

/** Video and audio that can be put in the fragmented MP4 pieces used for HLS. */
const HLS_VIDEO = new Set(['h264', 'hevc', 'av1', 'vp9']);
const HLS_AUDIO = new Set(['aac', 'ac3', 'eac3', 'flac', 'opus']);

const NAMES: Record<string, string> = {
  h264: 'H.264',
  hevc: 'HEVC',
  av1: 'AV1',
  vp9: 'VP9',
  mpeg2video: 'MPEG-2',
  mpeg4: 'MPEG-4',
  vc1: 'VC-1',
  dts: 'DTS',
  truehd: 'Dolby TrueHD',
  ac3: 'Dolby Digital',
  eac3: 'Dolby Digital Plus',
};
const nameOf = (codec: string): string => NAMES[codec] ?? codec.toUpperCase();

export const defaultAudio = (info: MediaInfo): AudioInfo | null =>
  info.audio.find((audio) => audio.default) ?? info.audio[0] ?? null;

/**
 * Picks the gentlest way to play a file on a device: the original file, then the same picture in a
 * different wrapper, and converting the picture only when nothing else works.
 */
export function chooseMethod(info: MediaInfo, can: Capabilities, selection: Selection = {}): Choice {
  const audio = selection.audio === undefined ? defaultAudio(info) : selection.audio;
  const reasons = pictureReasons(info, can);
  if (selection.burnSubtitles)
    reasons.push('These subtitles are pictures and have to be drawn onto the video');

  const maxChannels = can.maxAudioChannels ?? 2;
  const audioSupported = !audio || can.audioCodecs.includes(audio.codec);
  // Players mix surround sound down to stereo themselves when they know the format.
  const convertAudio = !audioSupported || Boolean(audio && !HLS_AUDIO.has(audio.codec));

  if (reasons.length > 0) {
    if (audio && !audioSupported) reasons.push(`This device cannot play ${nameOf(audio.codec)} audio`);
    const tooMany = Boolean(audio && audio.channels > maxChannels);
    return { method: 'transcode', convertAudio: convertAudio || tooMany, reasons };
  }

  if (!can.containers.includes(info.container)) {
    reasons.push(`This device cannot open ${info.container.toUpperCase()} files`);
  }
  if (audio && !audioSupported) reasons.push(`This device cannot play ${nameOf(audio.codec)} audio`);
  if (info.container === 'mp4' && info.video.tag === 'hev1' && !can.containers.includes('mkv')) {
    reasons.push('The HEVC video is labelled in a way that browsers do not accept');
  }
  if (audio && audio !== defaultAudio(info) && !can.switchesTracks) {
    reasons.push('This player cannot switch to another audio track by itself');
  }
  if (reasons.length === 0) return { method: 'direct', convertAudio: false, reasons };

  if (!HLS_VIDEO.has(info.video.codec)) {
    reasons.push(`${nameOf(info.video.codec)} video cannot be repackaged`);
    return { method: 'transcode', convertAudio, reasons };
  }
  return { method: 'remux', convertAudio, reasons };
}

/** Everything that means the picture itself must be converted. */
function pictureReasons({ video, bitrateKbps }: MediaInfo, can: Capabilities): string[] {
  const reasons: string[] = [];
  if (!can.videoCodecs.includes(video.codec)) {
    reasons.push(`This device cannot play ${nameOf(video.codec)} video`);
  } else if (video.codec === 'h264' && video.bitDepth > 8 && !can.tenBitH264) {
    reasons.push('This device cannot play 10-bit H.264 video');
  }
  // A little leeway, because sizes such as 1088 lines are really 1080.
  if (can.maxHeight && Math.min(video.height, video.width) > can.maxHeight * 1.05) {
    reasons.push(`The picture is larger than the ${can.maxHeight}p asked for`);
  }
  if (can.maxBitrateKbps && bitrateKbps > can.maxBitrateKbps) {
    reasons.push('The file needs a faster connection than the limit asked for');
  }
  if (video.hdr && !showsHdr(video.hdr, video.dolbyVisionFallback, can)) {
    reasons.push('This screen cannot show the HDR colours in this file');
  }
  return reasons;
}

function showsHdr(
  hdr: NonNullable<MediaInfo['video']['hdr']>,
  fallback: MediaInfo['video']['dolbyVisionFallback'],
  can: Capabilities,
): boolean {
  if (hdr !== 'dolby-vision') return can.hdr.includes(hdr === 'hlg' ? 'hlg' : 'hdr10');
  if (can.hdr.includes('dolby-vision') || fallback === 'sdr') return true;
  return fallback === 'hdr10' || fallback === 'hlg' ? can.hdr.includes(fallback) : false;
}
