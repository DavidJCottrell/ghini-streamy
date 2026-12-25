import type { Movie } from '../../api/types';
import { ErrorNotice, Loading } from '../../ui/feedback';
import { Thumbnails } from '../../ui/Thumbnails';
import { useAllMatches } from './rounds';

interface Props {
  onPick: (film: Movie) => void;
  pickedId: string;
}

/** The "You both liked" tab on a laptop. */
export function MatchesGrid({ onPick, pickedId }: Props) {
  const matches = useAllMatches();
  if (matches.error) return <ErrorNotice error={matches.error} onRetry={matches.refetch} />;
  if (matches.isPending) return <Loading />;
  if (matches.films.length === 0) return <p>Films you both swipe right on appear here.</p>;
  return <Thumbnails items={matches.films} onPick={onPick} pickedId={pickedId} />;
}
