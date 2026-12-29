import path from 'node:path';

export interface Config {
  host: string;
  port: number;
  /** Database, artwork and temporary video. Never inside the media folders. */
  dataDir: string;
  /** Folders to scan for films and shows. New films are filed into the first one. */
  mediaDirs: string[];
  /** What people call the first of those, when its path means nothing to them. */
  mediaName: string | null;
  /** Where the first of those also appears inside `places`, so that it is not added twice. */
  mediaAlsoAt: string | null;
  /** The only places an admin can add more folders from, in the app's settings. */
  places: { name: string; path: string }[];
  /** Folder watched for new files, or null when the Inbox is switched off. */
  inboxDir: string | null;
  /** The built web app, served to browsers when the folder exists. */
  webDir: string;
  /** Overrides the TMDB token saved in the app's settings. */
  tmdbToken: string | null;
  tmdbUrl: string;
  tmdbImageUrl: string;
  /** Overrides the DoesTheDogDie.com key saved in the app's settings. */
  warningsKey: string | null;
  warningsUrl: string;
  ffmpeg: string;
  ffprobe: string;
  videoEncoder: 'auto' | 'software' | 'vaapi';
  vaapiDevice: string;
  /** Set when a proxy on this machine, such as Tailscale Serve, passes requests on. */
  trustProxy: boolean;
  scanIntervalMinutes: number;
  /** GitHub's description of the newest TV app, or null to never look for one. */
  tvAppReleaseUrl: string | null;
  /** Where update.sh leaves its notes, or null when the server does not update by itself. */
  updatesDir: string | null;
  /** Only needed to read releases from a private repository. */
  githubToken: string | null;
  /** How long an Inbox file must stay unchanged before it counts as fully copied. */
  inboxSettleSeconds: number;
  logLevel: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const text = (name: string): string | null => env[name]?.trim() || null;
  const number = (name: string, fallback: number): number => {
    const value = text(name);
    if (value === null) return fallback;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${name} must be a number, not "${value}"`);
    return parsed;
  };
  const videoEncoder = text('VIDEO_ENCODER') ?? 'auto';
  if (videoEncoder !== 'auto' && videoEncoder !== 'software' && videoEncoder !== 'vaapi') {
    throw new Error(`VIDEO_ENCODER must be auto, software or vaapi, not "${videoEncoder}"`);
  }
  const inbox = text('INBOX_DIR');
  const tvAppReleaseUrl =
    text('TV_APP_RELEASE_URL') ?? 'https://api.github.com/repos/DavidJCottrell/ghini-streamy/releases/latest';

  return {
    host: text('HOST') ?? '0.0.0.0',
    port: number('PORT', 8787),
    dataDir: path.resolve(text('DATA_DIR') ?? 'data'),
    mediaDirs: (text('MEDIA_DIRS') ?? '')
      .split(',')
      .map((dir) => dir.trim())
      .filter(Boolean)
      .map((dir) => path.resolve(dir)),
    mediaName: text('MEDIA_NAME'),
    mediaAlsoAt: text('MEDIA_ALSO_AT'),
    places: (text('MEDIA_PLACES') ?? '')
      .split(',')
      .filter((place) => place.trim())
      .map((place) => {
        const [name, folder] = place.split('=').map((part) => part.trim());
        if (!name || !folder)
          throw new Error(`MEDIA_PLACES must look like "Videos=/home/me/Videos", not "${place}"`);
        return { name, path: path.resolve(folder) };
      }),
    inboxDir: inbox && path.resolve(inbox),
    webDir: path.resolve(text('WEB_DIR') ?? '../web/dist'),
    tmdbToken: text('TMDB_TOKEN'),
    tmdbUrl: text('TMDB_URL') ?? 'https://api.themoviedb.org/3',
    tmdbImageUrl: text('TMDB_IMAGE_URL') ?? 'https://image.tmdb.org/t/p',
    warningsKey: text('DTDD_KEY'),
    warningsUrl: text('DTDD_URL') ?? 'https://www.doesthedogdie.com/api/v3',
    ffmpeg: text('FFMPEG_PATH') ?? 'ffmpeg',
    ffprobe: text('FFPROBE_PATH') ?? 'ffprobe',
    videoEncoder,
    vaapiDevice: text('VAAPI_DEVICE') ?? '/dev/dri/renderD128',
    trustProxy: text('TRUST_PROXY') === 'true',
    scanIntervalMinutes: number('SCAN_INTERVAL_MINUTES', 15),
    tvAppReleaseUrl: tvAppReleaseUrl === 'off' ? null : tvAppReleaseUrl,
    updatesDir: text('UPDATES_DIR'),
    githubToken: text('GITHUB_TOKEN'),
    inboxSettleSeconds: number('INBOX_SETTLE_SECONDS', 30),
    logLevel: text('LOG_LEVEL') ?? 'info',
  };
}
