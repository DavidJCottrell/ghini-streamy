import { useSyncExternalStore } from 'react';
import type { Movie } from '../../api/types';

export interface MatchNews {
  roundId: string;
  movie: Movie;
  /** How many were swiping, when known, for how the notice is worded. */
  people?: number;
}

/**
 * The person whose swipe makes a match hears about it twice: in the answer to the swipe and as a live
 * event. This keeps it to one notice.
 */
const SAME_NEWS_MS = 10_000;

let current: MatchNews | undefined;
const recent = new Map<string, number>();
const listeners = new Set<() => void>();

function update(next: MatchNews | undefined): void {
  current = next;
  for (const listener of listeners) listener();
}

/** Shows a match. A newer one takes the place of the last, so they never pile up. */
export function announceMatch(news: MatchNews, now = Date.now()): void {
  const key = `${news.roundId}/${news.movie.id}`;
  const last = recent.get(key);
  if (last !== undefined && now - last < SAME_NEWS_MS) return;
  recent.set(key, now);
  update(news);
}

export function dismissMatch(): void {
  update(undefined);
}

/** Takes back the notice for a film whose swipe was undone. */
export function withdrawMatch(roundId: string, movieId: string): void {
  if (current?.roundId === roundId && current.movie.id === movieId) dismissMatch();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The match to show now, if there is one. */
export function useMatchNews(): MatchNews | undefined {
  return useSyncExternalStore(subscribe, () => current);
}
