import { describe, expect, it } from 'vitest';
import { readFilters } from '../src/features/library/filters';
import { mergeNewest } from '../src/features/library/mergeNewest';
import { cleanCode } from '../src/features/settings/pairingCode';
import { buildFeed } from '../src/features/watch/feed';
import { clock, fileSize, runtime } from '../src/lib/format';
import { inProgress, metaLine } from '../src/lib/titles';
import { episode, movie, show } from './samples';

const ids = (items: { id: string }[]) => items.map(({ id }) => id);

describe('the home feed', () => {
  it('goes from part-watched to next episodes to the newest additions', () => {
    const feed = buildFeed({
      continueWatching: [movie('half')],
      nextUp: [episode('e2', 'series')],
      recentMovies: [movie('older', { addedAt: '2026-01-02' }), movie('oldest', { addedAt: '2026-01-01' })],
      recentShows: [show('newest', { addedAt: '2026-01-03' })],
    });
    expect(ids(feed)).toEqual(['half', 'e2', 'newest', 'older', 'oldest']);
  });

  it('shows each title once', () => {
    const feed = buildFeed({
      continueWatching: [movie('film'), episode('e2', 'series')],
      nextUp: [episode('e3', 'series')],
      recentMovies: [movie('film')],
      recentShows: [show('series')],
    });
    expect(ids(feed)).toEqual(['film', 'e2']);
  });
});

describe('films and shows in one list', () => {
  const films = [movie('f5', { addedAt: '5' }), movie('f3', { addedAt: '3' })];
  const shows = [show('s4', { addedAt: '4' }), show('s1', { addedAt: '1' })];

  it('sorts everything when both lists are complete', () => {
    const merged = mergeNewest({ items: films, more: false }, { items: shows, more: false });
    expect(ids(merged)).toEqual(['f5', 's4', 'f3', 's1']);
  });

  it('holds back anything that an unloaded title might come before', () => {
    const merged = mergeNewest({ items: films, more: true }, { items: shows, more: false });
    expect(ids(merged)).toEqual(['f5', 's4', 'f3']);
  });
});

describe('filters in the address', () => {
  it('reads known values and ignores anything else', () => {
    expect(readFilters(new URLSearchParams('sort=year&genre=Drama&watched=no'))).toEqual({
      sort: 'year',
      genre: 'Drama',
      watched: false,
    });
    expect(readFilters(new URLSearchParams('sort=nonsense&watched=maybe'))).toEqual({ sort: 'added' });
  });
});

describe('words and numbers', () => {
  it('formats times and sizes', () => {
    expect([clock(0), clock(125.9), clock(3723), clock(Number.NaN)]).toEqual([
      '0:00',
      '2:05',
      '1:02:03',
      '0:00',
    ]);
    expect([runtime(45), runtime(60), runtime(102)]).toEqual(['45m', '1h', '1h 42m']);
    expect([fileSize(3e8), fileSize(4.25e9), fileSize(2e12)]).toEqual(['300 MB', '4.3 GB', '2.0 TB']);
  });

  it('leaves unknown details out of the line under a title', () => {
    expect(metaLine(movie('x', { genres: ['Drama', 'War'], runtimeMinutes: 90 }))).toBe(
      'Drama · 2020 · 1h 30m',
    );
    expect(metaLine(movie('x', { year: null, runtimeMinutes: null }))).toBe('');
  });

  it('only counts something as in progress between the start and the end', () => {
    const state = { positionSeconds: 1500, durationSeconds: 6000, watched: false, updatedAt: '' };
    expect(inProgress(state)).toEqual({ percent: 25, left: '1h 15m left' });
    expect(inProgress({ ...state, watched: true })).toBeNull();
    expect(inProgress({ ...state, positionSeconds: 0 })).toBeNull();
    expect(inProgress(null)).toBeNull();
  });

  it('tidies a TV code however it is typed', () => {
    expect(cleanCode(' abc-234 xyz')).toBe('ABC234');
  });
});
