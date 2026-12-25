import { Link } from 'react-router';
import type { Episode } from '../api/types';
import { titleLink } from '../app/links';
import { episodeCode } from '../lib/format';
import { inProgress, isWatched, type Title } from '../lib/titles';
import { CheckIcon } from './icons';
import { Picture, ProgressLine } from './Picture';

const SIZES = '(min-width: 800px) 320px, 50vw';

interface Props<T> {
  items: T[];
  /** With `onPick`, choosing one calls it instead of opening the title's page. */
  onPick?: (item: T) => void;
  pickedId?: string;
}

export function Thumbnails<T extends Title | Episode>({ items, onPick, pickedId }: Props<T>) {
  return (
    <div className="thumbnails">
      {items.map((item) =>
        onPick ? (
          <button
            key={item.id}
            type="button"
            className="thumbnail"
            aria-pressed={item.id === pickedId}
            onClick={() => onPick(item)}
          >
            <Face item={item} />
          </button>
        ) : (
          <Link key={item.id} className="thumbnail" to={titleLink(item)}>
            <Face item={item} />
          </Link>
        ),
      )}
    </div>
  );
}

function Face({ item }: { item: Title | Episode }) {
  const episode = item.kind === 'episode';
  const name = episode ? item.showTitle : item.title;
  const progress = item.kind === 'show' ? null : inProgress(item.watchState);
  return (
    <>
      <span className="thumbnail-picture">
        <Picture
          wide={episode ? (item.still ?? item.showBackdrop) : item.backdrop}
          poster={episode ? item.showPoster : item.poster}
          name={name}
          sizes={SIZES}
        />
        {progress && <ProgressLine percent={progress.percent} />}
        {isWatched(item) && (
          <span className="watched-mark">
            <CheckIcon />
            <span className="visually-hidden">Watched</span>
          </span>
        )}
      </span>
      <span className="thumbnail-name">
        {name}
        {episode && <span className="secondary"> {episodeCode(item)}</span>}
      </span>
    </>
  );
}
