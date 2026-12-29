import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

/** Finished builds are numbered, like the TV app's. Without a number, this is somebody's working copy. */
export const VERSION: string = process.env.SERVER_VERSION || manifest.version;
