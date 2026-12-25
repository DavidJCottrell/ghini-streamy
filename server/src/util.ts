import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

/** An error that is safe to show to the person using the app. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what: string): AppError =>
  new AppError(404, 'not_found', `${what} could not be found.`);

export const newId = (prefix: string): string => `${prefix}_${randomBytes(9).toString('base64url')}`;

export const now = (): string => new Date().toISOString();

export const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export interface Logger {
  info(details: object, message: string): void;
  warn(details: object, message: string): void;
  error(details: object, message: string): void;
}

/** Runs a program and returns what it printed. The error carries the end of its error output. */
export function run(
  command: string,
  args: string[],
  options: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: options.timeoutMs,
      signal: options.signal,
      windowsHide: true,
    });
    const output: Buffer[] = [];
    let problems = '';
    child.stdout.on('data', (chunk: Buffer) => output.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => {
      problems = (problems + chunk.toString()).slice(-2000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(output));
      else reject(new Error(problems.trim() || `${command} stopped with code ${code}`));
    });
  });
}

/** Runs a task for each item, a few at a time. */
export async function eachLimit<T>(
  items: T[],
  limit: number,
  task: (item: T) => Promise<void>,
): Promise<void> {
  const queue = items.values();
  const worker = async () => {
    for (const item of queue) await task(item);
  };
  await Promise.all(Array.from({ length: limit }, worker));
}
