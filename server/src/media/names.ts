import path from 'node:path';
import type { Guess } from '../api/schemas.js';

export const VIDEO_EXTENSIONS = new Set(
  '.mkv .mp4 .m4v .mov .avi .webm .ts .m2ts .mts .mpg .mpeg .wmv .flv .ogv .vob .divx'.split(' '),
);
export const SUBTITLE_EXTENSIONS = new Set(['.srt', '.vtt', '.ass', '.ssa']);

const EXTRAS_FOLDER =
  /^(extras?|featurettes?|behind the scenes|deleted scenes|interviews?|trailers?|samples?|shorts|bonus)$/i;
const EXTRAS_FILE =
  /(^sample$|[-._ ]sample$|^sample[-._ ]|-(trailer|featurette|behindthescenes|deleted|interview)$)/i;

/** True for samples, trailers and bonus material, which should not appear as films. */
export function isExtra(relativePath: string): boolean {
  const parts = relativePath.split(/[\\/]/);
  const file = path.parse(parts.pop() ?? '').name;
  // A folder directly in the library could be a real title, such as the show "Extras".
  return EXTRAS_FILE.test(file) || parts.slice(1).some((part) => EXTRAS_FOLDER.test(part));
}

const SEASON_FOLDER = /^(?:season|series|s)[ ._-]*(\d{1,3})\b/i;
const SPECIALS_FOLDER = /^specials?$/i;
const GENERIC_FOLDER =
  /^(films?|movies?|tv|tv[ ._-]?shows?|shows?|series|television|videos?|media|inbox|new|downloads?)$/i;
const GENERIC_FILE = /^(movie|film|video|main|title[ _]?t?\d*|vts[ _]\d+[ _]\d+|\d{5})$/i;

const EPISODE_PATTERNS = [
  // S01E02, S01E02E03, S01E02-E03, S01E02-03, s01.e02
  /\bs(\d{1,3})[ ._-]*e(\d{1,4})((?:[ ._-]*e\d{1,4}|-\d{1,3}(?![\dp]))*)/i,
  // 1x02, 1x02-1x03
  /\b(\d{1,2})x(\d{2,3})((?:-(?:\d{1,2}x)?\d{2,3})*)\b/i,
  // Season 1 Episode 2
  /\bseason[ ._-]*(\d{1,3})[ ._-]*episode[ ._-]*(\d{1,4})()/i,
];
// Inside a season folder the season is known, so "02 - Name", "E02" and "Episode 2" are enough.
const EPISODE_IN_SEASON = /(?:^|\b(?:e|ep|episode)[ ._-]*)(\d{1,3})(?:\b|(?=[_-]))/i;

// Where a release name stops being the title.
const RELEASE_TAGS =
  /[ ([]+(?:\d{3,4}[pi]|4k|uhd|blu-?ray|bdrip|brrip|bdremux|web-?dl|web-?rip|webrip|hdtv|hdrip|dvd(?:rip|scr)?|dvd\d|remux|x26[45]|h ?26[45]|hevc|avc|xvid|divx|av1|10bit|hdr(?:10)?|dts|aac|ac3|ddp?\d|proper|repack|extended|unrated|remastered|theatrical|directors? cut|multi|internal|limited|imax|criterion|complete)\b.*$/i;

/** Works out what a file is from its name and folders. The path is relative to the media folder. */
export function guessFromPath(relativePath: string): Guess {
  const parts = relativePath.split(/[\\/]/);
  const name = path.parse(parts.pop() ?? '').name;
  const folders = parts.filter((folder) => !GENERIC_FOLDER.test(folder.trim()));

  return guessEpisode(name, folders) ?? guessMovie(name, folders);
}

function guessEpisode(name: string, folders: string[]): Guess | null {
  const parent = folders.at(-1) ?? '';
  const seasonFolder = SEASON_FOLDER.exec(parent.trim());
  const folderSeason = SPECIALS_FOLDER.test(parent.trim()) ? 0 : seasonFolder && Number(seasonFolder[1]);

  let season: number;
  let episodes: number[];
  let before: string;

  const match = EPISODE_PATTERNS.map((pattern) => pattern.exec(name)).find((found) => found !== null);
  if (match) {
    season = Number(match[1]);
    const first = Number(match[2]);
    const others = [...(match[3] ?? '').matchAll(/(?:\d{1,2}x)?(\d+)/gi)].map((found) => Number(found[1]));
    const last = others.at(-1) ?? first;
    // "E01-E03" means one to three. Anything odd is treated as separate numbers.
    episodes =
      last > first && last - first < 20 && /-/.test(match[3] ?? '')
        ? Array.from({ length: last - first + 1 }, (_, index) => first + index)
        : [...new Set([first, ...others])];
    before = name.slice(0, match.index);
  } else if (folderSeason !== null) {
    const short = EPISODE_IN_SEASON.exec(name);
    if (!short) return null;
    season = folderSeason;
    episodes = [Number(short[1])];
    before = '';
  } else {
    return null;
  }

  // The folder is usually tidier than the file name, so prefer it when there is one for the show.
  const showFolder = folderSeason !== null ? folders.at(-2) : undefined;
  const source = [showFolder, before, parent].find((text) => text && tidy(text)) ?? '';
  const withoutSeason = source.replace(/[ ._([-]+(?:season|series|s)[ ._-]*\d.*$/i, '');
  const { title, year } = splitYear(withoutSeason);
  if (!title) return null;
  return { kind: 'show', title, year, seasonNumber: season, episodeNumbers: episodes };
}

function guessMovie(name: string, folders: string[]): Guess {
  const fromFile = splitYear(name);
  const folder = folders.at(-1);
  const fromFolder = folder ? splitYear(folder) : null;
  // "The Matrix (1999)/movie.mkv" says more in its folder than in its file name.
  const useFolder =
    fromFolder?.title &&
    (GENERIC_FILE.test(name) || !fromFile.title || (fromFolder.year !== null && fromFile.year === null));
  const { title, year } = useFolder ? fromFolder : fromFile;
  return { kind: 'movie', title: title || name, year, seasonNumber: null, episodeNumbers: [] };
}

function splitYear(text: string): { title: string; year: number | null } {
  const spaced = text.replace(/[._]+/g, ' ').replace(/^\s*\[[^\]]*\]\s*/, '');
  const beforeTags = spaced.replace(RELEASE_TAGS, '');
  const newest = new Date().getFullYear() + 1;
  // The last year is the release year in names like "Blade Runner 2049 2017".
  const years = [...beforeTags.matchAll(/(?<![\d])((?:19|20)\d{2})(?!\d)/g)].filter(
    (match) => Number(match[1]) <= newest && tidy(beforeTags.slice(0, match.index)) !== '',
  );
  const bracketed = years.find((match) => /[([]/.test(beforeTags[match.index - 1] ?? ''));
  const chosen = bracketed ?? years.at(-1);
  if (!chosen) return { title: tidy(beforeTags), year: null };
  return { title: tidy(beforeTags.slice(0, chosen.index)), year: Number(chosen[1]) };
}

const tidy = (text: string): string =>
  text
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-([\]),]+|[\s\-([\],]+$/g, '')
    .trim();

/** Reduces a name to plain letters and digits, so small differences in spelling do not matter. */
export const normalise = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export const sortTitle = (title: string): string => normalise(title).replace(/^(the|a|an) (?=.)/, '');

/** Makes a title safe to use as a file or folder name on any system. */
export const safeFileName = (text: string): string =>
  text
    .replace(/\s*:\s*/g, ' - ')
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are not allowed in names
    .replace(/[<>"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/, '')
    .trim()
    .slice(0, 150) || 'Untitled';
