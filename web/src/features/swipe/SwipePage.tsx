import { useQuery } from '@tanstack/react-query';
import { roundsQuery } from '../../api/queries';
import { ErrorNotice, Loading } from '../../ui/feedback';
import { Deck } from './Deck';
import { NewRoundPage } from './NewRoundPage';
import { currentRound } from './rounds';

/** Goes straight to the films when a round is open, and otherwise offers to start one. */
export function SwipePage() {
  const rounds = useQuery(roundsQuery);
  if (rounds.isPending) return <Loading />;
  if (rounds.error) return <ErrorNotice error={rounds.error} onRetry={() => void rounds.refetch()} />;

  const round = currentRound(rounds.data);
  return round ? <Deck key={round.id} roundId={round.id} /> : <NewRoundPage />;
}
