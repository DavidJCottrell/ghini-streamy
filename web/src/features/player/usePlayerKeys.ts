import { useEffect, useRef } from 'react';

export interface PlayerActions {
  togglePlay: () => void;
  skip: (seconds: number) => void;
  toggleMute: () => void;
  toggleFullscreen: () => void;
}

/** Keyboard shortcuts, the same as most video sites. */
export function usePlayerKeys(actions: PlayerActions): void {
  const latest = useRef(actions);
  latest.current = actions;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement;
      // Leave menus and the volume slider alone, and let a focused button have its own press.
      if (target.closest('select, [data-own-keys]')) return;
      if (event.key === ' ' && target.closest('button, a')) return;

      const { togglePlay, skip, toggleMute, toggleFullscreen } = latest.current;
      const action = {
        ' ': togglePlay,
        k: togglePlay,
        m: toggleMute,
        f: toggleFullscreen,
        ArrowLeft: () => skip(-10),
        ArrowRight: () => skip(10),
      }[event.key];
      if (!action) return;
      event.preventDefault();
      action();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
