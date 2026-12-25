import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { episodeQuery } from '../../api/queries';
import { episodeCode } from '../../lib/format';
import { FULL_SCREEN, Picture } from '../../ui/Picture';

const COUNTDOWN_SECONDS = 10;

interface Props {
  id: string;
  onPlay: () => void;
  onCancel: () => void;
}

/** Shown when an episode finishes. Starts the next one by itself unless stopped. */
export function NextUp({ id, onPlay, onCancel }: Props) {
  const { data: episode } = useQuery(episodeQuery(id));
  const [left, setLeft] = useState(COUNTDOWN_SECONDS);
  const play = useRef(onPlay);
  play.current = onPlay;

  useEffect(() => {
    if (left <= 0) {
      play.current();
      return;
    }
    const timer = window.setTimeout(() => setLeft(left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left]);

  return (
    <div className="next-up">
      <Picture
        wide={episode ? (episode.still ?? episode.showBackdrop) : null}
        poster={episode?.showPoster}
        sizes={FULL_SCREEN}
        eager
      />
      <div className="fade next-up-text">
        <p>Next episode in {left}</p>
        <h1 className="title">{episode?.title ?? 'Next episode'}</h1>
        {episode && <p className="secondary">{episodeCode(episode)}</p>}
        <button type="button" className="button button-main" onClick={onPlay}>
          Play now
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Stop here
        </button>
      </div>
    </div>
  );
}
