import { describe, expect, it } from 'vitest';
import { detectCapabilities } from '../src/features/player/capabilities';
import { automaticSubtitles, initialTracks, needsNewStream } from '../src/features/player/tracks';
import { file, playback, track } from './samples';

const none = { audioLanguage: null, subtitleLanguage: null };
const text = (id: string, language: string, fields = {}) => ({
  ...track(id, language, fields),
  url: `/${id}.vtt`,
});
const picture = (id: string, language: string) => ({ ...track(id, language), url: null });

describe('choosing tracks at the start', () => {
  const film = file(
    'a',
    [track('eng', 'eng', { default: true }), track('fre', 'fre')],
    [track('forced', 'eng', { forced: true }), track('full', 'eng')],
  );

  it('asks for the languages chosen last time, and full subtitles over forced ones', () => {
    expect(initialTracks([film], { audioLanguage: 'fre', subtitleLanguage: 'eng' })).toEqual({
      fileId: 'a',
      audioTrackId: 'fre',
      subtitleTrackId: 'full',
    });
  });

  it('leaves it to the server when there are several files to choose from', () => {
    expect(initialTracks([film, film], { audioLanguage: 'fre', subtitleLanguage: null })).toEqual({});
  });
});

describe('subtitles nobody has chosen', () => {
  it('shows forced ones in the language being spoken', () => {
    const film = playback('p', {
      audioTracks: [track('a', 'eng')],
      audioTrackId: 'a',
      subtitleTracks: [text('fre', 'fre', { forced: true }), text('eng', 'eng', { forced: true })],
    });
    expect(automaticSubtitles(film, none)).toBe('eng');
  });

  it('shows none when there is nothing to translate', () => {
    expect(automaticSubtitles(playback('p', { subtitleTracks: [text('eng', 'eng')] }), none)).toBeNull();
  });
});

describe('changing subtitles', () => {
  const plain = playback('p');
  const burned = playback('p', { subtitleDelivery: 'burned-in', subtitleTrackId: 'pic' });

  it('is instant between text and off, and needs a new stream for pictures', () => {
    expect(needsNewStream(plain, text('t', 'eng'))).toBe(false);
    expect(needsNewStream(plain, null)).toBe(false);
    expect(needsNewStream(plain, picture('pic', 'eng'))).toBe(true);
  });

  it('needs a new stream to get rid of pictures', () => {
    expect(needsNewStream(burned, null)).toBe(true);
    expect(needsNewStream(burned, text('t', 'eng'))).toBe(true);
    expect(needsNewStream(burned, picture('pic', 'eng'))).toBe(false);
  });
});

describe('what the browser can play', () => {
  it('never claims HDR for an ordinary screen', () => {
    const browser = { canPlay: () => true, nativeHls: true, hdrScreen: false };
    expect(detectCapabilities(browser).hdr).toEqual([]);
    expect(detectCapabilities({ ...browser, hdrScreen: true }).hdr).toContain('dolby-vision');
  });

  it('falls back to the common formats when a browser admits to nothing', () => {
    const quiet = detectCapabilities({ canPlay: () => false, nativeHls: false, hdrScreen: true });
    expect(quiet).toMatchObject({
      containers: ['mp4'],
      videoCodecs: ['h264'],
      audioCodecs: ['aac'],
      hdr: [],
    });
  });
});
