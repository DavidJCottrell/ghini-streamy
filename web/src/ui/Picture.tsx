import { type CSSProperties, useState } from 'react';
import type { Artwork } from '../api/types';

interface Props {
  /** Landscape artwork, which is what the design is built around. */
  wide: Artwork | null;
  /** Stands in, cropped, when there is no landscape picture. */
  poster?: Artwork | null;
  /** Written on the picture when there is no artwork at all. Leave out where the title is already beside it. */
  name?: string;
  /** How wide it appears, as an `<img sizes>` value. */
  sizes: string;
  eager?: boolean;
}

/** Artwork that fills whatever contains it. With none, it is a dark wall with a light on it. */
export function Picture({ wide, poster = null, name, sizes, eager = false }: Props) {
  const [broken, setBroken] = useState<string[]>([]);
  const usable = (art: Artwork | null) => (art && !broken.includes(art.medium) ? art : null);

  const landscape = usable(wide);
  const art = landscape ?? usable(poster);
  if (!art) {
    return (
      <span className="picture picture-none" aria-hidden="true">
        {name}
      </span>
    );
  }
  const [small, medium, large] = landscape ? [300, 780, 1280] : [342, 500, 780];
  return (
    <img
      key={art.medium}
      className={`picture ${landscape ? '' : 'picture-poster'}`}
      src={art.medium}
      srcSet={`${art.small} ${small}w, ${art.medium} ${medium}w, ${art.large} ${large}w`}
      sizes={sizes}
      alt=""
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      onError={() => setBroken((current) => [...current, art.medium])}
    />
  );
}

/** For a picture filling the screen. On an upright phone the height decides, so it is wider than the screen. */
export const FULL_SCREEN = '(max-aspect-ratio: 1/1) 178vh, 100vw';

export function ProgressLine({ percent }: { percent: number }) {
  return (
    <span className="progress" style={{ '--done': `${percent}%` } as CSSProperties}>
      <span className="visually-hidden">{percent}% watched</span>
    </span>
  );
}
