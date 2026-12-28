import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import type { SignedIn } from './accounts.js';
import { API_PREFIX, contract, type Operation } from './api/contract.js';
import { type Context, createHandlers } from './api/handlers.js';
import type { Config } from './config.js';
import { Services } from './server.js';
import { AppError } from './util.js';

const COOKIE = 'ghini_session';
const COOKIE_DAYS = 90;

/** Builds the web server. Call `services.start()` to begin scanning. */
export async function buildApp(config: Config): Promise<{ app: FastifyInstance; services: Services }> {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      // Addresses of videos contain a secret, so they stay out of the log.
      serializers: {
        req: ({ method, url }) => ({ method, url: url.replace(/^(\/(?:stream|download)\/)[^/]+/, '$1…') }),
      },
    },
    trustProxy: config.trustProxy ? 'loopback' : false,
    forceCloseConnections: true,
  });
  const services = new Services(config, app.log);
  app.addHook('onClose', () => services.close());

  await app.register(cookie);
  handleErrors(app);
  addApi(app, services);
  addEvents(app, services);
  addArtwork(app, services);
  addTvApp(app, services);
  addVideo(app, services);
  addDownloads(app, services);
  await addWebApp(app, config);
  return { app, services };
}

function handleErrors(app: FastifyInstance): void {
  app.setErrorHandler((error: Error & { statusCode?: number; validation?: unknown }, request, reply) => {
    if (reply.raw.headersSent) return reply.raw.destroy();
    if (error instanceof AppError) {
      return reply.code(error.status).send({ error: { code: error.code, message: error.message } });
    }
    const status = error.statusCode ?? 500;
    if (status < 500) {
      const code = error.validation ? 'invalid_request' : 'bad_request';
      return reply.code(status).send({ error: { code, message: error.message } });
    }
    request.log.error(error);
    return reply
      .code(500)
      .send({ error: { code: 'server_error', message: 'Something went wrong on the server.' } });
  });
}

/**
 * Caddy adds this header to everything that comes from the internet. Nothing else does, and adding it
 * by hand only gives a request less access, so there is nothing to gain by faking it.
 */
const isAway = (request: FastifyRequest): boolean => 'x-forwarded-for' in request.headers;

function requireHome(request: FastifyRequest): void {
  if (isAway(request)) throw new AppError(403, 'home_only', 'That only works on your home network.');
}

function signedInFrom(request: FastifyRequest, services: Services): SignedIn | null {
  const bearer = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
  const token = bearer ?? request.cookies[COOKIE];
  if (!token) return null;
  if (!bearer && request.method !== 'GET' && request.method !== 'HEAD') {
    // Stops another website from making a signed-in browser change things here.
    const { origin, host } = request.headers;
    if (origin && URL.parse(origin)?.host !== host) return null;
  }
  return services.accounts.authenticate(token);
}

function requireSignIn(request: FastifyRequest, services: Services): SignedIn {
  const signedIn = signedInFrom(request, services);
  if (!signedIn) throw new AppError(401, 'signed_out', 'Please sign in.');
  return signedIn;
}

function addApi(app: FastifyInstance, services: Services): void {
  const handlers = createHandlers(services);
  for (const [id, operation] of Object.entries(contract) as [keyof typeof contract, Operation][]) {
    // The contract types each handler exactly. Here they are all called in the same way.
    const handler = handlers[id] as (input: object, context: Context) => unknown;
    app.route({
      method: operation.method,
      url: API_PREFIX + operation.path,
      schema: {
        ...(operation.params ? { params: operation.params } : {}),
        ...(operation.query ? { querystring: operation.query } : {}),
        ...(operation.body ? { body: operation.body } : {}),
        response: { 200: operation.response },
      },
      // Signing in is checked before the request is read, so strangers learn nothing from errors.
      onRequest: async (request) => {
        if (operation.homeOnly) requireHome(request);
        if (operation.access === 'public') return;
        const signedIn = requireSignIn(request, services);
        if (operation.access === 'admin' && !signedIn.user.isAdmin) {
          throw new AppError(403, 'admin_only', 'Only an admin can do that.');
        }
        request.signedIn = signedIn;
      },
      handler: async (request, reply) => {
        reply.header('cache-control', 'no-store');
        return handler(
          { params: request.params, query: request.query, body: request.body },
          {
            get signedIn() {
              if (!request.signedIn) throw new Error(`${id} is public, so nobody is signed in`);
              return request.signedIn;
            },
            request,
            reply,
            away: isAway(request),
            setCookie: (token) => {
              reply.setCookie(COOKIE, token ?? '', {
                path: '/',
                httpOnly: true,
                sameSite: 'lax',
                secure: request.protocol === 'https',
                maxAge: token ? COOKIE_DAYS * 24 * 60 * 60 : 0,
              });
            },
          },
        );
      },
    });
  }
}

function addEvents(app: FastifyInstance, services: Services): void {
  app.get(`${API_PREFIX}/events`, (request, reply) => {
    const { user } = requireSignIn(request, services);
    reply.hijack();
    const { raw } = reply;
    raw.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
    });
    raw.write(': connected\n\n');
    const stop = services.events.subscribe(user.id, (event) => {
      raw.write(`data: ${JSON.stringify(event)}\n\n`);
    });
    // Regular traffic keeps phones and proxies from closing a quiet connection.
    const beat = setInterval(() => raw.write(': still here\n\n'), 25_000);
    raw.on('close', () => {
      clearInterval(beat);
      stop();
    });
  });
}

function addArtwork(app: FastifyInstance, services: Services): void {
  app.get<{ Params: { kind: string; name: string }; Querystring: { size?: string } }>(
    `${API_PREFIX}/images/:kind/:name`,
    async (request, reply) => {
      requireSignIn(request, services);
      const { kind, name } = request.params;
      const file = await services.artwork.file(kind, name, String(request.query.size ?? 'medium'));
      // TMDB gives every picture its own name, so a copy never goes out of date.
      reply.header('cache-control', 'private, max-age=31536000, immutable');
      reply.type(name.endsWith('.png') ? 'image/png' : 'image/jpeg');
      return reply.send(createReadStream(path.join(services.artwork.folder, file)));
    },
  );
}

function addTvApp(app: FastifyInstance, services: Services): void {
  // The number is in the address, so a TV never gets a different version from the one it asked about.
  app.get<{ Params: { build: string } }>(`${API_PREFIX}/tv-app/:build.apk`, async (request, reply) => {
    requireHome(request);
    const file = path.join(services.tvApp.folder, `${Number(request.params.build)}.apk`);
    return sendFile(request, reply, file);
  });
}

/** Video uses a secret in the address instead of a sign-in, because players cannot always send one. */
function addVideo(app: FastifyInstance, services: Services): void {
  const { playbacks } = services;
  type Request = FastifyRequest<{ Params: { token: string; name: string } }>;
  const playlist = (reply: FastifyReply, text: string) =>
    reply.type('application/vnd.apple.mpegurl').header('cache-control', 'no-store').send(text);

  app.get('/stream/:token/:name', async (request: Request, reply) => {
    const { token, name } = request.params;
    const { stream, file } = playbacks.byToken(token);
    if (name === 'master.m3u8') return playlist(reply, await playbacks.masterPlaylist(token));
    if (name === 'video.m3u8') return playlist(reply, playbacks.videoPlaylist(token));
    if (!stream) return sendFile(request, reply, file.path);
    reply.type('video/mp4').header('cache-control', 'no-store');
    if (name === 'init.mp4') return reply.send(await stream.header());
    const piece = /^(\d+)\.m4s$/.exec(name);
    if (!piece) throw new AppError(404, 'not_found', 'There is no such part of this video.');
    return reply.send(createReadStream(await stream.segment(Number(piece[1]))));
  });

  app.get('/stream/:token/subtitles/:name', async (request: Request, reply) => {
    const { token } = request.params;
    const match = /^([sx]\d+)(\.m3u8|\.hls\.vtt|\.vtt)$/.exec(request.params.name);
    if (!match) throw new AppError(404, 'not_found', 'Those subtitles could not be found.');
    const [, trackId, kind] = match as unknown as [string, string, string];
    if (kind === '.m3u8') return playlist(reply, playbacks.subtitlePlaylist(token, trackId));
    const text = await playbacks.subtitleText(token, trackId, kind === '.hls.vtt');
    return reply.type('text/vtt; charset=utf-8').header('cache-control', 'no-store').send(text);
  });
}

/** Like video, this has a secret in its address, so it also opens in a browser that is not signed in. */
function addDownloads(app: FastifyInstance, services: Services): void {
  app.get<{ Params: { token: string } }>('/download/:token/video.mp4', async (request, reply) => {
    const { file, name } = await services.downloads.byToken(request.params.token);
    // Names can have any letters in them, which only the second form allows.
    const plain = name.replace(/[^\x20-\x7e]|["\\%]/g, '_');
    const encoded = encodeURIComponent(name).replace(
      /['()*]/g,
      (letter) => `%${letter.charCodeAt(0).toString(16)}`,
    );
    reply.header('content-disposition', `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`);
    return sendFile(request, reply, file);
  });
}

const FILE_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.ts': 'video/mp2t',
  '.apk': 'application/vnd.android.package-archive',
};

/** Sends an original file, or the part of it that was asked for, which is how players skip around. */
async function sendFile(request: FastifyRequest, reply: FastifyReply, file: string): Promise<FastifyReply> {
  const { size } = await stat(file).catch(() => {
    throw new AppError(404, 'file_missing', 'The file is not there. Is the drive plugged in?');
  });
  reply.type(FILE_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
  reply.header('accept-ranges', 'bytes').header('cache-control', 'no-store');

  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
  let start = 0;
  let end = size - 1;
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    } else {
      start = Math.max(0, size - Number(range[2]));
    }
    if (start > end) return reply.code(416).header('content-range', `bytes */${size}`).send();
    reply.code(206).header('content-range', `bytes ${start}-${end}/${size}`);
  }
  reply.header('content-length', end - start + 1);
  if (request.method === 'HEAD') return reply.send();
  return reply.send(createReadStream(file, { start, end, highWaterMark: 1024 * 1024 }));
}

async function addWebApp(app: FastifyInstance, config: Config): Promise<void> {
  const missing = (_: FastifyRequest, reply: FastifyReply) =>
    reply.code(404).send({ error: { code: 'not_found', message: 'There is nothing at this address.' } });

  if (!existsSync(path.join(config.webDir, 'index.html'))) {
    app.setNotFoundHandler(missing);
    return;
  }
  await app.register(fastifyStatic, {
    root: config.webDir,
    setHeaders: (response, file) => {
      // Built files have their contents in their name. The page itself must always be fresh.
      const lasting = file.includes(`${path.sep}assets${path.sep}`);
      response.header('cache-control', lasting ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
  app.setNotFoundHandler((request, reply) => {
    const isPage =
      request.method === 'GET' &&
      !/^\/(api|stream|download)\//.test(request.url) &&
      request.headers.accept?.includes('text/html');
    // The web app decides for itself what to show at each address.
    return isPage
      ? reply.header('cache-control', 'no-cache').sendFile('index.html')
      : missing(request, reply);
  });
}

declare module 'fastify' {
  interface FastifyRequest {
    signedIn?: SignedIn;
  }
}
