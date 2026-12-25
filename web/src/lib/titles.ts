import type { Episode, Movie, Show, WatchState } from '../api/types';
import { episodeCode, runtime } from './format';

export type Title = Movie | Show;

/** The line under a title, such as "Adventure · 2019 · 1h 52m". */
export function metaLine(item: Movie | Show | Episode): string {
  const parts =
    item.kind === 'episode'
      ? [episodeCode(item), item.title]
      : [
          item.genres[0],
          item.year,
          item.kind === 'movie'
            ? item.runtimeMinutes && runtime(item.runtimeMinutes)
            : `${item.seasonCount} series`,
          item.certification,
        ];
  return parts.filter(Boolean).join(' · ');
}

/** How far through something is, or null if it has not been started or has been finished. */
export function inProgress(state: WatchState | null): { percent: number; left: string } | null {
  if (!state || state.watched || state.positionSeconds <= 0 || state.durationSeconds <= 0) return null;
  const percent = Math.min(100, Math.round((state.positionSeconds / state.durationSeconds) * 100));
  const minutes = Math.max(1, Math.ceil((state.durationSeconds - state.positionSeconds) / 60));
  return { percent, left: `${runtime(minutes)} left` };
}

export function isWatched(item: Movie | Show | Episode): boolean {
  if (item.kind === 'show') return item.episodeCount > 0 && item.watchedCount >= item.episodeCount;
  return item.watchState?.watched ?? false;
}
