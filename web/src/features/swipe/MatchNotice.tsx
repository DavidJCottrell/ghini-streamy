import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { links } from '../../app/links';
import { Picture } from '../../ui/Picture';
import { dismissMatch, type MatchNews, useMatchNews } from './matchAnnouncer';

export const SHOWN_MS = 5000;

/**
 * A small note that goes away by itself, so nobody has to stop swiping. Appears on any screen but the player,
 * for everyone in the round. Every match is also kept on the Together tab.
 */
export function MatchNotice() {
  const news = useMatchNews();
  // The empty box stays on the page, because screen readers only read out changes to one they already know.
  return (
    <div className="match" role="status">
      {news && <Match key={`${news.roundId}/${news.movie.id}`} movie={news.movie} people={news.people} />}
    </div>
  );
}

function Match({ movie, people = 2 }: Pick<MatchNews, 'movie' | 'people'>) {
  const [pointedAt, setPointedAt] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = pointedAt || focused;

  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(dismissMatch, SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [held]);

  return (
    <Link
      className="match-notice"
      to={links.film(movie.id)}
      draggable={false}
      onClick={dismissMatch}
      onPointerEnter={() => setPointedAt(true)}
      onPointerLeave={() => setPointedAt(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <span className="match-picture">
        {['left', 'right'].map((side) => (
          <span key={side} className={`match-half match-${side}`}>
            <Picture wide={movie.backdrop} poster={movie.poster} sizes="86px" eager />
          </span>
        ))}
      </span>
      <span className="match-text">
        <span className="match-lead">
          {people > 2 ? 'Everyone' : 'You both'} want{people > 2 ? 's' : ''} to watch
        </span>{' '}
        <span className="match-name">{movie.title}</span>
      </span>
    </Link>
  );
}
