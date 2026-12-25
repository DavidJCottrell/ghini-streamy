import path from 'node:path';
import type { Quality, Track } from '../api/schemas.js';
import type { Config } from '../config.js';
import { run } from '../util.js';

export type HdrKind = 'hdr10' | 'hdr10+' | 'hlg' | 'dolby-vision';

export interface VideoInfo {
  index: number;
  codec: string;
  /** The label inside an MP4. Safari plays HEVC labelled `hvc1` but not `hev1`. */
  tag: string | null;
  width: number;
  height: number;
  /** Width of one pixel compared with its height. DVDs often do not use square pixels. */
  pixelAspect: number;
  bitDepth: number;
  framesPerSecond: number;
  interlaced: boolean;
  hdr: HdrKind | null;
  /** What a screen without Dolby Vision sees: ordinary HDR, or for profile 5 nothing usable. */
  dolbyVisionFallback: 'hdr10' | 'hlg' | 'sdr' | 'none' | null;
}

export interface AudioInfo {
  index: number;
  codec: string;
  channels: number;
  language: string | null;
  title: string | null;
  default: boolean;
}

export interface SubtitleInfo {
  index: number;
  codec: string;
  /** Pictures cannot become WebVTT, so they are drawn onto the video or by the player. */
  image: boolean;
  language: string | null;
  title: string | null;
  default: boolean;
  forced: boolean;
}

export interface MediaInfo {
  container: string;
  durationSeconds: number;
  bitrateKbps: number;
  video: VideoInfo;
  audio: AudioInfo[];
  subtitles: SubtitleInfo[];
}

/** A subtitle file sitting beside the video. */
export interface SideSubtitle {
  path: string;
  language: string | null;
  forced: boolean;
}

interface RawStream {
  index: number;
  codec_type: string;
  codec_name?: string;
  codec_tag_string?: string;
  duration?: string;
  sample_aspect_ratio?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  bits_per_raw_sample?: string;
  field_order?: string;
  avg_frame_rate?: string;
  color_transfer?: string;
  channels?: number;
  tags?: Record<string, string>;
  disposition?: Record<string, number>;
  side_data_list?: Record<string, unknown>[];
}

interface RawProbe {
  streams?: RawStream[];
  format?: { format_name?: string; duration?: string; bit_rate?: string };
  frames?: { side_data_list?: { side_data_type?: string }[] }[];
}

const IMAGE_SUBTITLES = new Set(['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle', 'xsub']);

export async function probe(config: Config, file: string): Promise<MediaInfo> {
  const args = ['-v', 'error', '-of', 'json'];
  const output = await run(config.ffprobe, [...args, '-show_streams', '-show_format', file], {
    timeoutMs: 60_000,
  });
  const raw = JSON.parse(output.toString()) as RawProbe;

  const stream = raw.streams?.find(
    (candidate) => candidate.codec_type === 'video' && !candidate.disposition?.attached_pic,
  );
  if (!stream) throw new Error('There is no video in this file.');
  // Audio sometimes runs on after the picture ends, and the timeline should stop with the picture.
  const durationSeconds = videoDuration(stream) ?? Number(raw.format?.duration);
  if (!(durationSeconds > 0)) throw new Error('The length is unknown, so the file may be incomplete.');

  const video = describeVideo(stream);
  if (video.hdr === 'hdr10') {
    // HDR10+ is only visible on the frames themselves.
    const frames = await run(
      config.ffprobe,
      [...args, '-select_streams', String(stream.index), '-read_intervals', '%+#1', '-show_frames', file],
      { timeoutMs: 60_000 },
    );
    const sideData = (JSON.parse(frames.toString()) as RawProbe).frames?.[0]?.side_data_list ?? [];
    if (sideData.some((entry) => /2094-40|HDR10\+/.test(entry.side_data_type ?? ''))) video.hdr = 'hdr10+';
  }

  return {
    container: containerName(raw.format?.format_name ?? '', file),
    durationSeconds,
    bitrateKbps: Math.round(Number(raw.format?.bit_rate ?? 0) / 1000),
    video,
    audio: (raw.streams ?? [])
      .filter((candidate) => candidate.codec_type === 'audio')
      .map((audio) => ({
        index: audio.index,
        codec: audio.codec_name ?? 'unknown',
        channels: audio.channels ?? 2,
        ...labels(audio),
      })),
    subtitles: (raw.streams ?? [])
      .filter((candidate) => candidate.codec_type === 'subtitle' && candidate.codec_name)
      .map((subtitle) => ({
        index: subtitle.index,
        codec: subtitle.codec_name!,
        image: IMAGE_SUBTITLES.has(subtitle.codec_name!),
        forced: subtitle.disposition?.forced === 1,
        ...labels(subtitle),
      })),
  };
}

function videoDuration(stream: RawStream): number | null {
  const tag = /^(\d+):(\d+):([\d.]+)$/.exec(stream.tags?.DURATION ?? '');
  const seconds = tag
    ? Number(tag[1]) * 3600 + Number(tag[2]) * 60 + Number(tag[3])
    : Number(stream.duration);
  return seconds > 0 ? seconds : null;
}

function describeVideo(stream: RawStream): VideoInfo {
  const [top = 0, bottom = 1] = (stream.avg_frame_rate ?? '0/1').split('/').map(Number);
  const [pixelTop = 1, pixelBottom = 1] = (stream.sample_aspect_ratio ?? '1:1').split(':').map(Number);
  const depthInName = /p(?:010|012|016)|(\d{2})(?:le|be)$/.exec(stream.pix_fmt ?? '');
  const bitDepth = Number(stream.bits_per_raw_sample) || (depthInName ? Number(depthInName[1] ?? 10) : 8);

  const base = ({ smpte2084: 'hdr10', 'arib-std-b67': 'hlg' } as const)[stream.color_transfer ?? ''] ?? null;
  const dolbyVision = stream.side_data_list?.find((entry) => 'dv_profile' in entry);
  let dolbyVisionFallback: VideoInfo['dolbyVisionFallback'] = null;
  if (dolbyVision) {
    const compatible = Number(dolbyVision.dv_bl_signal_compatibility_id ?? 0);
    dolbyVisionFallback = base ?? (compatible === 2 ? 'sdr' : 'none');
    if (compatible === 0 && Number(dolbyVision.dv_profile) === 5) dolbyVisionFallback = 'none';
  }

  return {
    index: stream.index,
    codec: stream.codec_name ?? 'unknown',
    tag: stream.codec_tag_string?.startsWith('[') ? null : (stream.codec_tag_string ?? null),
    width: stream.width ?? 0,
    height: stream.height ?? 0,
    pixelAspect: pixelTop > 0 && pixelBottom > 0 ? pixelTop / pixelBottom : 1,
    bitDepth,
    framesPerSecond: top > 0 && bottom > 0 ? Math.round((top / bottom) * 1000) / 1000 : 0,
    interlaced: ['tt', 'bb', 'tb', 'bt'].includes(stream.field_order ?? ''),
    hdr: dolbyVision ? 'dolby-vision' : base,
    dolbyVisionFallback,
  };
}

function labels(stream: RawStream) {
  const language = stream.tags?.language?.toLowerCase();
  return {
    language: language && language !== 'und' ? language : null,
    title: stream.tags?.title?.trim() || null,
    default: stream.disposition?.default === 1,
  };
}

function containerName(formatName: string, file: string): string {
  const extension = path.extname(file).slice(1).toLowerCase();
  if (formatName.includes('matroska')) return extension === 'webm' ? 'webm' : 'mkv';
  if (formatName.includes('mp4')) return 'mp4';
  return ({ mpegts: 'ts', mpeg: 'mpg', asf: 'wmv' } as Record<string, string>)[formatName] ?? formatName;
}

export function quality(video: VideoInfo): Quality {
  // Judged on both sides, because widescreen films are often shorter than their name suggests.
  const { width, height } = video;
  const at = (w: number, h: number) => width >= w * 0.95 || height >= h * 0.95;
  const resolution = at(3840, 2160)
    ? '4K'
    : at(2560, 1440)
      ? '1440p'
      : at(1920, 1080)
        ? '1080p'
        : at(1280, 720)
          ? '720p'
          : 'SD';
  const hdr = video.hdr
    ? { hdr10: 'HDR10', 'hdr10+': 'HDR10+', hlg: 'HLG', 'dolby-vision': 'Dolby Vision' }[video.hdr]
    : null;
  return { resolution, hdr };
}

const languageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
// The older three-letter codes that video files use and Intl does not know.
// biome-ignore format: a compact table is easier to read
const LANGUAGE_ALIASES: Record<string, string> = {
  alb: 'sq', arm: 'hy', baq: 'eu', bur: 'my', chi: 'zh', cze: 'cs', dut: 'nl', fre: 'fr', geo: 'ka',
  ger: 'de', gre: 'el', ice: 'is', mac: 'mk', may: 'ms', per: 'fa', rum: 'ro', slo: 'sk', wel: 'cy',
};

export function languageName(code: string | null): string | null {
  if (!code) return null;
  try {
    return languageNames.of(LANGUAGE_ALIASES[code] ?? code) ?? null;
  } catch {
    return null;
  }
}

const channelName = (channels: number): string =>
  ({ 1: 'mono', 2: 'stereo', 6: '5.1', 7: '6.1', 8: '7.1' })[channels] ?? `${channels} channels`;

export function audioTracks(info: MediaInfo): Track[] {
  return info.audio.map((audio, position) => ({
    id: `a${audio.index}`,
    label: [
      `${languageName(audio.language) ?? `Track ${position + 1}`} (${channelName(audio.channels)})`,
      ...(audio.title && /comment/i.test(audio.title) ? [audio.title] : []),
    ].join(' - '),
    language: audio.language,
    codec: audio.codec,
    default: audio.default,
    forced: false,
    position,
  }));
}

export function subtitleTracks(info: MediaInfo, side: SideSubtitle[]): (Track & { image: boolean })[] {
  const label = (language: string | null, title: string | null, forced: boolean, position: number) => {
    const name = languageName(language) ?? title ?? `Subtitles ${position + 1}`;
    const extra = forced ? 'forced' : /sdh|hearing|\bcc\b/i.test(title ?? '') ? 'SDH' : null;
    return extra ? `${name} (${extra})` : name;
  };
  return [
    ...info.subtitles.map((subtitle, position) => ({
      id: `s${subtitle.index}`,
      label: label(subtitle.language, subtitle.title, subtitle.forced, position),
      language: subtitle.language,
      codec: subtitle.codec,
      default: subtitle.default,
      forced: subtitle.forced,
      position,
      image: subtitle.image,
    })),
    ...side.map((subtitle, position) => ({
      id: `x${position}`,
      label: label(subtitle.language, null, subtitle.forced, info.subtitles.length + position),
      language: subtitle.language,
      codec: path.extname(subtitle.path).slice(1).toLowerCase(),
      default: false,
      forced: subtitle.forced,
      position: null,
      image: false,
    })),
  ];
}
