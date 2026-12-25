import { useEffect, useRef } from 'react';
import type { Artwork } from '../../api/types';

interface Details {
  title: string;
  subtitle: string;
  art: Artwork | null;
  skip: (seconds: number) => void;
}

/** Puts the title and controls on a phone's lock screen, and makes headphone buttons work. */
export function useMediaSession(details: Details | null): void {
  const skip = useRef(details?.skip);
  skip.current = details?.skip;
  const title = details?.title;
  const subtitle = details?.subtitle;
  const image = details?.art?.medium;

  useEffect(() => {
    if (!('mediaSession' in navigator) || title === undefined) return;
    const { mediaSession } = navigator;
    mediaSession.metadata = new MediaMetadata({
      title,
      artist: subtitle,
      artwork: image ? [{ src: image }] : [],
    });
    mediaSession.setActionHandler('seekbackward', () => skip.current?.(-10));
    mediaSession.setActionHandler('seekforward', () => skip.current?.(10));
    return () => {
      mediaSession.metadata = null;
      mediaSession.setActionHandler('seekbackward', null);
      mediaSession.setActionHandler('seekforward', null);
    };
  }, [title, subtitle, image]);
}
