import type { Dirent } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { isExtra, SUBTITLE_EXTENSIONS, VIDEO_EXTENSIONS } from '../media/names.js';
import type { SideSubtitle } from '../media/probe.js';
import { errorText } from '../util.js';

export interface FoundFile {
  path: string;
  /** The path inside the media folder, which is what the name is guessed from. */
  relative: string;
  size: number;
  modifiedMs: number;
  sideSubtitles: SideSubtitle[];
}

export interface WalkResult {
  files: FoundFile[];
  problems: { path: string; message: string }[];
  /** False when some folder could not be read, so a file not being found proves nothing. */
  complete: boolean;
}

export const SYSTEM_FOLDERS =
  /^(\.|\$RECYCLE\.BIN$|System Volume Information$|lost\+found$|@eaDir$|#recycle$)/i;
const DISC_FOLDERS = /^(BDMV|VIDEO_TS)$/i;
const SUBTITLE_FOLDERS = /^(subs?|subtitles?)$/i;

/** Lists the videos under a folder without changing anything. */
export async function walk(root: string, skip: string[] = []): Promise<WalkResult> {
  const result: WalkResult = { files: [], problems: [], complete: true };
  await visit(root);
  result.files.sort((a, b) => a.path.localeCompare(b.path));
  return result;

  async function visit(folder: string): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await readdir(folder, { withFileTypes: true });
    } catch (error) {
      result.problems.push({ path: folder, message: errorText(error) });
      result.complete = false;
      return;
    }
    const names = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
    const videos = names.filter(
      (name) => !name.startsWith('.') && VIDEO_EXTENSIONS.has(path.extname(name).toLowerCase()),
    );
    let subtitles: string[] | null = null;

    for (const name of videos) {
      const file = path.join(folder, name);
      const relative = path.relative(root, file);
      if (isExtra(relative)) continue;
      subtitles ??= await subtitleFiles(folder, entries);
      try {
        const { size, mtimeMs } = await stat(file);
        result.files.push({
          path: file,
          relative,
          size,
          modifiedMs: Math.round(mtimeMs),
          sideSubtitles: matchSubtitles(name, subtitles, videos.length === 1),
        });
      } catch (error) {
        result.problems.push({ path: file, message: errorText(error) });
        result.complete = false;
      }
    }

    for (const entry of entries) {
      const child = path.join(folder, entry.name);
      if (!entry.isDirectory() || SYSTEM_FOLDERS.test(entry.name) || skip.includes(child)) continue;
      if (DISC_FOLDERS.test(entry.name)) {
        result.problems.push({
          path: child,
          message: 'This is a copied disc rather than a video file. Convert it to MKV to use it here.',
        });
        continue;
      }
      await visit(child);
    }
  }
}

async function subtitleFiles(folder: string, entries: Dirent[]): Promise<string[]> {
  const found = entries.filter((entry) => entry.isFile()).map((entry) => path.join(folder, entry.name));
  for (const entry of entries) {
    if (!entry.isDirectory() || !SUBTITLE_FOLDERS.test(entry.name)) continue;
    const inner = await readdir(path.join(folder, entry.name)).catch(() => []);
    found.push(...inner.map((name) => path.join(folder, entry.name, name)));
  }
  return found.filter((file) => SUBTITLE_EXTENSIONS.has(path.extname(file).toLowerCase())).sort();
}

const LANGUAGE_WORDS: Record<string, string> = {
  english: 'en',
  french: 'fr',
  spanish: 'es',
  german: 'de',
  italian: 'it',
  portuguese: 'pt',
  dutch: 'nl',
};

/** Pairs "Film.en.srt" with "Film.mkv". A lone video also gets whatever subtitles are beside it. */
export function matchSubtitles(video: string, subtitles: string[], onlyVideo: boolean): SideSubtitle[] {
  const videoName = path.parse(video).name.toLowerCase();
  return subtitles.flatMap((file) => {
    const name = path.parse(file).name.toLowerCase();
    const belongs = name === videoName || name.startsWith(`${videoName}.`);
    if (!belongs && !onlyVideo) return [];
    const words = (belongs ? name.slice(videoName.length) : name).split(/[^a-z]+/).filter(Boolean);
    const word = words.find((candidate) => candidate in LANGUAGE_WORDS);
    // Two or three letters at the end, such as "en" or "eng", are a language code.
    const code = words.filter(
      (candidate) => /^[a-z]{2,3}$/.test(candidate) && !/^(sdh|cc|hi)$/.test(candidate),
    );
    const language = word ? LANGUAGE_WORDS[word]! : belongs ? (code.at(-1) ?? null) : null;
    return [{ path: file, language, forced: words.includes('forced') }];
  });
}
