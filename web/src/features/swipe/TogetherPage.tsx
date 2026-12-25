import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { client, unwrap } from '../../api/client';
import { keys, roundsQuery } from '../../api/queries';
import type { SwipeRound } from '../../api/types';
import { links } from '../../app/links';
import { useMe } from '../../app/me';
import { metaLine } from '../../lib/titles';
import { ErrorNotice, errorMessage, Loading } from '../../ui/feedback';
import { Picture } from '../../ui/Picture';
import { currentRound, useAllMatches } from './rounds';

/** Every film both people said yes to, and how the current round is going. */
export function TogetherPage() {
  const matches = useAllMatches();
  const rounds = useQuery(roundsQuery);
  const round = currentRound(rounds.data ?? []);

  if (matches.error) return <ErrorNotice error={matches.error} onRetry={matches.refetch} />;
  if (matches.isPending) return <Loading />;
  return (
    <div className="page together">
      <h1 className="title">Together</h1>
      {matches.films.length === 0 && <p>Films you both swipe right on appear here.</p>}
      <div className="strips">
        {matches.films.map((film) => (
          <Link key={film.id} className="strip" to={links.film(film.id)}>
            <Picture wide={film.backdrop} poster={film.poster} sizes="(min-width: 800px) 50vw, 100vw" />
            <span className="fade">
              <span className="strip-name">{film.title}</span>
              <span className="secondary">{metaLine(film)}</span>
            </span>
          </Link>
        ))}
      </div>
      {round ? (
        <CurrentRound round={round} />
      ) : (
        <Link className="button button-main" to={links.newRound}>
          Start swiping
        </Link>
      )}
    </div>
  );
}

function CurrentRound({ round }: { round: SwipeRound }) {
  const me = useMe();
  const queryClient = useQueryClient();
  const end = useMutation({
    mutationFn: () =>
      unwrap(client.POST('/api/v1/swipe/rounds/{id}/close', { params: { path: { id: round.id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.swipe }),
  });
  return (
    <section className="round">
      <h2>This round</h2>
      <dl className="facts">
        {round.participants.map(({ user, votedCount, finished }) => (
          <div key={user.id}>
            <dt>{user.id === me.id ? 'You' : user.displayName}</dt>
            <dd>{finished ? 'Finished' : `${votedCount} of ${round.cardCount} films`}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className="button" disabled={end.isPending} onClick={() => end.mutate()}>
        End this round
      </button>
      <p className="secondary">It ends for everyone, and the matches are kept.</p>
      {end.error && <p role="alert">{errorMessage(end.error)}</p>}
    </section>
  );
}
