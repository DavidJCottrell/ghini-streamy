import createClient from 'openapi-fetch';
import type { paths } from './schema';

/** An error whose message can be shown to a person as it is. */
export class ApiFailure extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiFailure';
    this.status = status;
    this.code = code;
  }
}

const client = createClient<paths>({
  baseUrl: window.location.origin,
  // Looked up on every call, so that tests can replace it.
  fetch: (request) => globalThis.fetch(request),
});

interface Result<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/** Turns a response into its data, or throws an `ApiFailure`. */
async function unwrap<T>(request: Promise<Result<T>>): Promise<T> {
  let result: Result<T>;
  try {
    result = await request;
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiFailure(0, 'unreachable', 'The server cannot be reached. Is it switched on?');
  }
  if (result.response.ok && result.data !== undefined) return result.data;

  const body = (result.error as { error?: { code?: string; message?: string } } | undefined)?.error;
  throw new ApiFailure(
    result.response.status,
    body?.code ?? 'unknown',
    body?.message ?? 'The server had a problem. Please try again.',
  );
}

export { client, unwrap };
