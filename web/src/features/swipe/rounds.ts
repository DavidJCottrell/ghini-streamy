import { type QueryClient, useQueries, useQuery } from '@tanstack/react-query';
import { groupMatchesQuery, groupsQuery, keys, matchesQuery, roundsQuery } from '../../api/queries';
import type { Movie, SwipeRound } from '../../api/types';

/** Older rounds than this are left out of the list of matches from before there were groups. */
const ROUNDS_REMEMBERED = 20;

/** Matches from before there were groups, chosen like a group on the screens that list matches. */
export const EARLIER = 'earlier';

/** The round to swipe in for a group: the newest one still open that this person is part of. */
export const currentRound = (rounds: SwipeRound[], groupId: string, userId: string): SwipeRound | undefined =>
  rounds.find(
    (round) =>
      round.status === 'open' &&
      round.group?.id === groupId &&
      round.participants.some(({ user }) => user.id === userId),
  );

export const earlierRounds = (rounds: SwipeRound[]): SwipeRound[] =>
  rounds.filter((round) => !round.group && round.matchCount > 0).slice(0, ROUNDS_REMEMBERED);

/** Puts a round the server has just sent everywhere it is shown. */
export function storeRound(queryClient: QueryClient, round: SwipeRound): void {
  queryClient.setQueryData(keys.round(round.id), round);
  queryClient.setQueryData(roundsQuery.queryKey, (rounds) =>
    rounds?.map((known) => (known.id === round.id ? round : known)),
  );
}

/** The films matched on by one group, or without one, by every group and in every earlier round. */
export function useMatches(only?: string) {
  const groups = useQuery(groupsQuery);
  const rounds = useQuery(roundsQuery);
  const groupIds = only ? [only] : (groups.data?.groups.map((group) => group.id) ?? []);
  const earlier = only && only !== EARLIER ? [] : earlierRounds(rounds.data ?? []);
  return useQueries({
    queries: [
      ...groupIds.filter((id) => id !== EARLIER).map((id) => groupMatchesQuery(id)),
      ...earlier.map((round) => matchesQuery(round.id)),
    ],
    combine: (results) => {
      const films = new Map<string, Movie>();
      for (const film of results.flatMap((result) => result.data ?? [])) {
        if (!films.has(film.id)) films.set(film.id, film);
      }
      return {
        films: [...films.values()],
        isPending: groups.isPending || rounds.isPending || results.some((result) => result.isPending),
        error: groups.error ?? rounds.error ?? results.find((result) => result.error)?.error ?? null,
        refetch: () => {
          void groups.refetch();
          void rounds.refetch();
          for (const result of results) void result.refetch();
        },
      };
    },
  });
}
