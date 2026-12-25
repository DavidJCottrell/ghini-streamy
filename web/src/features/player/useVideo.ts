import { type RefObject, useEffect, useState } from 'react';

export interface VideoState {
  paused: boolean;
  /** Waiting for more video to arrive. */
  waiting: boolean;
  time: number;
  buffered: number;
  volume: number;
  muted: boolean;
  /** Width divided by height. */
  shape: number;
}

const initial: VideoState = {
  paused: true,
  waiting: true,
  time: 0,
  buffered: 0,
  volume: 1,
  muted: false,
  shape: 16 / 9,
};

const events = [
  'play',
  'pause',
  'playing',
  'waiting',
  'seeking',
  'seeked',
  'canplay',
  'timeupdate',
  'progress',
  'volumechange',
  'emptied',
  'resize',
];

/** The parts of the video element's state that the controls show. */
export function useVideo(ref: RefObject<HTMLVideoElement | null>): VideoState {
  const [state, setState] = useState(initial);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const read = () => {
      setState({
        paused: video.paused,
        waiting: video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA,
        time: video.currentTime,
        buffered: bufferedUntil(video),
        volume: video.volume,
        muted: video.muted,
        shape: video.videoHeight > 0 ? video.videoWidth / video.videoHeight : initial.shape,
      });
    };
    read();
    for (const event of events) video.addEventListener(event, read);
    return () => {
      for (const event of events) video.removeEventListener(event, read);
    };
  }, [ref]);

  return state;
}

function bufferedUntil(video: HTMLVideoElement): number {
  const { buffered, currentTime } = video;
  for (let i = 0; i < buffered.length; i++) {
    if (buffered.start(i) <= currentTime + 0.5 && buffered.end(i) >= currentTime) return buffered.end(i);
  }
  return currentTime;
}
