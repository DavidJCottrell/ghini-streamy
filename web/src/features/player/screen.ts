/** Safari's extras, which are not in the standard types. */
interface SafariVideo extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
  webkitShowPlaybackTargetPicker?: () => void;
}

export async function toggleFullscreen(container: HTMLElement, video: SafariVideo): Promise<void> {
  if (document.fullscreenElement) await document.exitFullscreen();
  else if (container.requestFullscreen) await container.requestFullscreen();
  // An iPhone only allows the video itself to go full screen, with its own controls.
  else video.webkitEnterFullscreen?.();
}

export const canPictureInPicture = (): boolean => document.pictureInPictureEnabled === true;

export async function togglePictureInPicture(video: HTMLVideoElement): Promise<void> {
  if (document.pictureInPictureElement) await document.exitPictureInPicture();
  else await video.requestPictureInPicture();
}

export const canAirPlay = (): boolean => 'WebKitPlaybackTargetAvailabilityEvent' in window;

export function showAirPlay(video: SafariVideo): void {
  video.webkitShowPlaybackTargetPicker?.();
}
