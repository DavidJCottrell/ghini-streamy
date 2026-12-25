import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { showQuery } from '../api/queries';
import type { Episode, Movie, Show } from '../api/types';
import { links, playLink } from '../app/links';
import { episodeCode } from '../lib/format';
import { inProgress } from '../lib/titles';
import { PlayIcon } from './icons';

/** The main button for anything that can be watched. A show plays whichever episode is next. */
export function PlayButton({ item }: { item: Movie | Show | Episode }) {
  if (item.kind === 'show') return <PlayShowButton show={item} />;
  return (
    <Link className="button button-main" to={playLink(item)}>
      <PlayIcon />
      {inProgress(item.watchState) ? 'Resume' : 'Play'}
    </Link>
  );
}

function PlayShowButton({ show }: { show: Show }) {
  const { data } = useQuery(showQuery(show.id));
  const next = data?.nextEpisode;
  if (!next) {
    return (
      <Link className="button button-main" to={links.show(show.id)}>
        See episodes
      </Link>
    );
  }
  return (
    <Link className="button button-main" to={links.playEpisode(next.id)}>
      <PlayIcon />
      {inProgress(next.watchState) ? 'Resume' : 'Play'} {episodeCode(next)}
    </Link>
  );
}
