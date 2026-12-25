import { type RefObject, useEffect, useRef, useState } from 'react';
import type { Playback } from '../../api/types';

type SubtitleTrack = Playback['subtitleTracks'][number];

interface Props {
  video: RefObject<HTMLVideoElement | null>;
  track: SubtitleTrack;
}

/**
 * Draws text subtitles over the video, so they look the same everywhere and can be styled.
 * An iPhone's own full-screen player cannot show anything of ours, so there it draws them itself.
 */
export function Subtitles({ video, track }: Props) {
  const lines = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');

  useEffect(() => {
    const player = video.current;
    if (!player || !track.url) return;
    setStatus('loading');

    const element = document.createElement('track');
    element.kind = 'subtitles';
    element.label = track.label;
    element.srclang = track.language ?? 'und';
    element.src = track.url;
    player.append(element);

    const textTrack = element.track;
    // "hidden" loads the file and follows the video, but leaves the drawing to us.
    textTrack.mode = 'hidden';
    const draw = () => {
      const cues = [...(textTrack.activeCues ?? [])] as VTTCue[];
      lines.current?.replaceChildren(
        ...cues.map((cue) => {
          const line = document.createElement('p');
          line.append(cue.getCueAsHTML());
          return line;
        }),
      );
    };
    const ready = () => {
      setStatus('ready');
      draw();
    };
    const fail = () => setStatus('failed');
    const enterNative = () => {
      textTrack.mode = 'showing';
    };
    const leaveNative = () => {
      textTrack.mode = 'hidden';
    };
    // Safari also lists the subtitles inside an HLS stream, and may turn one on by itself.
    const quietOthers = () => {
      for (const other of player.textTracks) if (other !== textTrack) other.mode = 'disabled';
    };

    quietOthers();
    textTrack.addEventListener('cuechange', draw);
    element.addEventListener('load', ready);
    element.addEventListener('error', fail);
    player.addEventListener('webkitbeginfullscreen', enterNative);
    player.addEventListener('webkitendfullscreen', leaveNative);
    player.textTracks.addEventListener('addtrack', quietOthers);
    return () => {
      textTrack.removeEventListener('cuechange', draw);
      player.removeEventListener('webkitbeginfullscreen', enterNative);
      player.removeEventListener('webkitendfullscreen', leaveNative);
      player.textTracks.removeEventListener('addtrack', quietOthers);
      textTrack.mode = 'disabled';
      element.remove();
      lines.current?.replaceChildren();
    };
  }, [video, track.url, track.label, track.language]);

  return (
    <div className="subtitles">
      <div ref={lines} />
      {status === 'loading' && <p className="subtitles-status">Fetching subtitles…</p>}
      {status === 'failed' && <p className="subtitles-status">Those subtitles could not be loaded.</p>}
    </div>
  );
}
