import type { ReactNode } from 'react';
import type { MovieDetail, ShowDetail } from '../../api/types';
import { isWatched, metaLine } from '../../lib/titles';
import { errorMessage } from '../../ui/feedback';
import { FULL_SCREEN, Picture } from '../../ui/Picture';
import { PlayButton } from '../../ui/PlayButton';
import { FavoriteButton } from '../favorites/FavoriteButton';
import { TitleWarnings } from '../warnings/TitleWarnings';
import { useSetWatched } from './useSetWatched';

const CAST_SHOWN = 6;

interface Props {
  title: MovieDetail | ShowDetail;
  /** Under the main button, such as how much is left. */
  note?: ReactNode;
  /** After the description. */
  children: ReactNode;
}

/** What a film's page and a show's page have in common. */
export function TitleView({ title, note, children }: Props) {
  const setWatched = useSetWatched();
  const watched = isWatched(title);
  const credits = [
    title.directors.length > 0 &&
      `${title.kind === 'movie' ? 'Directed' : 'Created'} by ${title.directors.join(' and ')}.`,
    title.cast.length > 0 &&
      `With ${title.cast
        .slice(0, CAST_SHOWN)
        .map((person) => person.name)
        .join(', ')}.`,
  ].filter(Boolean);
  const extra = [
    title.rating && `Rated ${title.rating.toFixed(1)} out of 10`,
    title.kind === 'movie' && [title.quality?.resolution, title.quality?.hdr].filter(Boolean).join(' '),
  ].filter(Boolean);

  return (
    <article className="title-page">
      <title>{`${title.title} · GhiniStreamy`}</title>
      <div className="title-picture">
        <Picture wide={title.backdrop} poster={title.poster} sizes={FULL_SCREEN} eager />
        <div className="fade">
          <h1 className="title">{title.title}</h1>
        </div>
      </div>
      <div className="title-body">
        <p className="secondary">{metaLine(title)}</p>
        <PlayButton item={title} />
        {note}
        <FavoriteButton title={title} />
        <TitleWarnings id={title.id} kind={title.kind} />
        {title.overview && <p className="overview">{title.overview}</p>}
        {!title.matched && (
          <p className="secondary">
            This one could not be identified, so its details are a guess from the file name.
          </p>
        )}
        {credits.length > 0 && <p className="secondary">{credits.join(' ')}</p>}
        {extra.length > 0 && <p className="secondary">{extra.join(' · ')}</p>}
        {children}
        <button
          type="button"
          className="text-button"
          disabled={setWatched.isPending}
          onClick={() => setWatched.mutate({ id: title.id, watched: !watched })}
        >
          {watched ? 'Mark as not watched' : 'Mark as watched'}
        </button>
        {setWatched.error && <p role="alert">{errorMessage(setWatched.error)}</p>}
      </div>
    </article>
  );
}
