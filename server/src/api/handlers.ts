import { statfs } from 'node:fs/promises';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { SignedIn } from '../accounts.js';
import { awayUrl } from '../away.js';
import { toResult } from '../library/inbox.js';
import type { MediaInfo } from '../media/probe.js';
import { formatReport } from '../media/report.js';
import type { Services } from '../server.js';
import { AppError } from '../util.js';
import { VERSION } from '../version.js';
import type { HandlerInput, HandlerOutput, OperationId } from './contract.js';

export interface Context {
  /** The person and device making the request. Reading it on a public route is a mistake. */
  signedIn: SignedIn;
  request: FastifyRequest;
  reply: FastifyReply;
  setCookie: (token: string | null) => void;
}

export type Handlers = {
  [K in OperationId]: (
    input: HandlerInput<K>,
    context: Context,
  ) => HandlerOutput<K> | Promise<HandlerOutput<K>>;
};

const ok = { ok: true } as const;

/**
 * Whose warnings apply on a device: the group's when watching as one, and the signed-in person's own as well, so
 * that joining others never hides a warning they asked for.
 */
const seenBy = ({ viewer, user }: SignedIn): string[] => [...new Set([viewer, user.id])];

export function createHandlers(services: Services): Handlers {
  const {
    accounts,
    library,
    playbacks,
    downloads,
    swiping,
    groups,
    inbox,
    tmdb,
    scanner,
    folders,
    catalogue,
    db,
    config,
    tvApp,
    updates,
    warnings,
    events,
  } = services;
  const tellAdmins = () => {
    const admins = accounts.list().filter((user) => user.isAdmin);
    events.send(
      admins.map((user) => user.id),
      { type: 'signups.changed' },
    );
  };
  const settings = () => ({
    tmdbConfigured: tmdb.configured,
    language: tmdb.language,
    country: tmdb.country,
    warningsConfigured: warnings.configured,
  });
  const deviceName = (request: FastifyRequest) => describeBrowser(request.headers['user-agent'] ?? '');

  return {
    // Server and accounts
    getServer: () => ({
      name: 'GhiniStreamy',
      version: VERSION,
      apiVersion: 1,
      setupRequired: accounts.setupRequired(),
    }),
    getTvApp: async ({ query }) => {
      if (query.check) await tvApp.checkIfDue();
      const newest = await tvApp.newest();
      return { build: newest?.build ?? null, bytes: newest?.bytes ?? null };
    },
    getAway: () => ({ url: awayUrl(services.config.port) }),
    setup: async ({ body }, { request, setCookie }) => {
      const user = await accounts.setup(body);
      setCookie(accounts.addDevice(user.id, 'web', deviceName(request)));
      return { user, token: null };
    },
    login: async ({ body }, { request, setCookie }) => {
      const user = await accounts.login(body.username, body.password, request.ip);
      const token = accounts.addDevice(user.id, body.client, body.deviceName ?? deviceName(request));
      if (body.client === 'tv') return { user, token };
      setCookie(token);
      return { user, token: null };
    },
    requestAccount: async ({ body }, { request }) => {
      await accounts.requestAccount(body, request.ip);
      tellAdmins();
      return ok;
    },
    logout: (_, { signedIn, setCookie }) => {
      accounts.removeDevice(signedIn.user.id, signedIn.deviceId);
      setCookie(null);
      return ok;
    },
    getMe: (_, { signedIn }) => signedIn.user,
    updateMe: ({ body }, { signedIn }) => accounts.update(signedIn.user.id, body),
    changePassword: async ({ body }, { signedIn }) => {
      await accounts.changePassword(signedIn, body.currentPassword, body.newPassword);
      return ok;
    },
    listDevices: (_, { signedIn }) => accounts.devices(signedIn),
    removeDevice: ({ params }, { signedIn }) => {
      accounts.removeDevice(signedIn.user.id, params.id);
      return ok;
    },
    startPairing: ({ body }, { request }) => accounts.startPairing(body.deviceName, request.ip),
    pollPairing: ({ body }) => accounts.pollPairing(body.secret),
    approvePairing: ({ body }, { signedIn }) => ({
      deviceName: accounts.approvePairing(signedIn.user, body.code),
    }),
    listUsers: () => accounts.list(),
    createUser: async ({ body }) => {
      const user = await accounts.create(body);
      // It may have answered a request for the same name.
      tellAdmins();
      return user;
    },
    listSignups: () => accounts.signups(),
    approveSignup: ({ params }) => {
      const user = accounts.approveSignup(params.id);
      tellAdmins();
      return user;
    },
    rejectSignup: ({ params }) => {
      accounts.rejectSignup(params.id);
      tellAdmins();
      return ok;
    },
    deleteUser: ({ params }, { signedIn }) => {
      if (params.id === signedIn.user.id) {
        throw new AppError(409, 'own_account', 'You cannot delete your own account.');
      }
      accounts.delete(params.id);
      groups.tidyAfterAccount();
      return ok;
    },

    // Library
    getHome: (_, { signedIn }) => library.home(signedIn.viewer),
    listMovies: ({ query }, { signedIn }) => library.listMovies(signedIn.viewer, query),
    getMovie: ({ params }, { signedIn }) => library.movie(signedIn.viewer, params.id),
    listShows: ({ query }, { signedIn }) => library.listShows(signedIn.viewer, query),
    getShow: ({ params }, { signedIn }) => library.show(signedIn.viewer, params.id),
    getEpisode: ({ params }, { signedIn }) => library.episode(signedIn.viewer, params.id),
    listGenres: ({ query }) => library.genres(query.kind),
    search: ({ query }, { signedIn }) => library.search(signedIn.viewer, query.q),
    setWatched: ({ params, body }, { signedIn }) => {
      library.setWatched(signedIn.viewer, params.id, body.watched);
      return ok;
    },
    listFavorites: (_, { signedIn }) => library.favorites(signedIn.viewer),
    setFavorite: ({ params, body }, { signedIn }) => {
      library.setFavorite(signedIn.viewer, params.id, body.favorite);
      return ok;
    },

    // Content warnings
    getTriggers: (_, { signedIn }) => warnings.triggers(signedIn.viewer),
    chooseTriggers: ({ body }, { signedIn }) => {
      warnings.choose(signedIn.viewer, body.topicIds);
      return ok;
    },
    getWarnings: ({ params, query }, { signedIn }) =>
      warnings.forTitle(seenBy(signedIn), params.id, query.moments ?? false),
    getWarningMarks: ({ params }, { signedIn }) => warnings.marks(seenBy(signedIn), params.id),

    // Playback
    startPlayback: ({ body }, { signedIn }) => playbacks.start(signedIn.user, signedIn.viewer, body),
    reportProgress: ({ params, body }, { signedIn }) => {
      playbacks.progress(signedIn.user, params.id, body.positionSeconds);
      return ok;
    },
    stopPlayback: async ({ params, body }, { signedIn }) => {
      await playbacks.stop(signedIn.user, params.id, body.positionSeconds);
      return ok;
    },

    // Downloads
    getDownload: ({ params }) => downloads.status(params.id),
    startDownload: ({ params }) => downloads.start(params.id),
    cancelDownload: ({ params }) => downloads.cancel(params.id),

    // Groups
    listGroups: (_, { signedIn }) => ({ ...groups.list(signedIn.user), watching: signedIn.watching }),
    setWatching: ({ body }, { signedIn }) => {
      // Request checking turns null into an empty string, so both mean "as yourself".
      const groupId = body.groupId || null;
      if (groupId) groups.memberIds(signedIn.user, groupId);
      accounts.watch(signedIn.deviceId, groupId);
      return ok;
    },
    bringHistory: ({ params, body }, { signedIn, request }) =>
      groups.bringHistory(signedIn.user, params.id, body.username, body.password, request.ip),
    createGroup: ({ body }, { signedIn }) => groups.create(signedIn.user, body.name),
    renameGroup: ({ params, body }, { signedIn }) => groups.rename(signedIn.user, params.id, body.name),
    deleteGroup: ({ params }, { signedIn }) => {
      groups.delete(signedIn.user, params.id);
      return ok;
    },
    inviteToGroup: ({ params, body }, { signedIn }) => groups.invite(signedIn.user, params.id, body.username),
    acceptInvitation: ({ params }, { signedIn }) => groups.accept(signedIn.user, params.id),
    removeFromGroup: ({ params }, { signedIn }) => {
      groups.remove(signedIn.user, params.id, params.userId);
      return ok;
    },
    getGroupMatches: ({ params }, { signedIn }) =>
      swiping.groupMatches(signedIn.user, signedIn.viewer, params.id),

    // Swiping
    listRounds: (_, { signedIn }) => swiping.list(signedIn.user),
    createRound: ({ body }, { signedIn }) =>
      swiping.create(signedIn.user, body.groupId, body.participantIds, body.filters ?? {}),
    getRound: ({ params }, { signedIn }) => swiping.get(signedIn.user, params.id),
    getCards: ({ params, query }, { signedIn }) =>
      swiping.cards(signedIn.user, signedIn.viewer, params.id, query.limit ?? 10),
    vote: ({ params, body }, { signedIn }) =>
      swiping.vote(signedIn.user, params.id, params.movieId, body.like),
    undoVote: ({ params }, { signedIn }) => swiping.undo(signedIn.user, params.id, params.movieId),
    getMatches: ({ params }, { signedIn }) => swiping.matches(signedIn.user, signedIn.viewer, params.id),
    closeRound: ({ params }, { signedIn }) => swiping.close(signedIn.user, params.id),

    // Needs checking
    getReview: () => ({ inbox: inbox.list(), titles: catalogue.unidentified() }),
    searchMetadata: async ({ query }) => (await tmdb.search(query.kind, query.q, query.year)).map(toResult),
    fileInboxItem: async ({ params, body }) => {
      await inbox.file(params.id, body);
      return ok;
    },
    matchTitle: async ({ params, body }) => {
      const id = await catalogue.match(params.id, body.tmdbId);
      services.events.announce('library.changed');
      services.events.announce('review.changed');
      // Fetches episode names for a show that has just been identified.
      void scanner.scan();
      return { id };
    },

    // Admin
    getStatus: async () => ({
      version: VERSION,
      scan: scanner.status,
      mediaFolders: await Promise.all(
        folders.list().map(async (folder) => {
          const disk = await statfs(folder.path).catch(() => null);
          return {
            ...folder,
            available: disk !== null,
            freeBytes: disk && disk.bavail * disk.bsize,
            totalBytes: disk && disk.blocks * disk.bsize,
          };
        }),
      ),
      inboxFolder: config.inboxDir,
      videoEncoder: playbacks.encoder,
      activePlaybacks: playbacks.status(),
      counts: library.counts(),
    }),
    startScan: () => {
      void services.scan();
      return ok;
    },
    browseFolders: ({ query }) => folders.browse(query.path),
    addMediaFolder: async ({ body }) => {
      await folders.add(body.path);
      void services.scan();
      return ok;
    },
    removeMediaFolder: ({ query }) => {
      folders.remove(query.path);
      void services.scan();
      return ok;
    },
    getSettings: settings,
    updateSettings: async ({ body }) => {
      const { warningsKey, ...forTmdb } = body;
      if (warningsKey !== undefined) await warnings.saveKey(warningsKey.trim());
      if (Object.keys(forTmdb).length === 0) return settings();
      if (body.tmdbToken) await tmdb.checkToken(body.tmdbToken.trim());
      tmdb.save(forTmdb);
      catalogue.forgetLookups();
      void services.scan();
      return settings();
    },
    getUpdates: () => updates.status(),
    setUpdates: ({ body }) => updates.setAutomatic(body.automatic),
    getFormatReport: () => {
      const rows = db.all<{ size: number; info: string }>(
        'SELECT size, info FROM files WHERE missing = 0 AND info IS NOT NULL',
      );
      const unreadable = db.all<{ path: string; message: string }>(
        'SELECT path, error AS message FROM files WHERE missing = 0 AND error IS NOT NULL',
      );
      return formatReport(
        rows.map((row) => ({ size: row.size, info: JSON.parse(row.info) as MediaInfo })),
        unreadable,
      );
    },
  };
}

/** A short name for the list of devices, such as "Safari on iPhone". */
function describeBrowser(userAgent: string): string {
  const find = (options: [RegExp, string][]) => options.find(([pattern]) => pattern.test(userAgent))?.[1];
  const browser = find([
    [/Edg/, 'Edge'],
    [/Firefox|FxiOS/, 'Firefox'],
    [/Chrome|CriOS/, 'Chrome'],
    [/Safari/, 'Safari'],
  ]);
  const system = find([
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Mac OS X/, 'Mac'],
    [/Windows/, 'Windows'],
    [/Linux/, 'Linux'],
  ]);
  return `${browser ?? 'Browser'}${system ? ` on ${system}` : ''}`;
}
