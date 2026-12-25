import { useQueryClient } from '@tanstack/react-query';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { keys } from '../../api/queries';
import type { MediaFile } from '../../api/types';
import { readStored, writeStored } from '../../lib/storage';
import { askBrowser, detectCapabilities, type QualityChoice, qualities } from './capabilities';
import { PlayerSession, type PlayRequest, type SessionState } from './playerSession';
import { playerServer } from './server';
import { attachSource } from './source';
import {
  automaticSubtitles,
  initialTracks,
  needsNewStream,
  readPreferences,
  savePreferences,
} from './tracks';

const NOT_STARTED: SessionState = { playback: null, loading: true, error: null };

interface Item {
  id: string;
  /** Undefined until the details have loaded. Playing starts when they have. */
  files: MediaFile[] | undefined;
  fromStart: boolean;
}

/**
 * Plays an item in the given video element, and changes track and quality. The same element is used for
 * one episode after another, because a phone only lets video start by itself in one it has already played.
 */
export function usePlayer(video: RefObject<HTMLVideoElement | null>, item: Item) {
  const queryClient = useQueryClient();
  const session = useRef<PlayerSession | null>(null);
  const [state, setState] = useState(NOT_STARTED);
  const [quality, setQuality] = useState<QualityChoice>(() => readStored('quality', 'original'));
  // Undefined until someone chooses, and null for "no subtitles".
  const [chosenSubtitle, setChosenSubtitle] = useState<string | null | undefined>();

  const { id } = item;
  const ready = item.files !== undefined;
  const latest = useRef(item);
  latest.current = item;

  useEffect(() => {
    const element = video.current;
    if (!element || !ready) return;
    const browser = askBrowser(element);
    const current = new PlayerSession(
      element,
      id,
      playerServer,
      (target, playback, options) =>
        attachSource(target, playback, { ...options, nativeHls: browser.nativeHls }),
      setState,
    );
    session.current = current;
    setState(NOT_STARTED);
    setChosenSubtitle(undefined);
    void current.play({
      ...initialTracks(latest.current.files ?? [], readPreferences()),
      ...(latest.current.fromStart && { startSeconds: 0 }),
      capabilities: capabilitiesFor(element, readStored('quality', 'original')),
    });
    return () => {
      session.current = null;
      void current.close().then(() => queryClient.invalidateQueries({ queryKey: keys.library }));
    };
  }, [video, id, ready, queryClient]);

  const { playback } = state;
  const subtitleId = !playback
    ? null
    : chosenSubtitle === undefined
      ? automaticSubtitles(playback, readPreferences())
      : chosenSubtitle;
  const subtitle = playback?.subtitleTracks.find((track) => track.id === subtitleId) ?? null;

  const swap = (change: Partial<PlayRequest>) => {
    if (!playback || !video.current) return;
    void session.current?.play(
      {
        fileId: playback.fileId,
        audioTrackId: playback.audioTrackId ?? undefined,
        subtitleTrackId: subtitle?.id,
        capabilities: capabilitiesFor(video.current, quality),
        ...change,
      },
      { paused: video.current.paused },
    );
  };

  return {
    ...state,
    quality,
    subtitle,
    /** The subtitles for the app to draw. Null when there are none, or they are part of the picture. */
    drawnSubtitle: playback?.subtitleDelivery !== 'burned-in' && subtitle?.url ? subtitle : null,
    retry: () => session.current?.retry(),
    selectAudio: (trackId: string) => {
      const track = playback?.audioTracks.find((candidate) => candidate.id === trackId);
      if (track?.language) savePreferences({ audioLanguage: track.language });
      swap({ audioTrackId: trackId });
    },
    selectSubtitle: (trackId: string | null) => {
      if (!playback) return;
      const track = playback.subtitleTracks.find((candidate) => candidate.id === trackId) ?? null;
      if (!track || track.language) savePreferences({ subtitleLanguage: track?.language ?? null });
      setChosenSubtitle(track?.id ?? null);
      if (needsNewStream(playback, track)) swap({ subtitleTrackId: track?.id });
    },
    selectQuality: (choice: QualityChoice) => {
      setQuality(choice);
      writeStored('quality', choice);
      if (video.current) swap({ capabilities: capabilitiesFor(video.current, choice) });
    },
  };
}

export type Player = ReturnType<typeof usePlayer>;

function capabilitiesFor(video: HTMLVideoElement, choice: QualityChoice) {
  const limits = qualities.find(({ value }) => value === choice)?.limits;
  return { ...detectCapabilities(askBrowser(video)), ...limits };
}
