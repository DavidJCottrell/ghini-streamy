import { useQuery } from '@tanstack/react-query';
import { type CSSProperties, type PointerEvent, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { episodeQuery, movieQuery, warningMarksQuery } from '../../api/queries';
import type { EpisodeDetail, MovieDetail } from '../../api/types';
import { links, titleLink } from '../../app/links';
import { useGoBack } from '../../app/useGoBack';
import { episodeCode } from '../../lib/format';
import { ErrorNotice, Loading } from '../../ui/feedback';
import { Controls } from './Controls';
import { NextUp } from './NextUp';
import { Subtitles } from './Subtitles';
import { leaveVideoFullscreen, toggleFullscreen } from './screen';
import { useMediaSession } from './useMediaSession';
import { usePlayer } from './usePlayer';
import { type PlayerActions, usePlayerKeys } from './usePlayerKeys';
import { useVideo } from './useVideo';
import { useWarningNotice, WarningNotice } from './warnings';

const HIDE_AFTER_MS = 3000;

export function PlayerPage() {
  const { kind, id = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const isFilm = kind === 'film';
  const film = useQuery({ ...movieQuery(id), enabled: isFilm });
  const episode = useQuery({ ...episodeQuery(id), enabled: !isFilm });
  const details = isFilm ? film : episode;
  const item: MovieDetail | EpisodeDetail | undefined = details.data;

  const container = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const view = useVideo(video);
  const player = usePlayer(video, { id, files: item?.files, fromStart: params.get('from') === 'start' });
  const warnings = useQuery(warningMarksQuery(id)).data;
  // Not before the film is where it will start from, or its first minutes would be announced.
  const noticed = useWarningNotice(view.time, player.loading ? [] : (warnings?.marks ?? []));
  const [menuOpen, setMenuOpen] = useState(false);
  const [endedId, setEndedId] = useState<string | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const { shown, wake, hide } = useAutoHide(!view.paused && !menuOpen && !scrubbing);

  const nextId = item?.kind === 'episode' ? item.nextEpisodeId : null;
  const title = !item ? '' : item.kind === 'movie' ? item.title : item.showTitle;
  const subtitle = item?.kind === 'episode' ? `${episodeCode(item)} · ${item.title}` : '';

  const goBack = useGoBack(item ? titleLink(item) : links.watch);
  const playNext = () => {
    if (nextId) navigate(links.playEpisode(nextId), { replace: true });
  };

  const actions: PlayerActions = {
    togglePlay: () => {
      const element = video.current;
      if (!element) return;
      if (element.paused) void element.play().catch(() => {});
      else element.pause();
      wake();
    },
    skip: (seconds) => {
      const element = video.current;
      const duration = player.playback?.durationSeconds;
      if (!element || !duration) return;
      element.currentTime = Math.min(duration, Math.max(0, element.currentTime + seconds));
      wake();
    },
    toggleMute: () => {
      if (video.current) video.current.muted = !video.current.muted;
      wake();
    },
    toggleFullscreen: () => {
      if (container.current && video.current) {
        void toggleFullscreen(container.current, video.current).catch(() => {});
      }
    },
  };
  usePlayerKeys(actions);
  useMediaSession(
    item
      ? {
          title,
          subtitle,
          art: item.kind === 'movie' ? item.poster : item.showPoster,
          skip: actions.skip,
        }
      : null,
  );

  /** A click plays or pauses, as on any laptop. A tap shows or hides the controls, as on any phone. */
  const onSurface = (event: PointerEvent) => {
    if (menuOpen) setMenuOpen(false);
    else if (event.pointerType === 'mouse') actions.togglePlay();
    else if (shown) hide();
    else wake();
  };

  const error = details.error ?? player.error;
  const ended = endedId === id;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: moving the mouse only brings the controls back
    <div
      ref={container}
      className={`player ${shown || error ? '' : 'player-quiet'}`}
      onPointerMove={(event) => event.pointerType === 'mouse' && wake()}
      onFocus={wake}
    >
      <title>{title ? `${title} · GhiniStreamy` : 'GhiniStreamy'}</title>
      <div className="player-surface" onPointerUp={onSurface}>
        <div className="player-picture" style={{ '--shape': view.shape } as CSSProperties}>
          {/* biome-ignore lint/a11y/useMediaCaption: subtitles are added when chosen, by <Subtitles> */}
          <video
            ref={video}
            playsInline
            preload="auto"
            onPlay={() => setEndedId(null)}
            onEnded={() => {
              // What comes next is ours to show, which an iPhone's own full-screen player would cover.
              if (video.current) leaveVideoFullscreen(video.current);
              if (nextId) setEndedId(id);
              else goBack();
            }}
          />
          {player.drawnSubtitle && <Subtitles video={video} track={player.drawnSubtitle} />}
        </div>
      </div>
      {!error && !ended && (player.loading || (view.waiting && !view.paused)) && <Loading />}
      {error ? (
        <div className="player-error">
          <ErrorNotice
            error={error}
            onRetry={() => (details.error ? void details.refetch() : player.retry())}
          />
          <button type="button" className="button" onClick={goBack}>
            Go back
          </button>
        </div>
      ) : ended && nextId ? (
        <NextUp id={nextId} onPlay={playNext} onCancel={goBack} />
      ) : (
        <Controls
          title={title}
          subtitle={subtitle}
          video={video}
          view={view}
          player={player}
          actions={actions}
          onBack={goBack}
          onNext={nextId ? playNext : null}
          menuOpen={menuOpen}
          onMenu={setMenuOpen}
          onScrub={setScrubbing}
          warnings={warnings}
        />
      )}
      {!error && !ended && <WarningNotice marks={noticed} time={view.time} />}
    </div>
  );
}

/** Whether to show the controls: always when `active` is false, and otherwise for a moment after `wake`. */
function useAutoHide(active: boolean) {
  const [awake, setAwake] = useState(true);
  const timer = useRef<number | undefined>(undefined);

  const hide = () => {
    window.clearTimeout(timer.current);
    setAwake(false);
  };
  const wake = () => {
    window.clearTimeout(timer.current);
    setAwake(true);
    timer.current = window.setTimeout(() => setAwake(false), HIDE_AFTER_MS);
  };

  // Playing has just started, or a menu has just closed: give the controls their moment, then hide them.
  useEffect(() => {
    if (!active) return;
    setAwake(true);
    timer.current = window.setTimeout(() => setAwake(false), HIDE_AFTER_MS);
    return () => window.clearTimeout(timer.current);
  }, [active]);

  return { shown: !active || awake, wake, hide };
}
