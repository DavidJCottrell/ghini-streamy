import type { MediaFile, Playback, Track } from '../../api/types';
import { readStored, writeStored } from '../../lib/storage';

type SubtitleTrack = Playback['subtitleTracks'][number];

/** What this person last chose on this device, by language, so it carries over to the next film. */
export interface TrackPreferences {
  audioLanguage: string | null;
  /** `null` means no subtitles. */
  subtitleLanguage: string | null;
}

const KEY = 'tracks';

export const readPreferences = (): TrackPreferences =>
  readStored(KEY, { audioLanguage: null, subtitleLanguage: null });

export const savePreferences = (change: Partial<TrackPreferences>): void =>
  writeStored(KEY, { ...readPreferences(), ...change });

const inLanguage = (tracks: Track[], language: string | null) =>
  language ? tracks.filter((track) => track.language === language) : [];

/**
 * The tracks to ask for at the start. Only possible when there is one file, because the server otherwise
 * chooses the file and each has its own tracks.
 */
export function initialTracks(
  files: MediaFile[],
  preferences: TrackPreferences,
): { fileId?: string; audioTrackId?: string; subtitleTrackId?: string } {
  const [file, another] = files;
  if (!file || another) return {};
  const audio = inLanguage(file.audioTracks, preferences.audioLanguage);
  const subtitles = inLanguage(file.subtitleTracks, preferences.subtitleLanguage);
  return {
    fileId: file.id,
    audioTrackId: (audio.find((track) => track.default) ?? audio[0])?.id,
    subtitleTrackId: (subtitles.find((track) => !track.forced) ?? subtitles[0])?.id,
  };
}

/**
 * The text subtitles to show for a playback that nobody has chosen subtitles for: the preferred language,
 * or else "forced" ones, which only translate the odd foreign line.
 */
export function automaticSubtitles(playback: Playback, preferences: TrackPreferences): string | null {
  if (playback.subtitleTrackId) return playback.subtitleTrackId;
  const text = playback.subtitleTracks.filter((track) => track.url !== null);
  const preferred = inLanguage(text, preferences.subtitleLanguage);
  const audio = playback.audioTracks.find((track) => track.id === playback.audioTrackId);
  const forced = inLanguage(text, audio?.language ?? null).filter((track) => track.forced);
  return (preferred.find((track) => !track.forced) ?? preferred[0] ?? forced[0])?.id ?? null;
}

/**
 * Whether changing subtitles needs a new stream. Text is drawn by the app, so it can change at once.
 * Picture-based subtitles are part of the video itself.
 */
export function needsNewStream(playback: Playback, wanted: SubtitleTrack | null): boolean {
  if (playback.subtitleDelivery === 'burned-in') return wanted?.id !== playback.subtitleTrackId;
  return wanted !== null && wanted.url === null;
}
