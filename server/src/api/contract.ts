import { type Static, type TSchema, Type } from 'typebox';
import * as S from './schemas.js';

/**
 * The whole API in one table. Request checking, the handlers' types and docs/openapi.json all
 * come from here, so they cannot drift apart.
 */

export type Access = 'public' | 'user' | 'admin';

export interface Operation {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  tag: string;
  summary: string;
  description?: string;
  access: Access;
  params?: TSchema;
  query?: TSchema;
  body?: TSchema;
  response: TSchema;
}

const op = <const O extends Operation>(operation: O): O => operation;

const idParam = Type.Object({ id: Type.String({ maxLength: 64 }) });

export const API_PREFIX = '/api/v1';

const FolderPath = Type.String({ minLength: 1, maxLength: 4096 });

export const contract = {
  // Server and accounts
  getServer: op({
    method: 'GET',
    path: '/server',
    tag: 'Accounts',
    access: 'public',
    summary: 'Identify the server and check whether it has been set up',
    response: S.ServerInfo,
  }),
  getTvApp: op({
    method: 'GET',
    path: '/tv-app',
    tag: 'TV app',
    access: 'public',
    summary: 'The newest version of the TV app, which TVs update themselves to',
    description:
      'Download it from `/api/v1/tv-app/{build}.apk`. Neither needs a sign-in, so an update can fix signing in.',
    query: Type.Object({
      check: Type.Optional(
        Type.Boolean({
          default: false,
          description: 'First look for a newer version, unless the server did within the last minute.',
        }),
      ),
    }),
    response: S.TvAppInfo,
  }),
  getAway: op({
    method: 'GET',
    path: '/away',
    tag: 'Accounts',
    access: 'user',
    summary: 'The address to use away from home, with Tailscale switched on',
    response: S.Away,
  }),
  setup: op({
    method: 'POST',
    path: '/setup',
    tag: 'Accounts',
    access: 'public',
    summary: 'Create the first account, which is an admin, and sign in on the web',
    description: 'Only works once. Afterwards it answers 409 `already_set_up`.',
    body: S.SetupRequest,
    response: S.LoginResponse,
  }),
  login: op({
    method: 'POST',
    path: '/auth/login',
    tag: 'Accounts',
    access: 'public',
    summary: 'Sign in with a username and password',
    body: S.LoginRequest,
    response: S.LoginResponse,
  }),
  requestAccount: op({
    method: 'POST',
    path: '/signups',
    tag: 'Accounts',
    access: 'public',
    summary: 'Ask for an account, which an admin has to approve',
    description:
      'Until it is approved, signing in answers 403 `awaiting_approval`. It is forgotten after two weeks.',
    body: S.SignupRequest,
    response: S.Ok,
  }),
  logout: op({
    method: 'POST',
    path: '/auth/logout',
    tag: 'Accounts',
    access: 'user',
    summary: 'Sign this device out',
    response: S.Ok,
  }),
  getMe: op({
    method: 'GET',
    path: '/auth/me',
    tag: 'Accounts',
    access: 'user',
    summary: 'The signed-in person',
    response: S.User,
  }),
  updateMe: op({
    method: 'PATCH',
    path: '/auth/me',
    tag: 'Accounts',
    access: 'user',
    summary: 'Change your display name or colour',
    body: S.UpdateMeRequest,
    response: S.User,
  }),
  changePassword: op({
    method: 'POST',
    path: '/auth/password',
    tag: 'Accounts',
    access: 'user',
    summary: 'Change your password and sign out your other devices',
    body: S.ChangePasswordRequest,
    response: S.Ok,
  }),
  listDevices: op({
    method: 'GET',
    path: '/auth/devices',
    tag: 'Accounts',
    access: 'user',
    summary: 'Devices you are signed in on',
    response: Type.Array(S.Device),
  }),
  removeDevice: op({
    method: 'DELETE',
    path: '/auth/devices/:id',
    tag: 'Accounts',
    access: 'user',
    summary: 'Sign one of your devices out',
    params: idParam,
    response: S.Ok,
  }),
  startPairing: op({
    method: 'POST',
    path: '/auth/pairing',
    tag: 'Accounts',
    access: 'public',
    summary: 'TV: get a code to show on screen',
    description:
      'Signing in on a TV without typing a password. The TV shows the code, the person enters it in the web app, and the TV polls until it is approved.',
    body: Type.Object({ deviceName: Type.String({ minLength: 1, maxLength: 60 }) }),
    response: S.PairingStart,
  }),
  pollPairing: op({
    method: 'POST',
    path: '/auth/pairing/poll',
    tag: 'Accounts',
    access: 'public',
    summary: 'TV: ask whether the code has been approved',
    body: Type.Object({ secret: Type.String({ maxLength: 100 }) }),
    response: S.PairingStatus,
  }),
  approvePairing: op({
    method: 'POST',
    path: '/auth/pairing/approve',
    tag: 'Accounts',
    access: 'user',
    summary: 'Web: sign a TV in as you, using the code it shows',
    body: Type.Object({ code: Type.String({ maxLength: 12 }) }),
    response: Type.Object({ deviceName: Type.String() }),
  }),
  listUsers: op({
    method: 'GET',
    path: '/users',
    tag: 'Accounts',
    access: 'admin',
    summary: 'Everyone with an account',
    response: Type.Array(S.User),
  }),
  createUser: op({
    method: 'POST',
    path: '/users',
    tag: 'Accounts',
    access: 'admin',
    summary: 'Add an account',
    body: S.CreateUserRequest,
    response: S.User,
  }),
  deleteUser: op({
    method: 'DELETE',
    path: '/users/:id',
    tag: 'Accounts',
    access: 'admin',
    summary: 'Delete an account with its progress and swipes. You cannot delete your own.',
    params: idParam,
    response: S.Ok,
  }),

  listSignups: op({
    method: 'GET',
    path: '/signups',
    tag: 'Accounts',
    access: 'admin',
    summary: 'Accounts waiting for approval',
    response: Type.Array(S.Signup),
  }),
  approveSignup: op({
    method: 'POST',
    path: '/signups/:id/approve',
    tag: 'Accounts',
    access: 'admin',
    summary: 'Turn a request into an account',
    params: idParam,
    response: S.User,
  }),
  rejectSignup: op({
    method: 'DELETE',
    path: '/signups/:id',
    tag: 'Accounts',
    access: 'admin',
    summary: 'Turn a request down',
    params: idParam,
    response: S.Ok,
  }),

  // Library
  getHome: op({
    method: 'GET',
    path: '/home',
    tag: 'Library',
    access: 'user',
    summary: 'Rows for a home screen, personal to the signed-in person',
    response: S.Home,
  }),
  listMovies: op({
    method: 'GET',
    path: '/movies',
    tag: 'Library',
    access: 'user',
    summary: 'Browse films',
    query: S.TitleQuery,
    response: S.MoviePage,
  }),
  getMovie: op({
    method: 'GET',
    path: '/movies/:id',
    tag: 'Library',
    access: 'user',
    summary: 'Everything about one film',
    params: idParam,
    response: S.MovieDetail,
  }),
  listShows: op({
    method: 'GET',
    path: '/shows',
    tag: 'Library',
    access: 'user',
    summary: 'Browse shows',
    query: S.TitleQuery,
    response: S.ShowPage,
  }),
  getShow: op({
    method: 'GET',
    path: '/shows/:id',
    tag: 'Library',
    access: 'user',
    summary: 'One show with all its seasons and episodes',
    params: idParam,
    response: S.ShowDetail,
  }),
  getEpisode: op({
    method: 'GET',
    path: '/episodes/:id',
    tag: 'Library',
    access: 'user',
    summary: 'One episode, with its neighbours for autoplay',
    params: idParam,
    response: S.EpisodeDetail,
  }),
  listGenres: op({
    method: 'GET',
    path: '/genres',
    tag: 'Library',
    access: 'user',
    summary: 'Genres in use, with how many titles each has',
    query: Type.Object({ kind: Type.Union([Type.Literal('movie'), Type.Literal('show')]) }),
    response: Type.Array(Type.Object({ name: Type.String(), count: Type.Integer() })),
  }),
  search: op({
    method: 'GET',
    path: '/search',
    tag: 'Library',
    access: 'user',
    summary: 'Search films, shows and episodes by name, and films and shows by cast',
    query: Type.Object({ q: Type.String({ minLength: 1, maxLength: 100 }) }),
    response: S.SearchResults,
  }),
  setWatched: op({
    method: 'PUT',
    path: '/items/:id/watched',
    tag: 'Library',
    access: 'user',
    summary: 'Mark a film, an episode or a whole show as watched or not watched',
    params: idParam,
    body: S.SetWatchedRequest,
    response: S.Ok,
  }),
  listFavorites: op({
    method: 'GET',
    path: '/favorites',
    tag: 'Library',
    access: 'user',
    summary: 'Your favorite films and shows, the latest one you added first',
    response: Type.Array(Type.Union([S.Movie, S.Show])),
  }),
  setFavorite: op({
    method: 'PUT',
    path: '/titles/:id/favorite',
    tag: 'Library',
    access: 'user',
    summary: 'Add a film or a whole show to your favorites, or take it out',
    description: 'Episodes and seasons cannot be favorites. Each person has their own list.',
    params: idParam,
    body: S.SetFavoriteRequest,
    response: S.Ok,
  }),

  // Content warnings
  getTriggers: op({
    method: 'GET',
    path: '/triggers',
    tag: 'Content warnings',
    access: 'user',
    summary: 'What you can be warned about, and what you chose. Nobody else can see your choices.',
    response: S.Triggers,
  }),
  chooseTriggers: op({
    method: 'PUT',
    path: '/triggers',
    tag: 'Content warnings',
    access: 'user',
    summary: 'Choose what to be warned about. An empty list switches the warnings off.',
    body: S.ChooseTriggersRequest,
    response: S.Ok,
  }),
  getWarnings: op({
    method: 'GET',
    path: '/titles/:id/warnings',
    tag: 'Content warnings',
    access: 'user',
    summary: 'Warnings about a film or a whole show, for only what you chose',
    description:
      'Can take a few seconds the first time. Show "Powered by DoesTheDogDie.com" beside it. Anything but a `no` in a `ready` answer must never look safe.',
    params: idParam,
    query: Type.Object({
      moments: Type.Optional(
        Type.Boolean({ default: false, description: 'Also look up when it happens. Leave out for lists.' }),
      ),
    }),
    response: S.TitleWarnings,
  }),

  getWarningMarks: op({
    method: 'GET',
    path: '/items/:id/warning-marks',
    tag: 'Content warnings',
    access: 'user',
    summary: 'When your warnings happen in a film or episode, for the player',
    description:
      'Times come from what people wrote, so they are approximate and often missing. No mark never means safe. Show "Powered by DoesTheDogDie.com" beside them.',
    params: idParam,
    response: S.WarningMarks,
  }),

  // Playback
  startPlayback: op({
    method: 'POST',
    path: '/playbacks',
    tag: 'Playback',
    access: 'user',
    summary: 'Get something playable for this device',
    description:
      'Say what the device can play and the server picks the gentlest route. To change audio track, quality or burned-in subtitles, start a new playback at the current position and stop the old one.',
    body: S.StartPlaybackRequest,
    response: S.Playback,
  }),
  reportProgress: op({
    method: 'POST',
    path: '/playbacks/:id/progress',
    tag: 'Playback',
    access: 'user',
    summary: 'Save the position. Send every 10 seconds, and on pause and seek.',
    description:
      'Also keeps the playback alive: after 5 minutes with neither progress nor video requests it ends. A paused player should keep sending this.',
    params: idParam,
    body: S.PlaybackProgressRequest,
    response: S.Ok,
  }),
  stopPlayback: op({
    method: 'POST',
    path: '/playbacks/:id/stop',
    tag: 'Playback',
    access: 'user',
    summary: 'Save the final position and free the server',
    description: 'A POST so that a closing web page can use `navigator.sendBeacon` with a JSON Blob.',
    params: idParam,
    body: S.PlaybackProgressRequest,
    response: S.Ok,
  }),

  // Downloads
  getDownload: op({
    method: 'GET',
    path: '/items/:id/download',
    tag: 'Downloads',
    access: 'user',
    summary: 'How far a film or episode has got in being prepared for a phone',
    params: idParam,
    response: S.Download,
  }),
  startDownload: op({
    method: 'POST',
    path: '/items/:id/download',
    tag: 'Downloads',
    access: 'user',
    summary: 'Prepare a film or episode to be kept on a phone',
    description:
      'Answers straight away. Ask again with GET until it is `ready`. Asking twice does no harm, and tries again after a failure.',
    params: idParam,
    response: S.Download,
  }),
  cancelDownload: op({
    method: 'DELETE',
    path: '/items/:id/download',
    tag: 'Downloads',
    access: 'user',
    summary: 'Stop preparing a film or episode',
    params: idParam,
    response: S.Download,
  }),

  // Swiping
  listGroups: op({
    method: 'GET',
    path: '/groups',
    tag: 'Groups',
    access: 'user',
    summary: 'Your group accounts, and the invitations waiting for you',
    response: S.Groups,
  }),
  createGroup: op({
    method: 'POST',
    path: '/groups',
    tag: 'Groups',
    access: 'user',
    summary: 'Make a group account with just you in it',
    body: S.GroupRequest,
    response: S.Group,
  }),
  renameGroup: op({
    method: 'PATCH',
    path: '/groups/:id',
    tag: 'Groups',
    access: 'user',
    summary: 'Rename a group you are in charge of',
    params: idParam,
    body: S.GroupRequest,
    response: S.Group,
  }),
  deleteGroup: op({
    method: 'DELETE',
    path: '/groups/:id',
    tag: 'Groups',
    access: 'user',
    summary: 'Delete a group you are in charge of, with its swipes and matches',
    params: idParam,
    response: S.Ok,
  }),
  inviteToGroup: op({
    method: 'POST',
    path: '/groups/:id/invitations',
    tag: 'Groups',
    access: 'user',
    summary: 'Invite someone by their username. They join only if they accept.',
    params: idParam,
    body: S.InviteRequest,
    response: S.Group,
  }),
  acceptInvitation: op({
    method: 'POST',
    path: '/groups/:id/accept',
    tag: 'Groups',
    access: 'user',
    summary: 'Join a group you were invited to',
    params: idParam,
    response: S.Group,
  }),
  removeFromGroup: op({
    method: 'DELETE',
    path: '/groups/:id/members/:userId',
    tag: 'Groups',
    access: 'user',
    summary: 'Leave a group, decline an invitation, or remove someone from a group you are in charge of',
    params: Type.Object({ id: Type.String({ maxLength: 64 }), userId: Type.String({ maxLength: 64 }) }),
    response: S.Ok,
  }),
  setWatching: op({
    method: 'PUT',
    path: '/auth/watching',
    tag: 'Groups',
    access: 'user',
    summary: 'Watch as one of your groups on this device, or as yourself again',
    description:
      'Until changed, this device shows and records the history, favorites and warnings of the group. ' +
      'You stay signed in as yourself, and swiping is still yours.',
    body: S.WatchingRequest,
    response: S.Ok,
  }),
  bringHistory: op({
    method: 'POST',
    path: '/groups/:id/history',
    tag: 'Groups',
    access: 'user',
    summary: 'Copy the history, favorites and warnings of an account into a group you are in charge of',
    params: idParam,
    body: S.HistoryRequest,
    response: S.HistoryResponse,
  }),
  getGroupMatches: op({
    method: 'GET',
    path: '/groups/:id/matches',
    tag: 'Groups',
    access: 'user',
    summary: 'Every film the group has matched on, newest match first',
    params: idParam,
    response: Type.Array(S.Movie),
  }),

  listRounds: op({
    method: 'GET',
    path: '/swipe/rounds',
    tag: 'Swiping',
    access: 'user',
    summary: 'Rounds you are part of, newest first',
    response: Type.Array(S.SwipeRound),
  }),
  createRound: op({
    method: 'POST',
    path: '/swipe/rounds',
    tag: 'Swiping',
    access: 'user',
    summary: 'Start a round. Everyone gets the same films in the same shuffled order.',
    body: S.CreateSwipeRoundRequest,
    response: S.SwipeRound,
  }),
  getRound: op({
    method: 'GET',
    path: '/swipe/rounds/:id',
    tag: 'Swiping',
    access: 'user',
    summary: 'One round and how far each person has got',
    params: idParam,
    response: S.SwipeRound,
  }),
  getCards: op({
    method: 'GET',
    path: '/swipe/rounds/:id/cards',
    tag: 'Swiping',
    access: 'user',
    summary: 'The next films you have not swiped on',
    params: idParam,
    query: Type.Object({ limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50, default: 10 })) }),
    response: S.SwipeCards,
  }),
  vote: op({
    method: 'PUT',
    path: '/swipe/rounds/:id/votes/:movieId',
    tag: 'Swiping',
    access: 'user',
    summary: 'Swipe on a film. Sending it again changes the vote.',
    params: Type.Object({ id: Type.String(), movieId: Type.String() }),
    body: S.VoteRequest,
    response: S.VoteResponse,
  }),
  undoVote: op({
    method: 'DELETE',
    path: '/swipe/rounds/:id/votes/:movieId',
    tag: 'Swiping',
    access: 'user',
    summary: 'Undo a swipe, which puts the film back in your pile',
    params: Type.Object({ id: Type.String(), movieId: Type.String() }),
    response: S.SwipeRound,
  }),
  getMatches: op({
    method: 'GET',
    path: '/swipe/rounds/:id/matches',
    tag: 'Swiping',
    access: 'user',
    summary: 'Films everyone swiped right on, newest match first',
    params: idParam,
    response: Type.Array(S.Movie),
  }),
  closeRound: op({
    method: 'POST',
    path: '/swipe/rounds/:id/close',
    tag: 'Swiping',
    access: 'user',
    summary: 'End a round. Its matches stay available.',
    params: idParam,
    response: S.SwipeRound,
  }),

  // Needs checking
  getReview: op({
    method: 'GET',
    path: '/review',
    tag: 'Needs checking',
    access: 'user',
    summary: 'New files and library titles that need a person to identify them',
    response: S.Review,
  }),
  searchMetadata: op({
    method: 'GET',
    path: '/metadata/search',
    tag: 'Needs checking',
    access: 'user',
    summary: 'Look a film or show up on TMDB',
    query: Type.Object({
      kind: Type.Union([Type.Literal('movie'), Type.Literal('show')]),
      q: Type.String({ minLength: 1, maxLength: 200 }),
      year: Type.Optional(Type.Integer()),
    }),
    response: Type.Array(S.MetadataResult),
  }),
  fileInboxItem: op({
    method: 'POST',
    path: '/review/inbox/:id/file',
    tag: 'Needs checking',
    access: 'user',
    summary: 'Say what an Inbox file is, and move it into the library',
    description: 'Answers straight away. Moving a large file continues in the background.',
    params: idParam,
    body: S.FileInboxItemRequest,
    response: S.Ok,
  }),
  matchTitle: op({
    method: 'POST',
    path: '/titles/:id/match',
    tag: 'Needs checking',
    access: 'user',
    summary: 'Correct what a film or show in the library is',
    description: 'If that film or show is already in the library, the two are joined and `id` changes.',
    params: idParam,
    body: S.MatchTitleRequest,
    response: Type.Object({ id: Type.String() }),
  }),

  // Admin
  getStatus: op({
    method: 'GET',
    path: '/admin/status',
    tag: 'Admin',
    access: 'admin',
    summary: 'Scan progress, drives and what is playing',
    response: S.ServerStatus,
  }),
  startScan: op({
    method: 'POST',
    path: '/admin/scan',
    tag: 'Admin',
    access: 'admin',
    summary: 'Look for new and removed files now',
    response: S.Ok,
  }),
  getSettings: op({
    method: 'GET',
    path: '/admin/settings',
    tag: 'Admin',
    access: 'admin',
    summary: 'Server settings',
    response: S.Settings,
  }),
  updateSettings: op({
    method: 'PATCH',
    path: '/admin/settings',
    tag: 'Admin',
    access: 'admin',
    summary: 'Change server settings',
    body: S.UpdateSettingsRequest,
    response: S.Settings,
  }),
  browseFolders: op({
    method: 'GET',
    path: '/admin/folders',
    tag: 'Admin',
    access: 'admin',
    summary: 'Look through the folders that could be added to the library',
    description: 'Leave out `path` for the places to start from. Nothing outside them can be seen.',
    query: Type.Object({ path: Type.Optional(FolderPath) }),
    response: S.FolderListing,
  }),
  addMediaFolder: op({
    method: 'POST',
    path: '/admin/media-folders',
    tag: 'Admin',
    access: 'admin',
    summary: 'Add a folder of films or shows to the library',
    description: 'Answers straight away. Looking through the folder continues in the background.',
    body: Type.Object({ path: FolderPath }),
    response: S.Ok,
  }),
  removeMediaFolder: op({
    method: 'DELETE',
    path: '/admin/media-folders',
    tag: 'Admin',
    access: 'admin',
    summary: 'Stop using a folder that was added',
    description: 'Its files are not deleted. Progress is kept, and returns if the folder is added again.',
    query: Type.Object({ path: FolderPath }),
    response: S.Ok,
  }),
  getUpdates: op({
    method: 'GET',
    path: '/admin/updates',
    tag: 'Admin',
    access: 'admin',
    summary: 'Which version the server is, and whether it updates itself',
    response: S.Updates,
  }),
  setUpdates: op({
    method: 'PUT',
    path: '/admin/updates',
    tag: 'Admin',
    access: 'admin',
    summary: 'Turn automatic updates of the server on or off',
    description: 'Answers 409 `updates_not_set_up` when setup.sh has not set them up.',
    body: Type.Object({ automatic: Type.Boolean() }),
    response: S.Updates,
  }),
  getFormatReport: op({
    method: 'GET',
    path: '/admin/format-report',
    tag: 'Admin',
    access: 'admin',
    summary: 'What formats the library uses, and how well they suit each device',
    response: S.FormatReport,
  }),
} satisfies Record<string, Operation>;

export type Contract = typeof contract;
export type OperationId = keyof Contract;

type Input<O, K extends string> = O extends { [P in K]: infer T extends TSchema } ? Static<T> : undefined;

export interface HandlerInput<K extends OperationId> {
  params: Input<Contract[K], 'params'>;
  query: Input<Contract[K], 'query'>;
  body: Input<Contract[K], 'body'>;
}
export type HandlerOutput<K extends OperationId> = Static<Contract[K]['response']>;
