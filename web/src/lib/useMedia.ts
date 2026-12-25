import { useSyncExternalStore } from 'react';

/** Whether a media query matches, kept up to date as the window changes. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
  );
}

/** The same width as in the stylesheets. */
export const useIsWide = () => useMedia('(min-width: 800px)');
