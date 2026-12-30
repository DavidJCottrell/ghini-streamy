import { type PointerEvent, type RefObject, useEffect, useRef, useState } from 'react';
import type { WarningMark, WarningMarks } from '../../api/types';
import { isIos } from '../../lib/device';
import { clock } from '../../lib/format';
import {
  AirPlayIcon,
  BackIcon,
  ForwardIcon,
  FullscreenIcon,
  MutedIcon,
  PauseIcon,
  PipIcon,
  PlayIcon,
  RewindIcon,
  VolumeIcon,
} from '../../ui/icons';
import { type QualityChoice, qualities } from './capabilities';
import { canAirPlay, canPictureInPicture, showAirPlay, togglePictureInPicture } from './screen';
import type { Player } from './usePlayer';
import type { PlayerActions } from './usePlayerKeys';
import type { VideoState } from './useVideo';
import { TimelineMarks, WarningKey } from './warnings';

interface Props {
  title: string;
  subtitle: string;
  video: RefObject<HTMLVideoElement | null>;
  view: VideoState;
  player: Player;
  actions: PlayerActions;
  onBack: () => void;
  onNext: (() => void) | null;
  menuOpen: boolean;
  onMenu: (open: boolean) => void;
  /** While the timeline is being dragged, so that the controls do not fade from under the finger. */
  onScrub: (scrubbing: boolean) => void;
  warnings: WarningMarks | undefined;
}

/** Everything drawn on top of the video. Only this file and `player.css` decide how the player looks. */
export function Controls(props: Props) {
  const {
    title,
    subtitle,
    video,
    view,
    player,
    actions,
    onBack,
    onNext,
    menuOpen,
    onMenu,
    onScrub,
    warnings,
  } = props;
  const duration = player.playback?.durationSeconds ?? 0;
  const seek = (seconds: number) => {
    if (video.current) video.current.currentTime = seconds;
  };

  return (
    <div className="controls">
      <div className="controls-top">
        <button type="button" className="icon-button" aria-label="Back" onClick={onBack}>
          <BackIcon />
        </button>
        <div className="controls-title">
          <h1>{title}</h1>
          {subtitle && <p className="secondary">{subtitle}</p>}
        </div>
        {canAirPlay() && (
          <button
            type="button"
            className="icon-button"
            aria-label="AirPlay"
            onClick={() => video.current && showAirPlay(video.current)}
          >
            <AirPlayIcon />
          </button>
        )}
      </div>

      <div className="controls-bottom">
        <WarningKey warnings={warnings} />
        <Timeline
          marks={warnings?.marks ?? []}
          time={view.time}
          buffered={view.buffered}
          duration={duration}
          onSeek={seek}
          onScrub={onScrub}
        />
        <div className="controls-buttons">
          {/* An iPhone or iPad only lets its own buttons change the volume. */}
          {!isIos() && <Volume video={video} view={view} onToggle={actions.toggleMute} />}
          <div className="transport">
            <button
              type="button"
              className="icon-button"
              aria-label="Back 10 seconds"
              onClick={() => actions.skip(-10)}
            >
              <RewindIcon />
            </button>
            <button
              type="button"
              className="icon-button play"
              aria-label={view.paused ? 'Play' : 'Pause'}
              onClick={actions.togglePlay}
            >
              {view.paused ? <PlayIcon /> : <PauseIcon />}
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Forward 10 seconds"
              onClick={() => actions.skip(10)}
            >
              <ForwardIcon />
            </button>
          </div>
          <div className="controls-extras">
            <button
              type="button"
              className="text-button"
              aria-expanded={menuOpen}
              onClick={() => onMenu(!menuOpen)}
            >
              Subtitles and sound
            </button>
            {onNext && (
              <button type="button" className="text-button" onClick={onNext}>
                Next episode
              </button>
            )}
            {canPictureInPicture() && (
              <button
                type="button"
                className="icon-button"
                aria-label="Picture in picture"
                onClick={() => video.current && void togglePictureInPicture(video.current).catch(() => {})}
              >
                <PipIcon />
              </button>
            )}
            <button
              type="button"
              className="icon-button"
              aria-label="Full screen"
              onClick={actions.toggleFullscreen}
            >
              <FullscreenIcon />
            </button>
          </div>
        </div>
      </div>

      {menuOpen && <TrackMenu player={player} />}
    </div>
  );
}

interface TimelineProps {
  time: number;
  buffered: number;
  duration: number;
  marks: WarningMark[];
  onSeek: (seconds: number) => void;
  onScrub: (scrubbing: boolean) => void;
}

function Timeline({ time, buffered, duration, marks, onSeek, onScrub }: TimelineProps) {
  // While dragging, the handle follows the finger and the film waits until it is let go.
  const [dragged, setDragged] = useState<number | null>(null);
  const shown = dragged ?? time;
  const percent = (seconds: number) =>
    duration > 0 ? `${Math.min(100, (seconds / duration) * 100)}%` : '0%';
  const letGo = () => {
    if (dragged !== null) onSeek(dragged);
    setDragged(null);
  };

  // Fingers and mice are followed here and not left to the slider, because an iPhone only moves a slider
  // that is dragged by its handle. The slider is still there for the keyboard and screen readers.
  const [held, setHeld] = useState(false);
  const scrub = useRef(onScrub);
  scrub.current = onScrub;
  useEffect(() => {
    if (!held) return;
    scrub.current(true);
    return () => scrub.current(false);
  }, [held]);

  const secondsAt = (event: PointerEvent<HTMLDivElement>) => {
    const { left, width } = event.currentTarget.parentElement!.getBoundingClientRect();
    const part = width > 0 ? (event.clientX - left) / width : 0;
    return Math.floor(Math.min(1, Math.max(0, part)) * duration);
  };
  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (duration === 0 || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setHeld(true);
    setDragged(secondsAt(event));
  };
  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (!held) return;
    setHeld(false);
    onSeek(secondsAt(event));
    setDragged(null);
  };

  return (
    <div className="timeline">
      <div className="timeline-bar">
        <span className="timeline-buffered" style={{ width: percent(buffered) }} />
        <span className="timeline-played" style={{ width: percent(shown) }} />
        <TimelineMarks marks={marks} duration={duration} />
        <span className="timeline-handle" style={{ left: percent(shown) }} />
        <input
          type="range"
          aria-label="Position"
          aria-valuetext={`${clock(shown)} of ${clock(duration)}`}
          min={0}
          max={Math.max(1, Math.floor(duration))}
          step={1}
          value={Math.floor(shown)}
          disabled={duration === 0}
          onChange={(event) => setDragged(Number(event.target.value))}
          onKeyUp={letGo}
          onBlur={letGo}
        />
        <div
          className="timeline-touch"
          onPointerDown={press}
          onPointerMove={(event) => held && setDragged(secondsAt(event))}
          onPointerUp={release}
          onPointerCancel={() => {
            setHeld(false);
            setDragged(null);
          }}
        />
      </div>
      <div className="timeline-times">
        <span>{clock(shown)}</span>
        <span>−{clock(duration - shown)}</span>
      </div>
    </div>
  );
}

interface VolumeProps {
  video: RefObject<HTMLVideoElement | null>;
  view: VideoState;
  onToggle: () => void;
}

/** The stylesheet hides the slider on other touch screens too. */
function Volume({ video, view, onToggle }: VolumeProps) {
  const silent = view.muted || view.volume === 0;
  return (
    <div className="volume" data-own-keys>
      <button
        type="button"
        className="icon-button"
        aria-label={silent ? 'Unmute' : 'Mute'}
        onClick={onToggle}
      >
        {silent ? <MutedIcon /> : <VolumeIcon />}
      </button>
      <input
        type="range"
        aria-label="Volume"
        min={0}
        max={1}
        step={0.05}
        value={silent ? 0 : view.volume}
        onChange={(event) => {
          if (!video.current) return;
          video.current.volume = Number(event.target.value);
          video.current.muted = false;
        }}
      />
    </div>
  );
}

function TrackMenu({ player }: { player: Player }) {
  const { playback } = player;
  if (!playback) return null;
  return (
    <div className="track-menu">
      <label>
        <span>Subtitles</span>
        <select
          value={player.subtitle?.id ?? ''}
          disabled={player.loading}
          onChange={(event) => player.selectSubtitle(event.target.value || null)}
        >
          <option value="">Off</option>
          {playback.subtitleTracks.map((track) => (
            <option key={track.id} value={track.id}>
              {track.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Sound</span>
        <select
          value={playback.audioTrackId ?? ''}
          disabled={player.loading || playback.audioTracks.length < 2}
          onChange={(event) => player.selectAudio(event.target.value)}
        >
          {playback.audioTracks.length === 0 && <option value="">None</option>}
          {playback.audioTracks.map((track) => (
            <option key={track.id} value={track.id}>
              {track.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Quality</span>
        <select
          value={player.quality}
          disabled={player.loading}
          onChange={(event) => player.selectQuality(event.target.value as QualityChoice)}
        >
          {qualities.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p className="secondary">
        {playback.method === 'direct'
          ? 'Playing the original file.'
          : `${playback.method === 'remux' ? 'Original picture, repackaged.' : 'Being converted.'} ${playback.reasons.join(' ')}`}
      </p>
    </div>
  );
}
