import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { ApiFailure, client, unwrap } from './client';
import type { User } from './types';

/**
 * Every read the app makes. Anything under `library` can change when files are added or something is
 * watched, so it is refreshed together.
 */
export const keys = {
  me: ['me'] as const,
  library: ['library'] as const,
  groups: ['groups'] as const,
  swipe: ['swipe'] as const,
  round: (id: string) => ['swipe', 'round', id] as const,
  matches: (id: string) => ['swipe', 'matches', id] as const,
  groupMatches: (id: string) => ['swipe', 'group-matches', id] as const,
  devices: ['devices'] as const,
  users: ['users'] as const,
  signups: ['signups'] as const,
  away: ['away'] as const,
  download: (id: string) => ['download', id] as const,
  admin: ['admin'] as const,
  status: ['admin', 'status'] as const,
  settings: ['admin', 'settings'] as const,
  updates: ['admin', 'updates'] as const,
  warnings: ['warnings'] as const,
  triggers: ['warnings', 'triggers'] as const,
  titleWarnings: ['warnings', 'title'] as const,
};

export type Kind = 'movie' | 'show';
export type Sort = 'title' | 'added' | 'year' | 'rating';
export interface TitleFilters {
  sort: Sort;
  genre?: string;
  watched?: boolean;
}

const PAGE_SIZE = 60;

export const serverQuery = queryOptions({
  queryKey: ['server'],
  queryFn: ({ signal }) => unwrap(client.GET('/api/v1/server', { signal })),
});

/** The signed-in person, or null. */
export const meQuery = queryOptions({
  queryKey: keys.me,
  queryFn: async ({ signal }): Promise<User | null> => {
    try {
      return await unwrap(client.GET('/api/v1/auth/me', { signal }));
    } catch (error) {
      if (error instanceof ApiFailure && error.status === 401) return null;
      throw error;
    }
  },
});

export const homeQuery = queryOptions({
  queryKey: [...keys.library, 'home'],
  queryFn: ({ signal }) => unwrap(client.GET('/api/v1/home', { signal })),
});

/** The signed-in person's own list, the latest added first. */
export const favoritesQuery = queryOptions({
  queryKey: [...keys.library, 'favorites'],
  queryFn: ({ signal }) => unwrap(client.GET('/api/v1/favorites', { signal })),
});

const nextOffset = <Page extends { total: number; items: unknown[] }>(last: Page, pages: Page[]) => {
  const loaded = pages.reduce((sum, page) => sum + page.items.length, 0);
  return loaded < last.total ? loaded : undefined;
};

export const moviesQuery = (filters: TitleFilters) =>
  infiniteQueryOptions({
    queryKey: [...keys.library, 'movies', filters],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        client.GET('/api/v1/movies', {
          params: { query: { ...filters, limit: PAGE_SIZE, offset: pageParam } },
          signal,
        }),
      ),
    getNextPageParam: nextOffset,
  });

export const showsQuery = (filters: TitleFilters) =>
  infiniteQueryOptions({
    queryKey: [...keys.library, 'shows', filters],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        client.GET('/api/v1/shows', {
          params: { query: { ...filters, limit: PAGE_SIZE, offset: pageParam } },
          signal,
        }),
      ),
    getNextPageParam: nextOffset,
  });

export const genresQuery = (kind: Kind) =>
  queryOptions({
    queryKey: [...keys.library, 'genres', kind],
    queryFn: ({ signal }) => unwrap(client.GET('/api/v1/genres', { params: { query: { kind } }, signal })),
  });

export const movieQuery = (id: string) =>
  queryOptions({
    queryKey: [...keys.library, 'movie', id],
    queryFn: ({ signal }) => unwrap(client.GET('/api/v1/movies/{id}', { params: { path: { id } }, signal })),
  });

export const showQuery = (id: string) =>
  queryOptions({
    queryKey: [...keys.library, 'show', id],
    queryFn: ({ signal }) => unwrap(client.GET('/api/v1/shows/{id}', { params: { path: { id } }, signal })),
  });

export const episodeQuery = (id: string) =>
  queryOptions({
    queryKey: [...keys.library, 'episode', id],
    queryFn: ({ signal }) =>
      unwrap(client.GET('/api/v1/episodes/{id}', { params: { path: { id } }, signal })),
  });

export const searchQuery = (q: string) =>
  queryOptions({
    queryKey: [...keys.library, 'search', q],
    queryFn: ({ signal }) => unwrap(client.GET('/api/v1/search', { params: { query: { q } }, signal })),
    enabled: q.length > 0,
  });

/** Group accounts, invitations to them, and which one this device is watching as. */
export const groupsQuery = queryOptions({
  queryKey: keys.groups,
  queryFn: ({ signal }) => unwrap(client.GET('/api/v1/groups', { signal })),
});

export const groupMatchesQuery = (id: string) =>
  queryOptions({
    queryKey: keys.groupMatches(id),
    queryFn: ({ signal }) =>
      unwrap(client.GET('/api/v1/groups/{id}/matches', { params: { path: { id } }, signal })),
  });

export const roundsQuery = queryOptions({
  queryKey: [...keys.swipe, 'rounds'],
  queryFn: ({ signal }) => unwrap(client.GET('/api/v1/swipe/rounds', { signal })),
});

export const roundQuery = (id: string) =>
  queryOptions({
    queryKey: keys.round(id),
    queryFn: ({ signal }) =>
      unwrap(client.GET('/api/v1/swipe/rounds/{id}', { params: { path: { id } }, signal })),
  });

export const matchesQuery = (id: string) =>
  queryOptions({
    queryKey: keys.matches(id),
    queryFn: ({ signal }) =>
      unwrap(client.GET('/api/v1/swipe/rounds/{id}/matches', { params: { path: { id } }, signal })),
  });

export const downloadQuery = (id: string) =>
  queryOptions({
    queryKey: keys.download(id),
    queryFn: ({ signal }) =>
      unwrap(client.GET('/api/v1/items/{id}/download', { params: { path: { id } }, signal })),
    refetchInterval: ({ state }) =>
      state.data?.state === 'waiting' || state.data?.state === 'preparing' ? 2000 : false,
  });

/** Accounts waiting to be approved. Only admins may ask. */
export const signupsQuery = queryOptions({
  queryKey: keys.signups,
  queryFn: ({ signal }) => unwrap(client.GET('/api/v1/signups', { signal })),
});

export const usersQuery = queryOptions({
  queryKey: keys.users,
  queryFn: ({ signal }) => unwrap(client.GET('/api/v1/users', { signal })),
});

export const devicesQuery = queryOptions({
  queryKey: keys.devices,
  queryFn: ({ signal }) => unwrap(client.GET('/api/v1/auth/devices', { signal })),
});

/** What the signed-in person can be warned about, and what they chose. */
export const triggersQuery = queryOptions({
  queryKey: keys.triggers,
  queryFn: ({ signal }) => unwrap(client.GET('/api/v1/triggers', { signal })),
});

/** `moments` also looks up when things happen, which takes the server longer. */
export const warningsQuery = (id: string, moments: boolean) =>
  queryOptions({
    queryKey: [...keys.titleWarnings, id, moments],
    queryFn: ({ signal }) =>
      unwrap(
        client.GET('/api/v1/titles/{id}/warnings', { params: { path: { id }, query: { moments } }, signal }),
      ),
    refetchInterval: ({ state }) => (state.data?.state === 'unavailable' ? 15_000 : false),
  });

/** When the warnings happen in a film or episode. Asked again while some could not be checked. */
export const warningMarksQuery = (id: string) =>
  queryOptions({
    queryKey: [...keys.warnings, 'marks', id],
    queryFn: ({ signal }) =>
      unwrap(client.GET('/api/v1/items/{id}/warning-marks', { params: { path: { id } }, signal })),
    refetchInterval: ({ state }) => (state.data?.state === 'unavailable' ? 15_000 : false),
  });

export const awayQuery = queryOptions({
  queryKey: keys.away,
  queryFn: ({ signal }) => unwrap(client.GET('/api/v1/away', { signal })),
});

export const settingsQuery = queryOptions({
  queryKey: keys.settings,
  queryFn: ({ signal }) => unwrap(client.GET('/api/v1/admin/settings', { signal })),
});

export const updatesQuery = queryOptions({
  queryKey: keys.updates,
  queryFn: ({ signal }) => unwrap(client.GET('/api/v1/admin/updates', { signal })),
});

export const foldersQuery = (path?: string) =>
  queryOptions({
    queryKey: [...keys.admin, 'folders', path ?? null],
    queryFn: ({ signal }) =>
      unwrap(client.GET('/api/v1/admin/folders', { params: { query: { path } }, signal })),
  });

export const statusQuery = queryOptions({
  queryKey: keys.status,
  queryFn: ({ signal }) => unwrap(client.GET('/api/v1/admin/status', { signal })),
  refetchInterval: (query) => (query.state.data?.scan.running ? 2000 : false),
});
