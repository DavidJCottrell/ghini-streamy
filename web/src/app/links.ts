import type { Episode, Movie, Show } from '../api/types';

/** Every address in the app. */
export const links = {
  watch: '/',
  library: '/search',
  film: (id: string) => `/films/${id}`,
  show: (id: string) => `/shows/${id}`,
  playFilm: (id: string) => `/watch/film/${id}`,
  playEpisode: (id: string) => `/watch/episode/${id}`,
  favorites: '/favorites',
  swipe: '/swipe',
  swipeFor: (groupId: string) => `/swipe?group=${encodeURIComponent(groupId)}`,
  chooseGroup: '/swipe?choose',
  newRound: (groupId: string) => `/swipe/new?group=${encodeURIComponent(groupId)}`,
  together: '/together',
  settings: '/settings',
  groups: '/settings/groups',
  folders: (path?: string | null) => `/settings/folders${path ? `?in=${encodeURIComponent(path)}` : ''}`,
  warnings: '/settings/warnings',
  tv: '/tv',
  about: '/about',
};

/** The page about a title. An episode's is its show's. */
export function titleLink(item: Movie | Show | Episode): string {
  if (item.kind === 'movie') return links.film(item.id);
  return links.show(item.kind === 'show' ? item.id : item.showId);
}

export function playLink(item: Movie | Episode): string {
  return item.kind === 'movie' ? links.playFilm(item.id) : links.playEpisode(item.id);
}
