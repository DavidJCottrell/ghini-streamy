import type { Capabilities, FormatReport } from '../api/schemas.js';
import { chooseMethod } from '../playback/decide.js';
import { now } from '../util.js';
import { type MediaInfo, quality } from './probe.js';

/** Typical limits for each kind of device. Real devices vary, so the results are estimates. */
export const TYPICAL_DEVICES: Record<string, Capabilities> = {
  'Google TV': {
    containers: ['mp4', 'mkv', 'webm', 'ts'],
    videoCodecs: ['h264', 'hevc', 'av1', 'vp9', 'mpeg2video'],
    audioCodecs: ['aac', 'mp3', 'ac3', 'eac3', 'flac', 'opus'],
    hdr: ['hdr10', 'hlg', 'dolby-vision'],
    maxAudioChannels: 6,
    switchesTracks: true,
    imageSubtitles: true,
  },
  'iPhone (Safari)': {
    containers: ['mp4'],
    videoCodecs: ['h264', 'hevc'],
    audioCodecs: ['aac', 'mp3', 'ac3', 'eac3', 'flac'],
    hdr: ['hdr10', 'hlg', 'dolby-vision'],
    maxAudioChannels: 6,
  },
  'Laptop (Chrome)': {
    containers: ['mp4', 'webm'],
    videoCodecs: ['h264', 'vp9', 'av1'],
    audioCodecs: ['aac', 'mp3', 'flac', 'opus'],
    hdr: [],
    maxAudioChannels: 2,
  },
};

/** Counts the formats in a collection and estimates how each device would cope. */
export function formatReport(
  files: { size: number; info: MediaInfo }[],
  unreadable: FormatReport['unreadable'],
): FormatReport {
  const tally = (pick: (info: MediaInfo) => string[]) => {
    const counts = new Map<string, number>();
    for (const { info } of files) {
      for (const name of new Set(pick(info))) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts].map(([name, count]) => ({ name, files: count })).sort((a, b) => b.files - a.files);
  };
  const sum = (pick: (file: { size: number; info: MediaInfo }) => number) =>
    files.reduce((total, file) => total + pick(file), 0);

  return {
    generatedAt: now(),
    fileCount: files.length,
    totalBytes: sum(({ size }) => size),
    totalHours: Math.round(sum(({ info }) => info.durationSeconds) / 360) / 10,
    containers: tally((info) => [info.container]),
    videoCodecs: tally(({ video }) => [
      `${video.codec}${video.bitDepth > 8 ? ` ${video.bitDepth}-bit` : ''}`,
    ]),
    resolutions: tally((info) => [quality(info.video).resolution]),
    hdr: tally(({ video }) => [
      video.dolbyVisionFallback === 'none'
        ? 'Dolby Vision only (profile 5)'
        : (quality(video).hdr ?? 'Standard'),
    ]),
    audioCodecs: tally((info) => info.audio.map((audio) => audio.codec)),
    subtitleFormats: tally((info) => info.subtitles.map((subtitle) => subtitle.codec)),
    playability: Object.entries(TYPICAL_DEVICES).map(([device, capabilities]) => {
      const counts = { device, direct: 0, remux: 0, transcode: 0 };
      for (const { info } of files) counts[chooseMethod(info, capabilities).method]++;
      return counts;
    }),
    unreadable,
  };
}

/** The report as plain text, for the command line. */
export function reportText(report: FormatReport): string {
  const list = (title: string, entries: { name: string; files: number }[]) => [
    '',
    title,
    ...(entries.length
      ? entries.map(({ name, files }) => `  ${String(files).padStart(6)}  ${name}`)
      : ['  none']),
  ];
  return [
    `${report.fileCount} videos, ${(report.totalBytes / 1e12).toFixed(2)} TB, ${report.totalHours} hours`,
    ...list('File types', report.containers),
    ...list('Video', report.videoCodecs),
    ...list('Picture size', report.resolutions),
    ...list('HDR', report.hdr),
    ...list('Audio (files can have several)', report.audioCodecs),
    ...list('Subtitles (files can have several)', report.subtitleFormats),
    '',
    'How each device would play them (estimates)',
    ...report.playability.flatMap(({ device, direct, remux, transcode }) => [
      `  ${device}`,
      `  ${String(direct).padStart(6)}  play as they are`,
      `  ${String(remux).padStart(6)}  need repackaging, which is quick and keeps the picture untouched`,
      `  ${String(transcode).padStart(6)}  need converting, which is hard work for the server`,
    ]),
    ...(report.unreadable.length ? ['', 'Could not be read'] : []),
    ...report.unreadable.map(({ path, message }) => `  ${path}\n          ${message.split('\n')[0]}`),
  ].join('\n');
}
