import type { Movie, Show } from '../../api/types';

interface Loaded<T> {
  items: T[];
  /** Whether the server has more after these. */
  more: boolean;
}

/**
 * Joins films and shows, each already newest first, into one list. Stops where either list runs out with
 * more to come, because what comes next is not known yet and would otherwise jump into the middle later.
 */
export function mergeNewest(films: Loaded<Movie>, shows: Loaded<Show>): (Movie | Show)[] {
  const horizon = [films, shows]
    .filter(({ more }) => more)
    .map(({ items }) => items.at(-1)?.addedAt)
    .reduce<string>((latest, date) => (date && date > latest ? date : latest), '');
  return [...films.items, ...shows.items]
    .filter((item) => item.addedAt >= horizon)
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}
