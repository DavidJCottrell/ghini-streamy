import { type RefObject, useEffect, useRef, useState } from 'react';
import type { Playback } from '../../api/types';

type SubtitleTrack = Playback['subtitleTracks'][number];

interface Props {
  video: RefObject<HTMLVideoElement | null>;
  track: SubtitleTrack;
}

/** Safari's way of saying where the video is being shown. */
interface SafariVideo extends HTMLVideoElement {
  webkitDisplayingFullscreen?: boolean;
  webkitPresentationMode?: 'inline' | 'fullscreen' | 'picture-in-picture';
}

/**
 * Draws text subtitles over the video, so they look the same everywhere and can be styled.
 * Picture in picture and an iPhone's own full-screen player cannot show anything of ours, so there the browser
 * draws them itself.
 */
export function Subtitles({ video, track }: Props) {
  const lines = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');

  useEffect(() => {
    const player: SafariVideo | null = video.current;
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
    const presentationChanged = () => {
      if (player.webkitPresentationMode === 'inline') leaveNative();
      else enterNative();
    };
    // Safari also lists the subtitles inside an HLS stream, and may turn one on by itself.
    const quietOthers = () => {
      // In the browser's own player the choice is the viewer's, made from its own menu.
      if (textTrack.mode === 'showing') return;
      for (const other of player.textTracks) {
        if (other !== textTrack && other.mode !== 'disabled') other.mode = 'disabled';
      }
    };

    quietOthers();
    textTrack.addEventListener('cuechange', draw);
    element.addEventListener('load', ready);
    element.addEventListener('error', fail);
    player.addEventListener('webkitbeginfullscreen', enterNative);
    player.addEventListener('webkitendfullscreen', leaveNative);
    player.addEventListener('enterpictureinpicture', enterNative);
    player.addEventListener('leavepictureinpicture', leaveNative);
    player.addEventListener('webkitpresentationmodechanged', presentationChanged);
    player.textTracks.addEventListener('addtrack', quietOthers);
    player.textTracks.addEventListener('change', quietOthers);
    // The subtitles can also be changed while the video is already somewhere else.
    if (
      player.webkitDisplayingFullscreen ||
      player.webkitPresentationMode === 'picture-in-picture' ||
      document.pictureInPictureElement === player
    ) {
      enterNative();
    }
    return () => {
      textTrack.removeEventListener('cuechange', draw);
      player.removeEventListener('webkitbeginfullscreen', enterNative);
      player.removeEventListener('webkitendfullscreen', leaveNative);
      player.removeEventListener('enterpictureinpicture', enterNative);
      player.removeEventListener('leavepictureinpicture', leaveNative);
      player.removeEventListener('webkitpresentationmodechanged', presentationChanged);
      player.textTracks.removeEventListener('addtrack', quietOthers);
      player.textTracks.removeEventListener('change', quietOthers);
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
