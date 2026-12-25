import type { Episode, Home, Movie, Show } from '../../api/types';

export type FeedItem = Movie | Show | Episode;

/** The film or show something belongs to, so that a show appears once however many ways it could. */
const titleOf = (item: FeedItem) => (item.kind === 'episode' ? item.showId : item.id);

/** The home screen in one line: what is part-watched, then next episodes, then what is new. */
export function buildFeed(home: Home): FeedItem[] {
  const fresh = [...home.recentMovies, ...home.recentShows].sort((a, b) =>
    b.addedAt.localeCompare(a.addedAt),
  );
  const seen = new Set<string>();
  return [...home.continueWatching, ...home.nextUp, ...fresh].filter((item) => {
    const title = titleOf(item);
    if (seen.has(title)) return false;
    seen.add(title);
    return true;
  });
}
