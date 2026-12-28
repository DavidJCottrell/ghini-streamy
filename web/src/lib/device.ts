/** Whether this is an iPhone or iPad. An iPad calls itself a Mac, but no Mac has a touch screen. */
export const isIos = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

/** Whether the app was opened from the home screen, without Safari's own buttons around it. */
export const isOnHomeScreen = (): boolean => window.matchMedia('(display-mode: standalone)').matches;
