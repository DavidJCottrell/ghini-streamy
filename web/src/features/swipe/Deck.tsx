import { useQuery } from '@tanstack/react-query';
import { type CSSProperties, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { roundQuery } from '../../api/queries';
import type { SwipeCard } from '../../api/types';
import { links } from '../../app/links';
import { plural } from '../../lib/format';
import { metaLine } from '../../lib/titles';
import { Empty, ErrorNotice, Loading } from '../../ui/feedback';
import { CheckIcon, CrossIcon, UndoIcon } from '../../ui/icons';
import { FULL_SCREEN, Picture } from '../../ui/Picture';
import { CardWarnings, useWarningsAhead } from '../warnings/CardWarnings';
import { useDrag } from './useDrag';
import { useSwipeDeck } from './useSwipeDeck';

const LEAVE_MS = 260;

/** How bright the picture is while being dragged: up to turn the lights up, down to turn them down. */
export function brightness(offset: number): number {
  return Math.max(0.12, Math.min(1.25, 1 + (offset > 0 ? offset / 500 : offset / 200)));
}

export function Deck({ roundId }: { roundId: string }) {
  const deck = useSwipeDeck(roundId);
  const round = useQuery(roundQuery(roundId));
  const [leaving, setLeaving] = useState<boolean | null>(null);
  const [top, under] = deck.cards;
  useWarningsAhead(deck.cards);

  const decide = (like: boolean) => {
    if (!top || leaving !== null) return;
    setLeaving(like);
    // The film leaves first, then the one beneath takes its place.
    window.setTimeout(() => {
      deck.swipe(top, like);
      setLeaving(null);
    }, LEAVE_MS);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest('input, select, dialog')) return;
      if (event.key === 'ArrowLeft') decide(false);
      if (event.key === 'ArrowRight') decide(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (deck.error) return <ErrorNotice error={deck.error} onRetry={deck.retry} />;
  if (deck.done) {
    return (
      <Empty title="That’s every film">
        <p>You have been through the whole pile.</p>
        <Link className="button button-main" to={links.together}>
          See the matches
        </Link>
        {deck.undo && (
          <button type="button" className="button" onClick={deck.undo}>
            Undo the last one
          </button>
        )}
      </Empty>
    );
  }
  if (!top) return <Loading />;

  return (
    <div className="deck">
      <h1 className="visually-hidden">Swipe together</h1>
      {under && (
        <div key={under.id} className="deck-card deck-card-under" aria-hidden="true">
          <CardFace card={under} />
        </div>
      )}
      <TopCard key={top.id} card={top} leaving={leaving} onDecide={decide} />
      <div className="deck-top">
        <span>
          <Link className="deck-group" to={links.chooseGroup} aria-label="Change who the matches go to">
            {round.data?.group?.name ?? 'Swipe together'}
          </Link>
        </span>
        {deck.undo && (
          <button type="button" className="round-link" aria-label="Undo" onClick={deck.undo}>
            <UndoIcon />
          </button>
        )}
        <Link className="button button-small" to={links.together}>
          {plural(round.data?.matchCount ?? 0, 'match', 'matches')}
        </Link>
      </div>
      <div className="deck-buttons">
        <button type="button" className="button button-over-art" onClick={() => decide(false)}>
          <CrossIcon />
          Lights down
        </button>
        <button type="button" className="button button-main" onClick={() => decide(true)}>
          <CheckIcon />
          Lights up
        </button>
      </div>
    </div>
  );
}

interface TopCardProps {
  card: SwipeCard;
  leaving: boolean | null;
  onDecide: (like: boolean) => void;
}

function TopCard({ card, leaving, onDecide }: TopCardProps) {
  const [open, setOpen] = useState(false);
  const drag = useDrag(
    (direction) => onDecide(direction === 'right'),
    () => setOpen((current) => !current),
  );
  const { offset } = drag;
  const style: CSSProperties =
    leaving === null
      ? {
          transform: `translateX(${offset}px) rotate(${offset / 22}deg)`,
          filter: `brightness(${brightness(offset)})`,
        }
      : {
          transform: `translateX(${leaving ? 120 : -120}%) rotate(${leaving ? 12 : -12}deg)`,
          filter: `brightness(${leaving ? 1.25 : 0.12})`,
        };
  return (
    <div className={`deck-card ${drag.dragging ? 'dragging' : ''}`} style={style} {...drag.handlers}>
      <CardFace card={card} open={open} />
    </div>
  );
}

function CardFace({ card, open = false }: { card: SwipeCard; open?: boolean }) {
  return (
    <>
      <Picture wide={card.backdrop} poster={card.poster} sizes={FULL_SCREEN} eager />
      <div className="fade deck-text">
        <h2 className="title">{card.title}</h2>
        <p className="secondary">{metaLine(card)}</p>
        <CardWarnings id={card.id} />
        {card.overview && <p className={`overview ${open ? '' : 'clamp'}`}>{card.overview}</p>}
      </div>
    </>
  );
}
