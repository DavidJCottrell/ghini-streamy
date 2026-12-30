/** Safari's extras, which are not in the standard types. */
interface SafariVideo extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
  webkitShowPlaybackTargetPicker?: () => void;
}

/** iPads before iPadOS 16.4 only know the older names. */
interface OlderDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
}
interface OlderElement extends HTMLElement {
  webkitRequestFullscreen?: () => void;
}

export async function toggleFullscreen(container: OlderElement, video: SafariVideo): Promise<void> {
  const page: OlderDocument = document;
  if (page.fullscreenElement) await page.exitFullscreen();
  else if (page.webkitFullscreenElement) page.webkitExitFullscreen?.();
  else if (container.requestFullscreen) await container.requestFullscreen();
  else if (container.webkitRequestFullscreen) container.webkitRequestFullscreen();
  // An iPhone only allows the video itself to go full screen, with its own controls.
  else video.webkitEnterFullscreen?.();
}

/** Closes an iPhone's own full-screen player, if that is what is showing. */
export function leaveVideoFullscreen(video: SafariVideo): void {
  if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen?.();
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
