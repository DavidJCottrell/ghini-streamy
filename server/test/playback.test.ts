import { writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Capabilities } from '../src/api/schemas.js';
import { TYPICAL_DEVICES } from '../src/media/report.js';
import { run } from '../src/util.js';
import { makeVideo, startServer, type TestServer } from './helpers.js';
import { pgsSubtitles } from './pgs.js';

const SECONDS = 20;
const browser = TYPICAL_DEVICES['Laptop (Chrome)']!;
const tv = TYPICAL_DEVICES['Google TV']!;

let server: TestServer;
let token: string;
let films: Record<string, string>;

beforeAll(async () => {
  server = await startServer();
  token = (await server.person('alex')).token;
  const file = (name: string) => path.join(server.library, name);
  const srt = path.join(server.library, 'words.srt');
  writeFileSync(srt, '1\n00:00:06,000 --> 00:00:08,000\nHello\n');
  const sup = path.join(server.library, 'pictures.sup');
  writeFileSync(sup, pgsSubtitles(320, 180, SECONDS));

  // Keyframes at uneven times, with pictures stored out of order, as in real films.
  const real = ['-bf', '3', '-g', '1000', '-force_key_frames', '1.5,5.25,7,12.5,13'];
  const words = ['-map', '2:s', '-c:s', 'srt', '-metadata:s:s:0', 'language=eng', '-c:a', 'ac3'];
  const pictures = ['-map', '2:s', '-c:s', 'copy', '-metadata:s:s:0', 'language=eng'];
  await Promise.all([
    makeVideo(file('Simple (2001).mp4'), real, SECONDS),
    makeVideo(file('Wrapped (2002).mkv'), [...real, ...words], SECONDS, ['-i', srt]),
    makeVideo(file('Pictures (2003).mkv'), [...real, ...pictures], SECONDS, ['-i', sup]),
    makeVideo(file('Old (2004).avi'), ['-c:v', 'mpeg4', '-c:a', 'mp3'], SECONDS),
  ]);
  writeFileSync(
    file('Simple (2001).fr.srt'),
    Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nDéjà vu\n', 'latin1'),
  );
  await server.services.scanner.scan();
  const { items } = (await server.call('GET', '/movies', token)).body;
  films = Object.fromEntries(items.map((film: { title: string; id: string }) => [film.title, film.id]));
});

const start = async (title: string, capabilities: Capabilities, extra = {}) =>
  (await server.call('POST', '/playbacks', token, { itemId: films[title], capabilities, ...extra })).body;
const fetchFile = (url: string, headers = {}) => server.app.inject({ method: 'GET', url, headers });

/** Downloads one piece the way a player would, and reads the times of what is in it. */
async function piece(base: string, index: number) {
  const [init, data] = await Promise.all([fetchFile(`${base}/init.mp4`), fetchFile(`${base}/${index}.m4s`)]);
  expect([init.statusCode, data.statusCode]).toEqual([200, 200]);
  const file = path.join(server.config.dataDir, `piece-${path.basename(base)}-${index}.mp4`);
  writeFileSync(file, Buffer.concat([init.rawPayload, data.rawPayload]));
  const output = await run('ffprobe', [
    ...['-v', 'error', '-of', 'json', '-show_entries', 'packet=codec_type,pts_time,flags', file],
  ]);
  const packets = JSON.parse(output.toString()).packets as {
    codec_type: string;
    pts_time: string;
    flags: string;
  }[];
  const video = packets.filter((packet) => packet.codec_type === 'video');
  const times = video.map((packet) => Number(packet.pts_time) - 10).sort((a, b) => a - b);
  return {
    file,
    frames: times.length,
    first: times[0]!,
    last: times.at(-1)!,
    startsWithKeyframe: video[0]!.flags.startsWith('K'),
    hasAudio: packets.some((packet) => packet.codec_type === 'audio'),
  };
}

async function playlist(base: string) {
  const lines = (await fetchFile(`${base}/video.m3u8`)).body.split('\n');
  const lengths = lines
    .filter((line) => line.startsWith('#EXTINF'))
    .map((line) => Number.parseFloat(line.slice(8)));
  const starts = lengths.map((_, index) => lengths.slice(0, index).reduce((sum, length) => sum + length, 0));
  return { lengths, starts };
}

describe('the original file', () => {
  it('is sent when the device can play it, in parts when asked', async () => {
    const playback = await start('Simple', browser);
    expect(playback).toMatchObject({ method: 'direct', mimeType: 'video/mp4', reasons: [] });
    const whole = await readFile(path.join(server.library, 'Simple (2001).mp4'));
    expect((await fetchFile(playback.url)).rawPayload.equals(whole)).toBe(true);

    const part = await fetchFile(playback.url, { range: 'bytes=100-199' });
    expect(part.statusCode).toBe(206);
    expect(part.headers['content-range']).toBe(`bytes 100-199/${whole.length}`);
    expect(part.rawPayload.equals(whole.subarray(100, 200))).toBe(true);
    expect((await fetchFile(playback.url, { range: 'bytes=-50' })).rawPayload).toHaveLength(50);
    expect((await fetchFile(playback.url, { range: `bytes=${whole.length}-` })).statusCode).toBe(416);
  });

  it('is sent to the TV as MKV, which picks tracks itself', async () => {
    const playback = await start('Wrapped', tv, { subtitleTrackId: 's2' });
    expect(playback).toMatchObject({ method: 'direct', subtitleDelivery: 'embedded' });
    expect(playback.subtitleTracks[0]).toMatchObject({ label: 'English', position: 0 });
  });
});

describe.each([
  ['repackaged', 'Wrapped', 'remux'],
  ['converted', 'Old', 'transcode'],
])('a %s film', (_, title, method) => {
  it('has pieces that match its playlist exactly, wherever playback starts', async () => {
    const playback = await start(title, browser, { startSeconds: 13 });
    expect(playback.method).toBe(method);
    const base = path.posix.dirname(playback.url);
    const { lengths, starts } = await playlist(base);
    expect(lengths.reduce((sum, length) => sum + length, 0)).toBeCloseTo(SECONDS, 1);

    let frames = 0;
    // Out of order, like someone skipping around.
    const order = starts.map((__, index) => index).sort((a, b) => (a % 2) - (b % 2) || b - a);
    for (const index of order) {
      const got = await piece(base, index);
      expect(got.startsWithKeyframe).toBe(true);
      expect(got.hasAudio).toBe(true);
      expect(Math.abs(got.first - starts[index]!)).toBeLessThan(0.05);
      expect(got.last).toBeLessThan(starts[index]! + lengths[index]!);
      frames += got.frames;
    }
    // Nothing lost and nothing sent twice. FFmpeg may fill one gap at the start of an AVI file.
    expect(Math.abs(frames - SECONDS * 24)).toBeLessThanOrEqual(1);
    expect((await fetchFile(`${base}/${starts.length}.m4s`)).statusCode).toBe(404);
  });
});

it('lists formats and subtitles in the main playlist', async () => {
  const playback = await start('Wrapped', browser, { subtitleTrackId: 's2' });
  expect(playback.subtitleDelivery).toBe('external');
  const text = (await fetchFile(playback.url)).body;
  expect(text).toMatch(/CODECS="avc1\.[0-9a-f]{6},mp4a\.40\.2"/);
  expect(text).toMatch(/NAME="English",LANGUAGE="eng",DEFAULT=YES/);

  const base = path.posix.dirname(playback.url);
  expect((await fetchFile(`${base}/subtitles/s2.m3u8`)).body).toContain('s2.hls.vtt');
  expect((await fetchFile(`${base}/subtitles/s2.vtt`)).body).toMatch(/^WEBVTT\n\n00:06/);
  // Ten seconds on the video's clock, which is where its timeline begins.
  expect((await fetchFile(`${base}/subtitles/s2.hls.vtt`)).body).toContain('MPEGTS:900000');
});

it('reads old subtitle files without garbling accents', async () => {
  const playback = await start('Simple', browser);
  expect(playback.subtitleTracks).toMatchObject([{ id: 'x0', label: 'French', position: null }]);
  expect((await fetchFile(playback.subtitleTracks[0].url)).body).toContain('Déjà vu');
});

it('draws picture subtitles onto the video when the player cannot', async () => {
  expect((await start('Pictures', tv, { subtitleTrackId: 's2' })).method).toBe('direct');
  const playback = await start('Pictures', browser, { subtitleTrackId: 's2' });
  expect(playback).toMatchObject({ method: 'transcode', subtitleDelivery: 'burned-in' });
  expect(playback.subtitleTracks[0].url).toBeNull();

  const { file } = await piece(path.posix.dirname(playback.url), 0);
  // The middle of the subtitle, before and after it appears at 1 second.
  const brightness = async (frame: number) => {
    const filter = `select=eq(n\\,${frame}),crop=40:8:140:160,scale=1:1,format=gray`;
    const args = ['-v', 'error', '-i', file, '-vf', filter, '-frames:v', '1', '-f', 'rawvideo', '-'];
    return (await run('ffmpeg', args))[0]!;
  };
  expect(await brightness(72)).toBeGreaterThan(225);
  expect(await brightness(12)).toBeLessThan(225);
});

it('stops working once playback ends', async () => {
  const playback = await start('Old', browser);
  expect((await fetchFile(playback.url)).statusCode).toBe(200);
  await server.call('POST', `/playbacks/${playback.id}/stop`, token, { positionSeconds: 5 });
  expect((await fetchFile(playback.url)).statusCode).toBe(404);
  // The next playback carries on from there.
  expect((await start('Old', browser)).startSeconds).toBe(5);
});
