import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { client, unwrap } from '../../api/client';
import { groupsQuery, keys, roundsQuery } from '../../api/queries';
import type { SwipeRound } from '../../api/types';
import { links } from '../../app/links';
import { useMe } from '../../app/me';
import { metaLine } from '../../lib/titles';
import { Choice } from '../../ui/Choice';
import { ErrorNotice, errorMessage, Loading } from '../../ui/feedback';
import { Picture } from '../../ui/Picture';
import { currentRound, EARLIER, earlierRounds, useMatches } from './rounds';

/** Every film a group has matched on, and how its current round is going. */
export function TogetherPage() {
  const me = useMe();
  const groups = useQuery(groupsQuery);
  const rounds = useQuery(roundsQuery);
  const [picked, setPicked] = useState<string>();

  const tabs = [
    ...(groups.data?.groups ?? []),
    ...(earlierRounds(rounds.data ?? []).length > 0 ? [{ id: EARLIER, name: 'Earlier' }] : []),
  ];
  const wanted = picked ?? groups.data?.watching;
  const selected = tabs.find((tab) => tab.id === wanted) ?? tabs[0];
  const matches = useMatches(selected?.id);
  const round = selected && currentRound(rounds.data ?? [], selected.id, me.id);

  if (matches.error) return <ErrorNotice error={matches.error} onRetry={matches.refetch} />;
  if (matches.isPending) return <Loading />;
  const films = selected ? matches.films : [];
  return (
    <div className="page together">
      <h1 className="title">Together</h1>
      {tabs.length > 1 && (
        <fieldset className="choices">
          <legend className="visually-hidden">Which group</legend>
          {tabs.map((tab) => (
            <Choice
              key={tab.id}
              type="radio"
              label={tab.name}
              checked={tab.id === selected?.id}
              onChange={() => setPicked(tab.id)}
            />
          ))}
        </fieldset>
      )}
      {tabs.length === 1 && <p className="secondary">{selected?.name}</p>}
      {films.length === 0 && <p>Films everyone swipes right on appear here.</p>}
      <div className="strips">
        {films.map((film) => (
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
        <CurrentRound key={round.id} round={round} />
      ) : (
        selected?.id !== EARLIER && (
          <Link className="button button-main" to={selected ? links.swipeFor(selected.id) : links.swipe}>
            Start swiping
          </Link>
        )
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
