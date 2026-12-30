import type { Episode, MediaFile, Movie, Playback, Show, SwipeRound, Track, User } from '../src/api/types';

/** Made-up titles for tests. Each takes only the fields that matter to the test. */

export const movie = (id: string, fields: Partial<Movie> = {}): Movie => ({
  kind: 'movie',
  id,
  title: id,
  year: 2020,
  genres: [],
  certification: null,
  rating: null,
  poster: null,
  backdrop: null,
  addedAt: '2026-01-01T00:00:00.000Z',
  matched: true,
  runtimeMinutes: 100,
  quality: null,
  watchState: null,
  ...fields,
});

export const show = (id: string, fields: Partial<Show> = {}): Show => ({
  kind: 'show',
  id,
  title: id,
  year: 2020,
  genres: [],
  certification: null,
  rating: null,
  poster: null,
  backdrop: null,
  addedAt: '2026-01-01T00:00:00.000Z',
  matched: true,
  seasonCount: 1,
  episodeCount: 6,
  watchedCount: 0,
  ...fields,
});

export const episode = (id: string, showId: string, fields: Partial<Episode> = {}): Episode => ({
  kind: 'episode',
  id,
  showId,
  showTitle: showId,
  seasonNumber: 1,
  episodeNumber: 1,
  title: id,
  overview: null,
  airDate: null,
  runtimeMinutes: 30,
  still: null,
  showPoster: null,
  showBackdrop: null,
  quality: null,
  watchState: null,
  ...fields,
});

export const track = (id: string, language: string | null, fields: Partial<Track> = {}): Track => ({
  id,
  label: id,
  language,
  codec: 'any',
  default: false,
  forced: false,
  position: null,
  ...fields,
});

export const file = (id: string, audioTracks: Track[], subtitleTracks: Track[]): MediaFile => ({
  id,
  fileName: `${id}.mkv`,
  container: 'mkv',
  sizeBytes: 1,
  durationSeconds: 6000,
  width: 1920,
  height: 1080,
  videoCodec: 'h264',
  quality: { resolution: '1080p', hdr: null },
  audioTracks,
  subtitleTracks,
});

export const playback = (id: string, fields: Partial<Playback> = {}): Playback => ({
  id,
  itemId: 'film',
  fileId: 'file',
  method: 'direct',
  reasons: [],
  url: `/stream/${id}`,
  mimeType: 'video/mp4',
  startSeconds: 0,
  durationSeconds: 6000,
  audioTracks: [],
  audioTrackId: null,
  subtitleTracks: [],
  subtitleTrackId: null,
  subtitleDelivery: 'none',
  ...fields,
});

export const user = (id: string): User => ({
  id,
  username: id,
  displayName: id,
  color: '#888888',
  isAdmin: false,
});

export const round = (id: string, fields: Partial<SwipeRound> = {}): SwipeRound => ({
  id,
  status: 'open',
  createdAt: '2026-01-01T00:00:00.000Z',
  createdBy: 'me',
  group: null,
  filters: {},
  cardCount: 3,
  matchCount: 0,
  participants: [],
  ...fields,
});
