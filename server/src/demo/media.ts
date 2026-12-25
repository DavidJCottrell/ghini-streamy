import { existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Config } from '../config.js';
import { eachLimit, run } from '../util.js';
import { type DemoFilm, type DemoShow, FILMS, SHOWS } from './catalogue.js';

/** Different formats on purpose, so each way of playing a file gets used. */
const FORMATS = {
  // Plays as it is nearly everywhere.
  simple: { extension: 'mp4', video: h264(), audio: ['-c:a', 'aac'] },
  // Needs repackaging in browsers.
  mkv: { extension: 'mkv', video: h264(), audio: ['-c:a', 'ac3'] },
  // Needs repackaging and new audio almost everywhere.
  dts: { extension: 'mkv', video: h264(), audio: ['-c:a', 'dca', '-strict', '-2', '-ac', '6'] },
  // Needs converting on an ordinary screen.
  hdr: {
    extension: 'mkv',
    video: [
      ...['-vf', 'scale=3840:2160,format=yuv420p10le', '-c:v', 'libx265', '-preset', 'ultrafast'],
      ...[
        '-x265-params',
        'log-level=error:keyint=48:hdr10=1:repeat-headers=1:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc',
      ],
      ...['-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc'],
    ],
    audio: ['-c:a', 'eac3', '-ac', '6'],
  },
  // An old file that needs converting in every browser.
  old: { extension: 'avi', video: ['-c:v', 'mpeg4', '-q:v', '5'], audio: ['-c:a', 'mp3'] },
} satisfies Record<string, { extension: string; video: string[]; audio: string[] }>;

function h264(): string[] {
  return ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '72', '-bf', '2'];
}

const FILM_FORMATS: Record<number, keyof typeof FORMATS> = { 102: 'hdr', 104: 'dts', 105: 'old' };

/** Makes the demo's films, shows and posters. Skips anything already made. */
export async function makeDemoMedia(config: Config, pictures: string): Promise<void> {
  const [library] = config.mediaDirs;
  const inbox = config.inboxDir;
  if (!library || !inbox) throw new Error('The demo needs a library and an Inbox');
  const jobs: (() => Promise<void>)[] = [];

  const video = (
    folder: string,
    name: string,
    label: string,
    seconds: number,
    format: keyof typeof FORMATS,
  ) => jobs.push(() => makeVideo(config, folder, name, label, seconds, format));

  for (const film of FILMS) {
    const name = `${film.title} (${film.year})`;
    const format = FILM_FORMATS[film.id] ?? (film.id % 2 ? 'simple' : 'mkv');
    video(path.join(library, 'Movies', name), name, name, format === 'hdr' ? 24 : 120, format);
  }
  for (const show of SHOWS) {
    show.seasons.forEach((episodes, season) => {
      episodes.forEach((title, index) => {
        const code = `S${pad(season + 1)}E${pad(index + 1)}`;
        const folder = path.join(library, 'TV Shows', show.title, `Season ${pad(season + 1)}`);
        video(
          folder,
          `${show.title} - ${code}`,
          `${show.title} ${code}\n${title}`,
          60,
          index % 2 ? 'mkv' : 'simple',
        );
      });
    });
  }
  // One of each that cannot be identified, to fill the "needs checking" list.
  video(path.join(library, 'Movies'), 'holiday video final v2', 'Holiday video', 30, 'simple');
  video(inbox, 'midnight.cartographr.2023.720p', 'Mystery file', 30, 'mkv');

  for (const item of [...FILMS, ...SHOWS]) {
    jobs.push(() => makePicture(config, item, path.join(pictures, `poster${item.id}.jpg`), 780, 1170));
    jobs.push(() => makePicture(config, item, path.join(pictures, `backdrop${item.id}.jpg`), 1280, 720));
  }
  await mkdir(pictures, { recursive: true });
  await eachLimit(jobs, 4, (job) => job());
}

const pad = (value: number): string => String(value).padStart(2, '0');

async function makeVideo(
  config: Config,
  folder: string,
  name: string,
  label: string,
  seconds: number,
  format: keyof typeof FORMATS,
): Promise<void> {
  const { extension, video, audio } = FORMATS[format];
  const target = path.join(folder, `${name}.${extension}`);
  if (existsSync(target)) return;
  await mkdir(folder, { recursive: true });

  const work = `${target}.work`;
  await mkdir(work, { recursive: true });
  try {
    const subtitles = ['en', 'fr'].map((language) => path.join(work, `${language}.srt`));
    await writeFile(subtitles[0]!, demoSubtitles(seconds, `${label.split('\n')[0]}: line`));
    await writeFile(subtitles[1]!, demoSubtitles(seconds, 'Sous-titres français, ligne'));
    const withSubtitles = extension !== 'avi';
    const made = path.join(work, `video.${extension}`);
    await run(config.ffmpeg, [
      ...[
        '-v',
        'error',
        '-nostdin',
        '-f',
        'lavfi',
        '-i',
        `testsrc2=size=640x360:rate=24:duration=${seconds}`,
      ],
      ...['-f', 'lavfi', '-i', `sine=frequency=330:beep_factor=4:duration=${seconds}`],
      ...(withSubtitles ? subtitles.flatMap((file) => ['-i', file]) : []),
      ...['-map', '0:v', '-map', '1:a', ...video, ...audio],
      ...(withSubtitles
        ? [
            ...['-map', '2:s', '-map', '3:s', '-c:s', extension === 'mp4' ? 'mov_text' : 'srt'],
            ...['-metadata:s:s:0', 'language=eng', '-metadata:s:s:1', 'language=fre'],
          ]
        : []),
      ...['-metadata:s:a:0', 'language=eng', '-shortest', made],
    ]);
    await rename(made, target);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

function demoSubtitles(seconds: number, text: string): string {
  const time = (value: number) => `00:${pad(Math.floor(value / 60))}:${pad(value % 60)},000`;
  return Array.from({ length: Math.floor(seconds / 5) }, (_, index) => {
    const start = index * 5;
    return `${index + 1}\n${time(start + 1)} --> ${time(start + 4)}\n${text} ${index + 1}\n`;
  }).join('\n');
}

async function makePicture(
  config: Config,
  item: DemoFilm | DemoShow,
  target: string,
  width: number,
  height: number,
): Promise<void> {
  if (existsSync(target)) return;
  const [from, to] = item.colors;
  const lines = item.title.split(' ').reduce<string[]>((all, word) => {
    const last = all.at(-1);
    if (last && `${last} ${word}`.length <= 13) all[all.length - 1] = `${last} ${word}`;
    else all.push(word);
    return all;
  }, []);
  const size = Math.round(width / 9);
  const background = `gradients=size=${width}x${height}:c0=${from}:c1=${to}:x0=0:y0=0:x1=${width}:y1=${height}:duration=1:speed=0.00001`;
  const draw = (filters: string[]) =>
    run(config.ffmpeg, [
      ...['-v', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i', background],
      ...['-vf', filters.join(','), '-frames:v', '1', '-q:v', '3', target],
    ]);
  const horizon = 'drawbox=x=0:y=ih*0.72:w=iw:h=ih*0.28:color=black@0.25:t=fill';
  // Backdrops have no title, like real ones.
  const words =
    width > height
      ? []
      : lines.map(
          (line, index) =>
            `drawtext=text='${line}':fontcolor=white:fontsize=${size}:x=(w-tw)/2:y=h*0.3+${Math.round(index * size * 1.2)}`,
        );
  // Some copies of FFmpeg cannot draw text. A plain picture is good enough there.
  await draw([horizon, ...words]).catch(() => draw([horizon]));
}
