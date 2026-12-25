import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { matchSubtitles } from '../src/library/walk.js';
import { readKeyframes } from '../src/media/keyframes.js';
import { type MediaInfo, probe, type VideoInfo } from '../src/media/probe.js';
import { TYPICAL_DEVICES } from '../src/media/report.js';
import { type Candidate, pickMatch } from '../src/metadata/tmdb.js';
import { chooseMethod } from '../src/playback/decide.js';
import { convertedSize } from '../src/playback/encoder.js';
import { planSegments } from '../src/playback/segments.js';
import { run } from '../src/util.js';
import { makeVideo, temporaryFolder } from './helpers.js';

it.each(['mp4', 'mkv'])('finds the same keyframes in an %s file as FFmpeg does', async (extension) => {
  const file = path.join(temporaryFolder(), `film.${extension}`);
  await makeVideo(file, ['-bf', '3', '-g', '1000', '-force_key_frames', '1.5,5.25,7'], 9);
  const output = await run('ffprobe', [
    ...['-v', 'error', '-select_streams', 'v', '-skip_frame', 'nokey'],
    ...['-show_entries', 'frame=pts_time', '-of', 'csv=p=0', file],
  ]);
  const expected = output
    .toString()
    .match(/[\d.]+/g)!
    .map(Number);
  const { container } = await probe(loadConfig({}), file);
  const found = await readKeyframes(file, container);
  expect(found).toHaveLength(4);
  found!.forEach((time, index) => {
    expect(time).toBeCloseTo(expected[index]!, 2);
  });
});

it('only starts pieces on keyframes', () => {
  expect(planSegments(10, null)).toEqual([0, 4, 8]);
  expect(planSegments(20, [0.02, 1.5, 5.25, 7, 12.5, 13])).toEqual([0, 5.25, 12.5]);
});

describe('choosing how to play a file', () => {
  const info = (video: Partial<VideoInfo> = {}, changes: Partial<MediaInfo> = {}): MediaInfo => ({
    container: 'mkv',
    durationSeconds: 6000,
    bitrateKbps: 8000,
    video: {
      index: 0,
      codec: 'h264',
      tag: null,
      width: 1920,
      height: 1080,
      pixelAspect: 1,
      bitDepth: 8,
      framesPerSecond: 24,
      interlaced: false,
      hdr: null,
      dolbyVisionFallback: null,
      ...video,
    },
    audio: [{ index: 1, codec: 'aac', channels: 2, language: 'eng', title: null, default: true }],
    subtitles: [],
    ...changes,
  });
  const audio = (codec: string) => ({ audio: [{ ...info().audio[0]!, codec }] });
  const hdrFilm = info({ codec: 'hevc', bitDepth: 10, hdr: 'hdr10' });
  const visionOnly = info({ codec: 'hevc', bitDepth: 10, hdr: 'dolby-vision', dolbyVisionFallback: 'none' });
  const plainTv = { ...TYPICAL_DEVICES['Google TV']!, hdr: ['hdr10' as const] };

  it.each([
    ['Google TV', info(), 'direct', false],
    ['Google TV', hdrFilm, 'direct', false],
    ['Google TV', info({}, audio('truehd')), 'remux', true],
    ['iPhone (Safari)', info(), 'remux', false],
    ['iPhone (Safari)', info({}, { container: 'mp4' }), 'direct', false],
    ['iPhone (Safari)', info({ codec: 'hevc', tag: 'hev1' }, { container: 'mp4' }), 'remux', false],
    ['iPhone (Safari)', info({ bitDepth: 10 }), 'transcode', false],
    ['Laptop (Chrome)', hdrFilm, 'transcode', false],
    ['Laptop (Chrome)', info({}, audio('dts')), 'remux', true],
  ])('%s, case %#', (device, file, method, convertAudio) => {
    expect(chooseMethod(file, TYPICAL_DEVICES[device]!)).toMatchObject({ method, convertAudio });
  });

  it('respects limits, chosen tracks and Dolby Vision', () => {
    const phone = TYPICAL_DEVICES['iPhone (Safari)']!;
    const mp4 = info({}, { container: 'mp4' });
    expect(chooseMethod(mp4, { ...phone, maxHeight: 720 }).method).toBe('transcode');
    expect(chooseMethod(mp4, { ...phone, maxBitrateKbps: 3000 }).method).toBe('transcode');
    const second = { ...mp4.audio[0]!, index: 2, default: false };
    const twoTracks = { ...mp4, audio: [...mp4.audio, second] };
    expect(chooseMethod(twoTracks, phone, { audio: second }).method).toBe('remux');
    expect(chooseMethod(visionOnly, plainTv).method).toBe('transcode');
    expect(chooseMethod(visionOnly, TYPICAL_DEVICES['Google TV']!).method).toBe('direct');
  });

  it('keeps the shape of the picture when making it smaller', () => {
    expect(convertedSize(info({ width: 3840, height: 1600 }).video, 1080)).toEqual({
      width: 1920,
      height: 800,
    });
    // A widescreen DVD, whose pixels are wider than they are tall.
    const dvd = info({ width: 720, height: 576, pixelAspect: 64 / 45 }).video;
    expect(convertedSize(dvd, 1080)).toEqual({ width: 1024, height: 576 });
  });
});

describe('matching names with TMDB', () => {
  const candidate = (tmdbId: number, title: string, year: number, votes: number): Candidate => ({
    ...{ tmdbId, title, year, votes, kind: 'movie' },
    ...{ originalTitle: null, overview: null, posterPath: null },
  });
  const guess = (title: string, year: number | null) => ({
    ...{ kind: 'movie' as const, title, year, seasonNumber: null, episodeNumbers: [] },
  });
  const dunes = [candidate(1, 'Dune', 2021, 9000), candidate(2, 'Dune', 1984, 3000)];

  it('is sure, or says nothing', () => {
    expect(pickMatch(guess('dune', 1984), dunes)?.tmdbId).toBe(2);
    expect(pickMatch(guess('Dune', null), dunes)).toBeNull();
    expect(pickMatch(guess('Dune', 2005), dunes)).toBeNull();
    expect(pickMatch(guess('Dune Part Two', 2021), dunes)).toBeNull();
    const frozen = [candidate(3, 'Frozen', 2013, 16_000), candidate(4, 'Frozen', 2010, 900)];
    expect(pickMatch(guess('Frozen', null), frozen)?.tmdbId).toBe(3);
  });
});

it('pairs subtitle files with their video', () => {
  const files = ['Film.en.srt', 'Film.forced.eng.srt', 'Other.srt', 'Film.srt'];
  expect(matchSubtitles('Film.mkv', files, false)).toEqual([
    { path: 'Film.en.srt', language: 'en', forced: false },
    { path: 'Film.forced.eng.srt', language: 'eng', forced: true },
    { path: 'Film.srt', language: null, forced: false },
  ]);
  expect(matchSubtitles('Film.mkv', ['Subs/2_English.srt'], true)).toMatchObject([{ language: 'en' }]);
});
