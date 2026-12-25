import { useSyncExternalStore } from 'react';
import type { Movie } from '../../api/types';

export interface MatchNews {
  roundId: string;
  movie: Movie;
}

/**
 * The person whose swipe makes a match hears about it twice: in the answer to the swipe and as a live
 * event. This keeps the pop-up to one.
 */
const SAME_NEWS_MS = 10_000;

let waiting: MatchNews[] = [];
const recent = new Map<string, number>();
const listeners = new Set<() => void>();

function update(next: MatchNews[]): void {
  waiting = next;
  for (const listener of listeners) listener();
}

export function announceMatch(news: MatchNews, now = Date.now()): void {
  const key = `${news.roundId}/${news.movie.id}`;
  const last = recent.get(key);
  if (last !== undefined && now - last < SAME_NEWS_MS) return;
  recent.set(key, now);
  update([...waiting, news]);
}

export function dismissMatch(): void {
  update(waiting.slice(1));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The match to show now, if there is one. */
export function useMatchNews(): MatchNews | undefined {
  return useSyncExternalStore(subscribe, () => waiting[0]);
}
