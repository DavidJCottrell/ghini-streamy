import { type RefObject, useState } from 'react';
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
}

/** Everything drawn on top of the video. Only this file and `player.css` decide how the player looks. */
export function Controls(props: Props) {
  const { title, subtitle, video, view, player, actions, onBack, onNext, menuOpen, onMenu } = props;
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
        <Timeline time={view.time} buffered={view.buffered} duration={duration} onSeek={seek} />
        <div className="controls-buttons">
          <Volume video={video} view={view} onToggle={actions.toggleMute} />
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
  onSeek: (seconds: number) => void;
}

function Timeline({ time, buffered, duration, onSeek }: TimelineProps) {
  // While dragging, the handle follows the finger and the film waits until it is let go.
  const [dragged, setDragged] = useState<number | null>(null);
  const shown = dragged ?? time;
  const percent = (seconds: number) =>
    duration > 0 ? `${Math.min(100, (seconds / duration) * 100)}%` : '0%';
  const letGo = () => {
    if (dragged !== null) onSeek(dragged);
    setDragged(null);
  };

  return (
    <div className="timeline">
      <div className="timeline-bar">
        <span className="timeline-buffered" style={{ width: percent(buffered) }} />
        <span className="timeline-played" style={{ width: percent(shown) }} />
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
          onPointerUp={letGo}
          onPointerCancel={() => setDragged(null)}
          onKeyUp={letGo}
          onBlur={letGo}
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

/** The slider is hidden on phones by the stylesheet, because iPhones only allow their own buttons to set it. */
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
