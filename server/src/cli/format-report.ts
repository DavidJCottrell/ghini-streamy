import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../config.js';
import { walk } from '../library/walk.js';
import { type MediaInfo, probe } from '../media/probe.js';
import { formatReport, reportText } from '../media/report.js';
import { eachLimit, errorText } from '../util.js';

/** Describes the formats on a drive. It only reads the drive, and needs no running server. */
const folders = process.argv.slice(2).map((folder) => path.resolve(folder));
if (folders.length === 0) {
  console.error('Say which folder to look in, for example: npm run report -- /media/films');
  process.exit(1);
}

const config = loadConfig();
const files: { size: number; info: MediaInfo }[] = [];
const unreadable: { path: string; message: string }[] = [];
const found = [];
for (const folder of folders) {
  const result = await walk(folder);
  found.push(...result.files);
  unreadable.push(...result.problems);
}

let done = 0;
await eachLimit(found, 4, async (file) => {
  try {
    files.push({ size: file.size, info: await probe(config, file.path) });
  } catch (error) {
    unreadable.push({ path: file.path, message: errorText(error) });
  }
  done++;
  if (process.stderr.isTTY) process.stderr.write(`\rReading ${done} of ${found.length}`);
});
if (process.stderr.isTTY) process.stderr.write('\n\n');

const report = formatReport(files, unreadable);
console.log(reportText(report));
writeFileSync('format-report.json', `${JSON.stringify(report, null, 2)}\n`);
console.log('\nSaved the same details in format-report.json');
