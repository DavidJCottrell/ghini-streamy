import { type Static, type TSchema, Type } from 'typebox';

/**
 * Every object the API sends or receives. A schema with a `title` becomes a named
 * component in docs/openapi.json, so clients can generate matching types from it.
 */

const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);
const Id = (description: string) => Type.String({ description, minLength: 1, maxLength: 64 });
const Timestamp = Type.String({ description: 'ISO 8601 date and time, in UTC' });
const Seconds = Type.Number({ minimum: 0 });

export const ApiError = Type.Object(
  {
    error: Type.Object({
      code: Type.String({ description: 'Stable identifier for programs, such as `not_found`' }),
      message: Type.String({ description: 'Plain-English explanation, safe to show to a person' }),
    }),
  },
  { title: 'ApiError' },
);

export const Ok = Type.Object({ ok: Type.Literal(true) }, { title: 'Ok' });

// --- Server and accounts -------------------------------------------------------------------

export const ServerInfo = Type.Object(
  {
    name: Type.Literal('GhiniStreamy'),
    version: Type.String(),
    apiVersion: Type.Literal(1),
    setupRequired: Type.Boolean({ description: 'True until the first account has been created' }),
  },
  { title: 'ServerInfo' },
);

export const TvAppInfo = Type.Object(
  {
    build: Nullable(
      Type.Integer({ description: 'Its build number. Null when the server has no TV app yet.' }),
    ),
    bytes: Nullable(Type.Integer()),
  },
  { title: 'TvAppInfo' },
);

export const Away = Type.Object(
  {
    url: Nullable(
      Type.String({
        description: 'What to open away from home. Null when the server has no Tailscale address.',
      }),
    ),
  },
  { title: 'Away' },
);

export const User = Type.Object(
  {
    id: Id('User id'),
    username: Type.String(),
    displayName: Type.String(),
    color: Type.String({ description: 'Hex colour for the avatar, such as `#e2725b`' }),
    isAdmin: Type.Boolean(),
  },
  { title: 'User' },
);
export type User = Static<typeof User>;

const Username = Type.String({ minLength: 2, maxLength: 32, pattern: '^[A-Za-z0-9._-]+$' });
const Password = Type.String({ minLength: 8, maxLength: 200 });
const DisplayName = Type.String({ minLength: 1, maxLength: 40 });
const Color = Type.String({ pattern: '^#[0-9a-fA-F]{6}$' });

export const ClientKind = Type.Union([Type.Literal('web'), Type.Literal('tv')], {
  description:
    '`web` receives an HttpOnly cookie. `tv` receives a token to send as `Authorization: Bearer <token>`.',
});

export const SetupRequest = Type.Object(
  { username: Username, displayName: DisplayName, password: Password },
  { title: 'SetupRequest' },
);

export const SignupRequest = Type.Object(
  { username: Username, displayName: DisplayName, password: Password },
  { title: 'SignupRequest' },
);

/** An account someone has asked for, which an admin has yet to approve. */
export const Signup = Type.Object(
  { id: Id('Request id'), username: Type.String(), displayName: Type.String(), createdAt: Type.String() },
  { title: 'Signup' },
);
export type Signup = Static<typeof Signup>;

export const LoginRequest = Type.Object(
  {
    username: Type.String({ maxLength: 64 }),
    password: Type.String({ maxLength: 200 }),
    client: ClientKind,
    deviceName: Type.Optional(Type.String({ maxLength: 60, description: 'Shown in the list of devices' })),
  },
  { title: 'LoginRequest' },
);

export const LoginResponse = Type.Object(
  { user: User, token: Nullable(Type.String({ description: 'Only set when `client` is `tv`' })) },
  { title: 'LoginResponse' },
);

export const UpdateMeRequest = Type.Object(
  { displayName: Type.Optional(DisplayName), color: Type.Optional(Color) },
  { title: 'UpdateMeRequest' },
);

export const ChangePasswordRequest = Type.Object(
  { currentPassword: Type.String({ maxLength: 200 }), newPassword: Password },
  { title: 'ChangePasswordRequest' },
);

export const CreateUserRequest = Type.Object(
  {
    username: Username,
    displayName: DisplayName,
    password: Password,
    isAdmin: Type.Optional(Type.Boolean()),
  },
  { title: 'CreateUserRequest' },
);

export const Device = Type.Object(
  {
    id: Id('Device id'),
    name: Type.String(),
    client: ClientKind,
    createdAt: Timestamp,
    lastSeenAt: Timestamp,
    current: Type.Boolean({ description: 'True for the device making this request' }),
  },
  { title: 'Device' },
);

export const PairingStart = Type.Object(
  {
    code: Type.String({ description: 'Six characters for the TV to show on screen' }),
    secret: Type.String({ description: 'Kept by the TV and used to poll. Never show it.' }),
    expiresAt: Timestamp,
    pollIntervalSeconds: Type.Number(),
  },
  { title: 'PairingStart' },
);

export const PairingStatus = Type.Object(
  {
    status: Type.Union([Type.Literal('waiting'), Type.Literal('approved'), Type.Literal('expired')]),
    token: Nullable(Type.String({ description: 'Returned once, when `status` is `approved`' })),
    user: Nullable(User),
  },
  { title: 'PairingStatus' },
);

// --- Library -------------------------------------------------------------------------------

export const Artwork = Type.Object(
  { small: Type.String(), medium: Type.String(), large: Type.String() },
  {
    title: 'Artwork',
    description:
      'Paths on this server, needing the same sign-in as the API. Posters are about 342, 500 and 780 pixels wide, and backdrops 300, 780 and 1280. Photos and stills have fewer sizes, so `medium` and `large` can be the same.',
  },
);
export type Artwork = Static<typeof Artwork>;

export const WatchState = Type.Object(
  {
    positionSeconds: Seconds,
    durationSeconds: Seconds,
    watched: Type.Boolean(),
    updatedAt: Timestamp,
  },
  { title: 'WatchState', description: "The signed-in person's own progress" },
);
export type WatchState = Static<typeof WatchState>;

export const Quality = Type.Object(
  {
    resolution: Type.String({ description: 'Such as `4K`, `1080p`, `720p` or `SD`' }),
    hdr: Nullable(
      Type.String({ description: 'Such as `Dolby Vision`, `HDR10+`, `HDR10` or `HLG`. Null for SDR.' }),
    ),
  },
  { title: 'Quality' },
);
export type Quality = Static<typeof Quality>;

const titleFields = {
  id: Id('Title id'),
  title: Type.String(),
  year: Nullable(Type.Integer()),
  genres: Type.Array(Type.String()),
  certification: Nullable(
    Type.String({ description: 'Age rating for the configured country, such as `15`' }),
  ),
  rating: Nullable(Type.Number({ description: 'TMDB score out of 10' })),
  poster: Nullable(Artwork),
  backdrop: Nullable(Artwork),
  addedAt: Timestamp,
  matched: Type.Boolean({ description: 'False when details are only a guess from the file name' }),
};

export const Movie = Type.Object(
  {
    kind: Type.Literal('movie'),
    ...titleFields,
    runtimeMinutes: Nullable(Type.Integer()),
    quality: Nullable(Quality),
    watchState: Nullable(WatchState),
  },
  { title: 'Movie' },
);
export type Movie = Static<typeof Movie>;

export const Show = Type.Object(
  {
    kind: Type.Literal('show'),
    ...titleFields,
    seasonCount: Type.Integer(),
    episodeCount: Type.Integer({ description: 'Episodes on this server, not episodes ever made' }),
    watchedCount: Type.Integer(),
  },
  { title: 'Show' },
);
export type Show = Static<typeof Show>;

export const Episode = Type.Object(
  {
    kind: Type.Literal('episode'),
    id: Id('Episode id'),
    showId: Id('Show id'),
    showTitle: Type.String(),
    seasonNumber: Type.Integer({ description: '0 means specials' }),
    episodeNumber: Type.Integer(),
    title: Type.String(),
    overview: Nullable(Type.String()),
    airDate: Nullable(Type.String()),
    runtimeMinutes: Nullable(Type.Integer()),
    still: Nullable(Artwork),
    showPoster: Nullable(Artwork),
    showBackdrop: Nullable(Artwork),
    quality: Nullable(Quality),
    watchState: Nullable(WatchState),
  },
  { title: 'Episode' },
);
export type Episode = Static<typeof Episode>;

export const CastMember = Type.Object(
  { name: Type.String(), character: Nullable(Type.String()), photo: Nullable(Artwork) },
  { title: 'CastMember' },
);
export type CastMember = Static<typeof CastMember>;

export const Track = Type.Object(
  {
    id: Type.String({ description: 'Pass back when starting playback' }),
    label: Type.String({ description: 'Ready to show, such as `English (5.1)`' }),
    language: Nullable(Type.String({ description: 'Language code from the file, such as `eng`' })),
    codec: Type.String(),
    default: Type.Boolean(),
    forced: Type.Boolean(),
    position: Nullable(
      Type.Integer({
        description:
          'Place among the tracks of the same type inside the original file, from 0. Null for a separate file, such as an .srt.',
      }),
    ),
  },
  { title: 'Track' },
);
export type Track = Static<typeof Track>;

export const MediaFile = Type.Object(
  {
    id: Id('File id'),
    fileName: Type.String(),
    container: Type.String(),
    sizeBytes: Type.Number(),
    durationSeconds: Seconds,
    width: Type.Integer(),
    height: Type.Integer(),
    videoCodec: Type.String(),
    quality: Quality,
    audioTracks: Type.Array(Track),
    subtitleTracks: Type.Array(Track),
  },
  { title: 'MediaFile' },
);
export type MediaFile = Static<typeof MediaFile>;

const detailFields = {
  overview: Nullable(Type.String()),
  tagline: Nullable(Type.String()),
  originalTitle: Nullable(Type.String()),
  cast: Type.Array(CastMember),
  directors: Type.Array(Type.String({ description: 'Directors of a film, or creators of a show' })),
};

const Favorite = Type.Boolean({ description: "Whether it is in the signed-in person's favorites" });

export const MovieDetail = Type.Object(
  { ...Movie.properties, ...detailFields, favorite: Favorite, files: Type.Array(MediaFile) },
  { title: 'MovieDetail' },
);
export type MovieDetail = Static<typeof MovieDetail>;

export const Season = Type.Object(
  {
    seasonNumber: Type.Integer(),
    name: Type.String(),
    overview: Nullable(Type.String()),
    poster: Nullable(Artwork),
    episodes: Type.Array(Episode),
  },
  { title: 'Season' },
);

export const ShowDetail = Type.Object(
  {
    ...Show.properties,
    ...detailFields,
    favorite: Favorite,
    seasons: Type.Array(Season),
    nextEpisode: Nullable(Episode),
  },
  { title: 'ShowDetail', description: '`nextEpisode` is what a Play button on the show should start' },
);
export type ShowDetail = Static<typeof ShowDetail>;

export const EpisodeDetail = Type.Object(
  {
    ...Episode.properties,
    files: Type.Array(MediaFile),
    previousEpisodeId: Nullable(Type.String()),
    nextEpisodeId: Nullable(Type.String()),
  },
  { title: 'EpisodeDetail' },
);
export type EpisodeDetail = Static<typeof EpisodeDetail>;

const page = <T extends TSchema>(item: T, title: string) =>
  Type.Object(
    { items: Type.Array(item), total: Type.Integer({ description: 'Matches across all pages' }) },
    { title },
  );
export const MoviePage = page(Movie, 'MoviePage');
export const ShowPage = page(Show, 'ShowPage');

const paging = {
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200, default: 60 })),
  offset: Type.Optional(Type.Integer({ minimum: 0, default: 0 })),
};

export const TitleQuery = Type.Object({
  sort: Type.Optional(
    Type.Union(
      [
        Type.Literal('title'),
        Type.Literal('added'),
        Type.Literal('year'),
        Type.Literal('rating'),
        Type.Literal('random'),
      ],
      { default: 'title', description: '`title` runs A to Z. The others run newest or highest first.' },
    ),
  ),
  genre: Type.Optional(Type.String({ maxLength: 60 })),
  watched: Type.Optional(Type.Boolean({ description: 'Leave out for everything' })),
  ...paging,
});

export const SearchResults = Type.Object(
  { movies: Type.Array(Movie), shows: Type.Array(Show), episodes: Type.Array(Episode) },
  { title: 'SearchResults' },
);

export const Home = Type.Object(
  {
    continueWatching: Type.Array(Type.Union([Movie, Episode]), {
      description: 'Part-watched films and episodes, most recent first',
    }),
    nextUp: Type.Array(Episode, { description: 'The next episode of each show in progress' }),
    recentMovies: Type.Array(Movie),
    recentShows: Type.Array(Show),
  },
  { title: 'Home' },
);
export type Home = Static<typeof Home>;

// --- Content warnings ----------------------------------------------------------------------

export const Topic = Type.Object(
  {
    id: Type.Integer(),
    name: Type.String({ description: 'Such as `A dog dies`' }),
    keywords: Type.String({ description: 'Other words for it, to search in' }),
  },
  { title: 'Topic' },
);
export type Topic = Static<typeof Topic>;

export const Triggers = Type.Object(
  {
    available: Type.Boolean({ description: 'False until an admin has added a DoesTheDogDie.com key' }),
    topics: Type.Array(Topic, { description: 'Everything that can be chosen' }),
    chosen: Type.Array(Type.Integer(), { description: 'Topic ids. Empty means the warnings are off.' }),
  },
  { title: 'Triggers' },
);
export type Triggers = Static<typeof Triggers>;

export const ChooseTriggersRequest = Type.Object(
  { topicIds: Type.Array(Type.Integer({ minimum: 0 }), { maxItems: 100 }) },
  { title: 'ChooseTriggersRequest' },
);

export const Moment = Type.Object(
  {
    seasonNumber: Nullable(Type.Integer()),
    episodeNumber: Nullable(Type.Integer()),
    seconds: Nullable(
      Type.Integer({ description: 'Roughly when it starts. Versions of a film can differ.' }),
    ),
    untilSeconds: Nullable(Type.Integer({ description: 'When it is over' })),
    cue: Nullable(Type.String({ description: 'What happens just before, as someone wrote it' })),
    comment: Nullable(Type.String({ description: 'What someone wrote about it' })),
  },
  { title: 'Moment' },
);
export type Moment = Static<typeof Moment>;

export const WarningComment = Type.Object(
  {
    text: Type.String(),
    saysNo: Type.Boolean({ description: 'Written by someone who voted no' }),
    seasonNumber: Nullable(Type.Integer()),
    episodeNumber: Nullable(Type.Integer()),
  },
  { title: 'WarningComment' },
);
export type WarningComment = Static<typeof WarningComment>;

export const Warning = Type.Object(
  {
    topicId: Type.Integer(),
    name: Type.String(),
    answer: Type.Union(
      [Type.Literal('yes'), Type.Literal('unclear'), Type.Literal('unknown'), Type.Literal('no')],
      { description: '`unclear`: few votes, or people disagree. `unknown`: nobody has voted.' },
    ),
    yesVotes: Type.Integer(),
    noVotes: Type.Integer(),
    moments: Nullable(
      Type.Array(Moment, { description: 'Null when not asked for, or when they could not be looked up' }),
    ),
    comments: Nullable(
      Type.Array(WarningComment, {
        description:
          'What else people wrote, the most helpful first. The text often says when it happens. Null when `moments` is.',
      }),
    ),
  },
  { title: 'Warning' },
);
export type Warning = Static<typeof Warning>;

export const TitleWarnings = Type.Object(
  {
    state: Type.Union(
      [Type.Literal('off'), Type.Literal('ready'), Type.Literal('unlisted'), Type.Literal('unavailable')],
      {
        description:
          '`off`: this person chose nothing, so show nothing. `unlisted`: the site does not have this title. `unavailable`: it could not be checked, so ask again in a while.',
      },
    ),
    message: Nullable(Type.String({ description: 'Why nothing is known, when not `ready`' })),
    url: Nullable(Type.String({ description: 'Its page on DoesTheDogDie.com' })),
    warnings: Type.Array(Warning, { description: 'The most worrying first. Empty when `unavailable`.' }),
  },
  { title: 'TitleWarnings' },
);
export type TitleWarnings = Static<typeof TitleWarnings>;

export const WarningMark = Type.Object(
  {
    name: Type.String({ description: 'Such as `A dog dies`' }),
    seconds: Type.Integer({ description: 'Roughly when it starts' }),
    untilSeconds: Nullable(
      Type.Integer({ description: 'The end of it, or the latest time anyone gave. Null for a single time.' }),
    ),
  },
  { title: 'WarningMark' },
);
export type WarningMark = Static<typeof WarningMark>;

export const WarningMarks = Type.Object(
  {
    state: Type.Union([Type.Literal('off'), Type.Literal('ready'), Type.Literal('unavailable')], {
      description:
        '`off`: this person chose nothing, so show nothing. `unavailable`: not everything could be checked, so ask again in a while.',
    }),
    marks: Type.Array(WarningMark, { description: 'In the order they happen' }),
    untimed: Type.Array(Type.String(), {
      description: 'Chosen things that may be in it, with no time known. They are not marked.',
    }),
  },
  { title: 'WarningMarks' },
);
export type WarningMarks = Static<typeof WarningMarks>;

// --- Playback ------------------------------------------------------------------------------

export const Capabilities = Type.Object(
  {
    containers: Type.Array(Type.String(), {
      description: 'File types the player opens directly, such as `mp4`, `mkv`, `webm`, `ts`',
    }),
    videoCodecs: Type.Array(Type.String(), {
      description: 'Any of `h264`, `hevc`, `av1`, `vp9`, `mpeg2video`',
    }),
    audioCodecs: Type.Array(Type.String(), {
      description: 'Any of `aac`, `mp3`, `ac3`, `eac3`, `flac`, `opus`, `dts`, `truehd`',
    }),
    hdr: Type.Array(Type.Union([Type.Literal('hdr10'), Type.Literal('hlg'), Type.Literal('dolby-vision')]), {
      description: 'HDR kinds the screen can show. Leave empty for an ordinary screen.',
    }),
    tenBitH264: Type.Optional(Type.Boolean({ default: false })),
    maxHeight: Type.Optional(
      Type.Integer({ minimum: 144, description: 'Largest picture height to send, such as 1080' }),
    ),
    maxBitrateKbps: Type.Optional(
      Type.Integer({ minimum: 200, description: 'Useful on mobile data. Leave out at home.' }),
    ),
    maxAudioChannels: Type.Optional(Type.Integer({ minimum: 1, maximum: 8, default: 2 })),
    switchesTracks: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          'True when the player can pick any audio or subtitle track inside the original file by itself. ExoPlayer can, browsers cannot.',
      }),
    ),
    imageSubtitles: Type.Optional(
      Type.Boolean({
        default: false,
        description: 'True when the player can draw picture-based subtitles (PGS, VobSub) by itself',
      }),
    ),
  },
  { title: 'Capabilities' },
);
export type Capabilities = Static<typeof Capabilities>;

export const Download = Type.Object(
  {
    state: Type.Union(
      [
        Type.Literal('none'),
        Type.Literal('waiting'),
        Type.Literal('preparing'),
        Type.Literal('ready'),
        Type.Literal('failed'),
      ],
      {
        description:
          '`none`: nobody has asked for it yet. `waiting`: another one is being prepared first. `ready`: fetch `url`.',
      },
    ),
    percent: Nullable(Type.Integer({ minimum: 0, maximum: 100, description: 'While `preparing`' })),
    secondsLeft: Nullable(Type.Integer({ description: 'A rough guess, once there is enough to go on' })),
    url: Nullable(
      Type.String({
        description: 'An MP4 that iPhones can keep. It needs no cookie or header. Do not store it.',
      }),
    ),
    bytes: Nullable(Type.Integer({ description: 'When `ready`' })),
    message: Nullable(Type.String({ description: 'What went wrong, when `failed`' })),
  },
  { title: 'Download' },
);
export type Download = Static<typeof Download>;

export const StartPlaybackRequest = Type.Object(
  {
    itemId: Id('Movie or episode id'),
    fileId: Type.Optional(Id('A particular file. Leave out to let the server choose the best one.')),
    audioTrackId: Type.Optional(Type.String({ maxLength: 20 })),
    subtitleTrackId: Type.Optional(Type.String({ maxLength: 20, description: 'Leave out for no subtitles' })),
    startSeconds: Type.Optional(
      Type.Number({ minimum: 0, description: 'Leave out to resume where this person stopped' }),
    ),
    capabilities: Capabilities,
  },
  { title: 'StartPlaybackRequest' },
);

export const SubtitleTrack = Type.Object(
  {
    ...Track.properties,
    url: Nullable(Type.String({ description: 'WebVTT file. Null for picture-based subtitles.' })),
  },
  { title: 'SubtitleTrack' },
);

export const Playback = Type.Object(
  {
    id: Id('Playback id'),
    itemId: Type.String(),
    fileId: Type.String(),
    method: Type.Union([Type.Literal('direct'), Type.Literal('remux'), Type.Literal('transcode')], {
      description:
        '`direct` sends the original file. `remux` repackages it without losing picture quality. `transcode` converts the picture.',
    }),
    reasons: Type.Array(Type.String(), { description: 'Plain-English reasons when it is not `direct`' }),
    url: Type.String({
      description:
        'Play this. It needs no cookie or header, and stops working when playback ends, so do not store it.',
    }),
    mimeType: Type.String({ description: '`application/vnd.apple.mpegurl` for HLS, or the file type' }),
    startSeconds: Type.Number({ description: 'Seek here first. The timeline always covers the whole film.' }),
    durationSeconds: Seconds,
    audioTracks: Type.Array(Track),
    audioTrackId: Nullable(Type.String()),
    subtitleTracks: Type.Array(SubtitleTrack),
    subtitleTrackId: Nullable(Type.String()),
    subtitleDelivery: Type.Union(
      [Type.Literal('none'), Type.Literal('external'), Type.Literal('embedded'), Type.Literal('burned-in')],
      {
        description:
          '`external`: load the WebVTT url (HLS playlists also list it). `embedded`: pick the track inside the file. `burned-in`: already part of the picture.',
      },
    ),
  },
  { title: 'Playback' },
);
export type Playback = Static<typeof Playback>;

export const PlaybackProgressRequest = Type.Object(
  { positionSeconds: Seconds, paused: Type.Optional(Type.Boolean()) },
  { title: 'PlaybackProgressRequest' },
);

export const SetWatchedRequest = Type.Object({ watched: Type.Boolean() }, { title: 'SetWatchedRequest' });

export const SetFavoriteRequest = Type.Object({ favorite: Type.Boolean() }, { title: 'SetFavoriteRequest' });

// --- Groups --------------------------------------------------------------------------------

export const GroupName = Type.String({ minLength: 1, maxLength: 40, pattern: '\\S' });

export const Group = Type.Object(
  {
    id: Id('Group id'),
    name: Type.String(),
    ownerId: Type.String({ description: 'The member who can invite, remove, rename and delete' }),
    members: Type.Array(User, { description: 'In the order they joined' }),
    invited: Type.Array(User, { description: 'Invited, and yet to answer' }),
  },
  { title: 'Group' },
);
export type Group = Static<typeof Group>;

export const Invitation = Type.Object(
  {
    groupId: Type.String(),
    name: Type.String(),
    invitedBy: Nullable(User),
    members: Type.Array(User),
  },
  { title: 'Invitation' },
);
export type Invitation = Static<typeof Invitation>;

export const Groups = Type.Object(
  {
    groups: Type.Array(Group),
    invitations: Type.Array(Invitation),
    watching: Nullable(Type.String({ description: 'The group this device is watching as' })),
  },
  { title: 'Groups' },
);

export const GroupRequest = Type.Object({ name: GroupName }, { title: 'GroupRequest' });

export const InviteRequest = Type.Object(
  { username: Type.String({ minLength: 1, maxLength: 32 }) },
  { title: 'InviteRequest' },
);

export const WatchingRequest = Type.Object(
  { groupId: Nullable(Type.String({ maxLength: 64 })) },
  { title: 'WatchingRequest' },
);

export const HistoryRequest = Type.Object(
  { username: Type.String({ maxLength: 32 }), password: Type.String({ maxLength: 200 }) },
  { title: 'HistoryRequest' },
);

export const HistoryResponse = Type.Object(
  { watched: Type.Integer(), favorites: Type.Integer() },
  { title: 'HistoryResponse' },
);

// --- Swiping -------------------------------------------------------------------------------

export const SwipeFilters = Type.Object(
  {
    genres: Type.Optional(Type.Array(Type.String({ maxLength: 60 }), { description: 'Any of these' })),
    maxRuntimeMinutes: Type.Optional(Type.Integer({ minimum: 1 })),
    unwatchedOnly: Type.Optional(
      Type.Boolean({ description: 'Leave out films anyone taking part has watched' }),
    ),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 1000, description: 'Most films in the round' })),
  },
  { title: 'SwipeFilters' },
);
export type SwipeFilters = Static<typeof SwipeFilters>;

export const SwipeRound = Type.Object(
  {
    id: Id('Round id'),
    status: Type.Union([Type.Literal('open'), Type.Literal('closed')]),
    createdAt: Timestamp,
    createdBy: Type.String(),
    group: Nullable(Type.Object({ id: Type.String(), name: Type.String() })),
    filters: SwipeFilters,
    cardCount: Type.Integer(),
    matchCount: Type.Integer(),
    participants: Type.Array(
      Type.Object({
        user: User,
        votedCount: Type.Integer({ description: 'How far through they are. Their choices stay secret.' }),
        finished: Type.Boolean(),
      }),
    ),
  },
  { title: 'SwipeRound' },
);
export type SwipeRound = Static<typeof SwipeRound>;

export const CreateSwipeRoundRequest = Type.Object(
  {
    groupId: Id('The group the matches go to'),
    participantIds: Type.Optional(
      Type.Array(Id('User id'), {
        minItems: 2,
        maxItems: 20,
        description: 'Members swiping this time, including you. Leave out for the whole group.',
      }),
    ),
    filters: Type.Optional(SwipeFilters),
  },
  { title: 'CreateSwipeRoundRequest' },
);

export const SwipeCard = Type.Object(
  { ...Movie.properties, overview: Nullable(Type.String()), cast: Type.Array(CastMember) },
  { title: 'SwipeCard' },
);
export type SwipeCard = Static<typeof SwipeCard>;

export const SwipeCards = Type.Object(
  { cards: Type.Array(SwipeCard), remaining: Type.Integer() },
  { title: 'SwipeCards' },
);

export const VoteRequest = Type.Object(
  { like: Type.Boolean({ description: 'True for a swipe right' }) },
  { title: 'VoteRequest' },
);

export const VoteResponse = Type.Object(
  {
    matched: Type.Boolean({ description: 'True when this vote completed a match' }),
    round: SwipeRound,
  },
  { title: 'VoteResponse' },
);

// --- Needs checking ------------------------------------------------------------------------

export const MetadataResult = Type.Object(
  {
    tmdbId: Type.Integer(),
    kind: Type.Union([Type.Literal('movie'), Type.Literal('show')]),
    title: Type.String(),
    year: Nullable(Type.Integer()),
    overview: Nullable(Type.String()),
    poster: Nullable(Artwork),
  },
  { title: 'MetadataResult' },
);
export type MetadataResult = Static<typeof MetadataResult>;

export const Guess = Type.Object(
  {
    kind: Type.Union([Type.Literal('movie'), Type.Literal('show')]),
    title: Type.String(),
    year: Nullable(Type.Integer()),
    seasonNumber: Nullable(Type.Integer()),
    episodeNumbers: Type.Array(Type.Integer()),
  },
  { title: 'Guess', description: 'What the file name appears to say' },
);
export type Guess = Static<typeof Guess>;

export const InboxItem = Type.Object(
  {
    id: Id('Inbox item id'),
    fileName: Type.String({ description: 'Path inside the Inbox folder' }),
    sizeBytes: Type.Number(),
    status: Type.Union(
      [
        Type.Literal('arriving'),
        Type.Literal('needs-checking'),
        Type.Literal('filing'),
        Type.Literal('failed'),
      ],
      { description: '`arriving` means the file is still being copied in' },
    ),
    reason: Nullable(Type.String({ description: 'Why a person is needed, in plain English' })),
    guess: Nullable(Guess),
    suggestions: Type.Array(MetadataResult),
  },
  { title: 'InboxItem' },
);
export type InboxItem = Static<typeof InboxItem>;

export const Review = Type.Object(
  {
    inbox: Type.Array(InboxItem),
    titles: Type.Array(
      Type.Object({
        id: Type.String(),
        kind: Type.Union([Type.Literal('movie'), Type.Literal('show')]),
        title: Type.String(),
        year: Nullable(Type.Integer()),
        fileNames: Type.Array(Type.String()),
      }),
      { description: 'Titles in the library that could not be identified' },
    ),
  },
  { title: 'Review' },
);

export const FileInboxItemRequest = Type.Object(
  {
    kind: Type.Union([Type.Literal('movie'), Type.Literal('show')]),
    tmdbId: Type.Optional(Type.Integer({ minimum: 1 })),
    title: Type.Optional(
      Type.String({ minLength: 1, maxLength: 200, description: 'Needed when there is no `tmdbId`' }),
    ),
    year: Type.Optional(Type.Integer({ minimum: 1870, maximum: 2200 })),
    seasonNumber: Type.Optional(Type.Integer({ minimum: 0, maximum: 999 })),
    episodeNumbers: Type.Optional(
      Type.Array(Type.Integer({ minimum: 0, maximum: 9999 }), { minItems: 1, maxItems: 20 }),
    ),
  },
  { title: 'FileInboxItemRequest' },
);
export type FileInboxItemRequest = Static<typeof FileInboxItemRequest>;

export const MatchTitleRequest = Type.Object(
  { tmdbId: Type.Integer({ minimum: 1 }) },
  { title: 'MatchTitleRequest' },
);

// --- Admin ---------------------------------------------------------------------------------

export const Settings = Type.Object(
  {
    tmdbConfigured: Type.Boolean({ description: 'Whether posters and descriptions can be fetched' }),
    language: Type.String({ description: 'For titles and descriptions, such as `en-GB`' }),
    country: Type.String({ description: 'For age ratings, such as `GB`' }),
    warningsConfigured: Type.Boolean({ description: 'Whether content warnings can be looked up' }),
  },
  { title: 'Settings' },
);

export const UpdateSettingsRequest = Type.Object(
  {
    tmdbToken: Type.Optional(
      Type.String({ maxLength: 1000, description: 'TMDB "API Read Access Token". Empty removes it.' }),
    ),
    language: Type.Optional(Type.String({ pattern: '^[a-z]{2}(-[A-Z]{2})?$' })),
    country: Type.Optional(Type.String({ pattern: '^[A-Z]{2}$' })),
    warningsKey: Type.Optional(
      Type.String({ maxLength: 1000, description: 'DoesTheDogDie.com API key. Empty removes it.' }),
    ),
  },
  { title: 'UpdateSettingsRequest' },
);

const Folder = Type.Object({ path: Type.String(), name: Type.String() });

export const FolderListing = Type.Object(
  {
    path: Nullable(Type.String({ description: 'Null for the list of places to start from' })),
    name: Nullable(Type.String()),
    parent: Nullable(Type.String({ description: 'Null when going up leads to the list of places' })),
    videoCount: Type.Integer({ description: 'Videos directly in this folder, not in the folders inside it' }),
    unavailable: Nullable(
      Type.String({ description: 'Why this folder cannot be added, in plain English. Null when it can.' }),
    ),
    folders: Type.Array(Folder),
  },
  { title: 'FolderListing' },
);
export type FolderListing = Static<typeof FolderListing>;

export const ServerStatus = Type.Object(
  {
    version: Type.String(),
    scan: Type.Object({
      running: Type.Boolean(),
      filesDone: Type.Integer(),
      filesTotal: Type.Integer(),
      lastFinishedAt: Nullable(Timestamp),
      problems: Type.Array(Type.Object({ path: Type.String(), message: Type.String() })),
    }),
    mediaFolders: Type.Array(
      Type.Object({
        path: Type.String(),
        name: Type.String({ description: 'What to call it on screen' }),
        removable: Type.Boolean({ description: 'True when it was added in the settings' }),
        available: Type.Boolean({ description: 'False when the drive is unplugged' }),
        freeBytes: Nullable(Type.Number()),
        totalBytes: Nullable(Type.Number()),
      }),
    ),
    inboxFolder: Nullable(Type.String()),
    videoEncoder: Type.String({ description: '`software`, or the graphics chip method in use' }),
    activePlaybacks: Type.Array(
      Type.Object({
        id: Type.String(),
        userName: Type.String(),
        itemTitle: Type.String(),
        method: Type.String(),
        positionSeconds: Seconds,
      }),
    ),
    counts: Type.Object({ movies: Type.Integer(), shows: Type.Integer(), episodes: Type.Integer() }),
  },
  { title: 'ServerStatus' },
);
export type ServerStatus = Static<typeof ServerStatus>;

export const Updates = Type.Object(
  {
    version: Type.String({ description: 'The version that is running' }),
    updatedAt: Nullable(Timestamp),
    automatic: Nullable(
      Type.Boolean({ description: 'Null when setup.sh has not set up automatic updates on this server' }),
    ),
    state: Type.Union(
      [Type.Literal('current'), Type.Literal('waiting'), Type.Literal('needs-setup'), Type.Literal('failed')],
      {
        description:
          '`waiting` for nobody to be using the server, `needs-setup` when setup.sh has to be run again for the ' +
          'new version, or `failed` when it did not work and the server went back to this one.',
      },
    ),
    newVersion: Nullable(Type.String({ description: 'The version that `state` is about' })),
    checkedAt: Nullable(Type.String({ description: 'When it last managed to look for a new version' })),
  },
  { title: 'Updates' },
);
export type Updates = Static<typeof Updates>;

const Tally = Type.Array(Type.Object({ name: Type.String(), files: Type.Integer() }));

export const FormatReport = Type.Object(
  {
    generatedAt: Timestamp,
    fileCount: Type.Integer(),
    totalBytes: Type.Number(),
    totalHours: Type.Number(),
    containers: Tally,
    videoCodecs: Tally,
    resolutions: Tally,
    hdr: Tally,
    audioCodecs: Tally,
    subtitleFormats: Tally,
    playability: Type.Array(
      Type.Object({
        device: Type.String(),
        direct: Type.Integer(),
        remux: Type.Integer(),
        transcode: Type.Integer(),
      }),
      { description: 'Estimates from typical devices, not measurements' },
    ),
    unreadable: Type.Array(Type.Object({ path: Type.String(), message: Type.String() })),
  },
  { title: 'FormatReport' },
);
export type FormatReport = Static<typeof FormatReport>;

// --- Live events ---------------------------------------------------------------------------

export const LiveEvent = Type.Union(
  [
    Type.Object({ type: Type.Literal('library.changed') }),
    Type.Object({ type: Type.Literal('review.changed') }),
    Type.Object({ type: Type.Literal('groups.changed') }),
    Type.Object({ type: Type.Literal('signups.changed') }, { description: 'Only sent to admins' }),
    Type.Object({ type: Type.Literal('swipe.round'), round: SwipeRound }),
    Type.Object({ type: Type.Literal('swipe.match'), roundId: Type.String(), movie: Movie }),
  ],
  { title: 'LiveEvent' },
);
export type LiveEvent = Static<typeof LiveEvent>;
