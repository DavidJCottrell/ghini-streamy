import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { links } from '../../app/links';
import { metaLine } from '../../lib/titles';
import { PlayIcon } from '../../ui/icons';
import { FULL_SCREEN, Picture } from '../../ui/Picture';
import { dismissMatch, type MatchNews, useMatchNews } from './matchAnnouncer';

/** The two halves of the picture meet. Appears on any screen but the player, for everyone in the round. */
export function MatchScreen() {
  const news = useMatchNews();
  return news ? <Match key={`${news.roundId}/${news.movie.id}`} movie={news.movie} /> : null;
}

function Match({ movie }: { movie: MatchNews['movie'] }) {
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="match"
      aria-labelledby="match-title"
      onCancel={(event) => {
        event.preventDefault();
        dismissMatch();
      }}
    >
      {['left', 'right'].map((side) => (
        <div key={side} className={`match-half match-${side}`}>
          <Picture wide={movie.backdrop} poster={movie.poster} sizes={FULL_SCREEN} eager />
        </div>
      ))}
      <div className="fade match-text">
        <p>You both want to watch</p>
        <h1 id="match-title" className="title">
          {movie.title}
        </h1>
        <p className="secondary">{metaLine(movie)}</p>
        <button
          type="button"
          className="button button-main"
          onClick={() => {
            dismissMatch();
            navigate(links.playFilm(movie.id));
          }}
        >
          <PlayIcon />
          Watch it now
        </button>
        <button type="button" className="button" onClick={dismissMatch}>
          Keep swiping
        </button>
      </div>
    </dialog>
  );
}
