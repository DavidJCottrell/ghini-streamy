import { type QueryClient, useQueries, useQuery } from '@tanstack/react-query';
import { keys, matchesQuery, roundsQuery } from '../../api/queries';
import type { Movie, SwipeRound } from '../../api/types';

/** Older rounds than this are left out of the list of matches. */
const ROUNDS_REMEMBERED = 20;

/** The round to swipe in: the newest one still open. */
export const currentRound = (rounds: SwipeRound[]): SwipeRound | undefined =>
  rounds.find((round) => round.status === 'open');

/** Puts a round the server has just sent everywhere it is shown. */
export function storeRound(queryClient: QueryClient, round: SwipeRound): void {
  queryClient.setQueryData(keys.round(round.id), round);
  queryClient.setQueryData(roundsQuery.queryKey, (rounds) =>
    rounds?.map((known) => (known.id === round.id ? round : known)),
  );
}

/** Every film matched on, across all recent rounds, newest round first. */
export function useAllMatches() {
  const rounds = useQuery(roundsQuery);
  const withMatches = (rounds.data ?? []).filter((round) => round.matchCount > 0).slice(0, ROUNDS_REMEMBERED);
  return useQueries({
    queries: withMatches.map((round) => matchesQuery(round.id)),
    combine: (results) => {
      const films = new Map<string, Movie>();
      for (const film of results.flatMap((result) => result.data ?? [])) {
        if (!films.has(film.id)) films.set(film.id, film);
      }
      return {
        films: [...films.values()],
        isPending: rounds.isPending || results.some((result) => result.isPending),
        error: rounds.error ?? results.find((result) => result.error)?.error ?? null,
        refetch: () => {
          void rounds.refetch();
          for (const result of results) void result.refetch();
        },
      };
    },
  });
}
