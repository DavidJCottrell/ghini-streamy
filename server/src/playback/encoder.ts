import type { Capabilities } from '../api/schemas.js';
import type { Config } from '../config.js';
import type { AudioInfo, MediaInfo, SubtitleInfo } from '../media/probe.js';
import { errorText, type Logger, run } from '../util.js';

export type VideoEncoder = 'software' | 'vaapi';

/** Checks once whether the graphics chip can encode video, by asking it to encode a few frames. */
export async function chooseEncoder(config: Config, log: Logger): Promise<VideoEncoder> {
  if (config.videoEncoder === 'software') return 'software';
  try {
    const test = ['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24:duration=0.5'];
    await run(
      config.ffmpeg,
      [
        ...['-v', 'error', '-nostdin', ...vaapiDevice(config), ...test],
        ...['-vf', 'format=nv12,hwupload', '-c:v', 'h264_vaapi', '-f', 'null', '-'],
      ],
      { timeoutMs: 20_000 },
    );
    return 'vaapi';
  } catch (error) {
    if (config.videoEncoder === 'vaapi') {
      log.warn({ reason: errorText(error) }, 'The graphics chip cannot encode video. Using the processor.');
    }
    return 'software';
  }
}

const vaapiDevice = (config: Config): string[] => [
  '-init_hw_device',
  `vaapi=va:${config.vaapiDevice}`,
  '-filter_hw_device',
  'va',
];

/**
 * Added to every timestamp. Pictures are sometimes stored slightly before the moment they are
 * shown, and starting above zero keeps those times from becoming negative, which MP4 cannot store.
 */
export const TIMELINE_OFFSET = 10;

export interface Job {
  file: string;
  info: MediaInfo;
  /** Null keeps the picture exactly as it is. */
  picture: { encoder: VideoEncoder; height: number; maxKbps: number; burn: SubtitleInfo | null } | null;
  audio: { source: AudioInfo; convert: { codec: 'aac' | 'ac3' | 'eac3'; channels: number } | null } | null;
  segmentSeconds: number;
}

/** The largest converted picture. A laptop cannot convert to 4K as fast as it plays. */
const MAX_CONVERTED_HEIGHT = 1080;

export function planPicture(
  can: Capabilities,
  encoder: VideoEncoder,
  burn: SubtitleInfo | null,
): NonNullable<Job['picture']> {
  const height = Math.min(can.maxHeight ?? MAX_CONVERTED_HEIGHT, MAX_CONVERTED_HEIGHT);
  const typical = height > 720 ? 8000 : height > 480 ? 4000 : height > 360 ? 2000 : 1000;
  const audioShare = 200;
  const maxKbps = Math.min(typical, Math.max(200, (can.maxBitrateKbps ?? Infinity) - audioShare));
  return { encoder, height, maxKbps, burn };
}

export function planAudio(source: AudioInfo | null, convert: boolean, can: Capabilities): Job['audio'] {
  if (!source) return null;
  if (!convert) return { source, convert: null };
  const channels = Math.min(source.channels, can.maxAudioChannels ?? 2, 6);
  if (channels <= 2) return { source, convert: { codec: 'aac', channels } };
  // Soundbars and receivers understand Dolby, so prefer it for surround sound.
  const codec = can.audioCodecs.includes('eac3') ? 'eac3' : can.audioCodecs.includes('ac3') ? 'ac3' : 'aac';
  return { source, convert: { codec, channels } };
}

/** The FFmpeg command that streams a film from a certain point as fragmented MP4. */
export function ffmpegArgs(config: Config, job: Job, start: number, nextKeyframe: number | null): string[] {
  const { info, picture, audio } = job;
  const hardware = picture?.encoder === 'vaapi';
  return [
    ...['-v', 'error', '-nostdin'],
    ...(hardware ? [...vaapiDevice(config), '-hwaccel', 'vaapi', '-hwaccel_device', 'va'] : []),
    ...['-copyts', '-start_at_zero'],
    ...seekArgs(start, picture === null, nextKeyframe),
    ...['-i', job.file],
    ...(picture ? pictureArgs(info, picture, job.segmentSeconds) : copyArgs(info)),
    ...(audio ? ['-map', `0:${audio.source.index}`, ...audioArgs(audio.convert)] : []),
    ...['-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1', '-strict', '-2'],
    ...['-avoid_negative_ts', 'disabled', '-output_ts_offset', String(TIMELINE_OFFSET)],
    ...['-max_muxing_queue_size', '4096', '-f', 'mp4', '-use_editlist', '0'],
    ...['-movflags', '+frag_keyframe+delay_moov+default_base_moof+frag_discont', 'pipe:1'],
  ];
}

/** The FFmpeg command that makes a complete MP4 to keep on a phone, reporting its progress as it goes. */
export function wholeFileArgs(config: Config, job: Job, output: string): string[] {
  const { info, picture, audio } = job;
  const hardware = picture?.encoder === 'vaapi';
  return [
    ...['-v', 'error', '-nostdin', '-y', '-nostats', '-progress', 'pipe:1'],
    ...(hardware ? [...vaapiDevice(config), '-hwaccel', 'vaapi', '-hwaccel_device', 'va'] : []),
    ...['-i', job.file],
    ...(picture ? pictureArgs(info, picture, job.segmentSeconds) : copyArgs(info)),
    ...(audio ? ['-map', `0:${audio.source.index}`, ...audioArgs(audio.convert)] : []),
    ...['-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1', '-strict', '-2'],
    ...['-max_muxing_queue_size', '4096', '-movflags', '+faststart', '-f', 'mp4', output],
  ];
}

function seekArgs(start: number, copying: boolean, nextKeyframe: number | null): string[] {
  if (start === 0) return [];
  if (!copying) return ['-ss', start.toFixed(3)];
  // When copying, FFmpeg looks for a keyframe slightly before the time it is given. Aiming a little
  // late lands on the right one. Landing too early is harmless, because the extra is dropped.
  const gap = (nextKeyframe ?? Infinity) - start;
  return ['-noaccurate_seek', '-ss', (start + Math.min(0.15, gap * 0.9)).toFixed(3)];
}

const copyArgs = (info: MediaInfo): string[] => [
  ...['-map', `0:${info.video.index}`, '-c:v', 'copy'],
  // Apple devices only accept HEVC with this label.
  ...(info.video.codec === 'hevc' ? ['-tag:v', 'hvc1'] : []),
];

function pictureArgs(
  info: MediaInfo,
  picture: NonNullable<Job['picture']>,
  segmentSeconds: number,
): string[] {
  const { video } = info;
  const { width, height } = convertedSize(video, picture.height);
  const input = `[0:${video.index}]`;
  const filters = [
    ...(video.interlaced ? ['bwdif=mode=send_frame'] : []),
    `scale=${width}:${height}`,
    'setsar=1',
    // HDR has to be squeezed into ordinary colours, or it looks grey and washed out.
    ...(video.hdr && video.dolbyVisionFallback !== 'sdr'
      ? [toneMap(video.hdr === 'hlg' ? 'hlg' : 'pq')]
      : []),
  ].join(',');
  const upload = picture.encoder === 'vaapi' ? 'format=nv12,hwupload' : 'format=yuv420p';
  const graph = picture.burn
    ? // Subtitles are placed by the bottom edge, since films are often cropped at the top and bottom.
      `${input}${filters}[picture];[0:${picture.burn.index}]scale=${width}:-2[words];` +
      `[picture][words]overlay=x=(W-w)/2:y=H-h:eof_action=pass,${upload}[out]`
    : `${input}${filters},${upload}[out]`;

  const rate = [`-maxrate`, `${picture.maxKbps}k`, '-bufsize', `${picture.maxKbps * 2}k`];
  return [
    ...['-filter_complex', graph, '-map', '[out]'],
    ...(picture.encoder === 'vaapi'
      ? ['-c:v', 'h264_vaapi', '-b:v', `${Math.round(picture.maxKbps * 0.8)}k`, ...rate]
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', ...rate]),
    ...['-profile:v', 'high', '-g', '600'],
    ...['-force_key_frames', everySegment(segmentSeconds)],
  ];
}

/**
 * Asks for a keyframe whenever the time passes a multiple of the segment length. Every run starts on
 * a multiple too, so this holds whether FFmpeg counts from the start of the film or of the run.
 */
const everySegment = (seconds: number): string =>
  `expr:if(isnan(prev_forced_t),1,gt(floor(t/${seconds}),floor(prev_forced_t/${seconds})))`;

export function convertedSize(
  video: MediaInfo['video'],
  maxHeight: number,
): { width: number; height: number } {
  const shownWidth = video.width * video.pixelAspect;
  const scale = Math.min(1, maxHeight / video.height, (maxHeight * 16) / 9 / shownWidth);
  const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
  return { width: even(shownWidth * scale), height: even(video.height * scale) };
}

const toneMap = (curve: 'pq' | 'hlg'): string =>
  [
    `zscale=tin=${curve === 'pq' ? 'smpte2084' : 'arib-std-b67'}:min=bt2020nc:pin=bt2020:t=linear:npl=100`,
    'format=gbrpf32le',
    'zscale=p=bt709',
    'tonemap=hable:desat=0',
    'zscale=t=bt709:m=bt709:r=tv',
  ].join(',');

function audioArgs(convert: NonNullable<Job['audio']>['convert']): string[] {
  if (!convert) return ['-c:a', 'copy'];
  const bitrate = convert.channels <= 2 ? '192k' : convert.codec === 'aac' ? '384k' : '640k';
  return ['-c:a', convert.codec, '-ac', String(convert.channels), '-ar', '48000', '-b:a', bitrate];
}
