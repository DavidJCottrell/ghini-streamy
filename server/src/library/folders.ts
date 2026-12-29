import type { Dirent } from 'node:fs';
import { readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { FolderListing } from '../api/schemas.js';
import type { Config } from '../config.js';
import type { Database } from '../db.js';
import { VIDEO_EXTENSIONS } from '../media/names.js';
import { AppError, notFound } from '../util.js';
import { SYSTEM_FOLDERS } from './walk.js';

const SETTING = 'media_folders';

export interface MediaFolder {
  path: string;
  name: string;
  /** False for the folders this server was set up with. */
  removable: boolean;
}

/**
 * The folders that hold films and shows: the ones this server was set up with, then any an admin has
 * added. Folders can only be added from inside the places in the config, whatever is asked for.
 */
export class MediaFolders {
  constructor(
    private readonly config: Config,
    private readonly db: Database,
  ) {}

  list(): MediaFolder[] {
    const { mediaDirs, mediaName } = this.config;
    return [
      ...mediaDirs.map((folder, index) => ({
        path: folder,
        name: (index === 0 && mediaName) || folder,
        removable: false,
      })),
      ...this.added().map((folder) => ({ path: folder, name: this.nameOf(folder), removable: true })),
    ];
  }

  /** Lists the folders inside one, or the places to start from. */
  async browse(folder?: string): Promise<FolderListing> {
    if (!folder) {
      const places = await Promise.all(
        this.config.places.map(async (place) => ((await isFolder(place.path)) ? [place] : [])),
      );
      return {
        path: null,
        name: null,
        parent: null,
        videoCount: 0,
        unavailable: null,
        folders: places.flat(),
      };
    }
    const place = await this.placeOf(folder);
    let entries: Dirent[];
    try {
      entries = await readdir(folder, { withFileTypes: true });
    } catch {
      throw new AppError(403, 'folder_closed', 'GhiniStreamy is not allowed to open that folder.');
    }
    return {
      path: folder,
      name: this.nameOf(folder),
      parent: folder === place.path ? null : path.dirname(folder),
      videoCount: entries.filter((entry) => entry.isFile() && isVideo(entry.name)).length,
      unavailable: this.whyNot(folder),
      folders: entries
        .filter((entry) => entry.isDirectory() && !SYSTEM_FOLDERS.test(entry.name))
        .map((entry) => ({ path: path.join(folder, entry.name), name: entry.name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })),
    };
  }

  async add(folder: string): Promise<void> {
    await this.placeOf(folder);
    const problem = this.whyNot(folder);
    if (problem) throw new AppError(409, 'already_included', problem);
    this.save([...this.added(), folder]);
  }

  /** Stops using a folder. The files stay where they are, and progress is kept in case it returns. */
  remove(folder: string): void {
    const added = this.added();
    if (!added.includes(folder)) throw notFound('That folder');
    this.save(added.filter((other) => other !== folder));
  }

  private whyNot(folder: string): string | null {
    const [main] = this.list();
    const { mediaAlsoAt } = this.config;
    const alias = main && mediaAlsoAt ? [{ ...main, path: mediaAlsoAt }] : [];
    for (const { path: used, name } of [...this.list(), ...alias]) {
      if (used === folder) return 'This folder is already in your library.';
      if (isInside(folder, used)) return `This is already included, because it is inside ${name}.`;
      if (isInside(used, folder)) return `${name} is inside this folder. Remove that one first.`;
    }
    return null;
  }

  /** Finds the place a folder belongs to. Links that lead anywhere else are refused. */
  private async placeOf(folder: string): Promise<{ path: string; name: string }> {
    const place = this.config.places.find(({ path: root }) => root === folder || isInside(folder, root));
    const tidy = path.resolve(folder) === folder;
    const hidden = place && path.relative(place.path, folder).split(path.sep).some(isHidden);
    if (!place || !tidy || hidden || !(await isFolder(folder))) throw notFound('That folder');
    const [root, actual] = await Promise.all([realpath(place.path), realpath(folder)]);
    if (actual !== path.join(root, path.relative(place.path, folder))) throw notFound('That folder');
    return place;
  }

  private nameOf(folder: string): string {
    const place = this.config.places.find(({ path: root }) => root === folder || isInside(folder, root));
    if (!place) return folder;
    return [place.name, ...path.relative(place.path, folder).split(path.sep).filter(Boolean)].join(' / ');
  }

  private added(): string[] {
    const row = this.db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [SETTING]);
    return row ? (JSON.parse(row.value) as string[]) : [];
  }

  private save(folders: string[]): void {
    this.db.run('INSERT INTO settings VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value', [
      SETTING,
      JSON.stringify(folders),
    ]);
  }
}

export function isInside(file: string, folder: string): boolean {
  const separator = folder.includes('\\') ? '\\' : '/';
  return file.startsWith(folder.endsWith(separator) ? folder : folder + separator);
}

const isHidden = (name: string): boolean => name !== '' && SYSTEM_FOLDERS.test(name);

const isVideo = (name: string): boolean =>
  !name.startsWith('.') && VIDEO_EXTENSIONS.has(path.extname(name).toLowerCase());

const isFolder = (folder: string): Promise<boolean> =>
  stat(folder).then(
    (found) => found.isDirectory(),
    () => false,
  );
