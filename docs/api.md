# The GhiniStreamy API

This is the guide for anyone building an app against the server. The exact fields are in
[openapi.json](openapi.json), which is generated from `server/src/api/contract.ts` and checked by the tests.

Generate types instead of writing them by hand:

- **TypeScript:** `npx openapi-typescript docs/openapi.json -o web/src/api/schema.d.ts`
- **Kotlin:** use an OpenAPI generator, or copy the few objects the TV app needs

## Basics

- Everything is under `/api/v1`, and sends and receives JSON.
- `GET /server` needs no sign-in. Use it to check the address and whether `setupRequired` is true.
- Errors look like `{ "error": { "code": "not_found", "message": "That film is not in the library." } }`.
  The message can be shown to a person.
- Times are UTC. Durations and positions are in seconds.
- Paths in responses, such as artwork and video, are relative to the server's address.
- Changes to version 1 only ever add things. Ignore fields you do not recognise.

## Signing in

**Web app.** `POST /auth/login` with `client: "web"` sets an HttpOnly cookie, so there is no token to store.
The server hosts the web app itself, so requests are same-origin. In development, proxy `/api` and `/stream`
to the server.

**TV app.** Pair instead of typing a password with a remote:

1. The TV calls `POST /auth/pairing` and shows the six-character `code`.
2. The person types the code into the web app, which calls `POST /auth/pairing/approve`.
3. The TV polls `POST /auth/pairing/poll` with its `secret` until `status` is `approved`, then stores `token`.
4. It sends `Authorization: Bearer <token>` on every request, including artwork.

Each person has their own account, and progress belongs to the account. For a "who's watching?" screen on a
shared TV, pair once for each person and keep both tokens. A `401` means the token no longer works, so pair again.

**Asking for an account.** `POST /signups` asks for one, and needs no sign-in. Until an admin approves it, signing in
with that name and password answers `403 awaiting_approval`. Admins use `GET /signups`,
`POST /signups/{id}/approve` and `DELETE /signups/{id}`, and are sent a `signups.changed` live event.

**Away from home.** `GET /away` gives the address to open with Tailscale switched on, or null.

## Browsing

| Screen | Request |
| --- | --- |
| Home | `GET /home` |
| Films and shows | `GET /movies`, `GET /shows`, with `sort`, `genre`, `watched`, `limit` and `offset` |
| Film page | `GET /movies/{id}` |
| Show page | `GET /shows/{id}`, with every season and episode |
| Search | `GET /search?q=` |
| Favorites | `GET /favorites`, films and shows together |

`poster`, `backdrop`, `overview` and most other details can be `null`, because some files cannot be identified.
Design for a title with no artwork.

`PUT /titles/{id}/favorite` adds a film or a whole show to the signed-in person's favorites, or takes it out. The film
and show pages say in `favorite` whether it is there. Seasons and episodes cannot be favorites.

If the app shows TMDB information, its About or Credits screen must carry an approved TMDB logo and the words
"This product uses the TMDB API but is not endorsed or certified by TMDB."

## Content warnings

Optional, and private to each person. `GET /triggers` lists what can be chosen and what this person chose, and
`PUT /triggers` saves their choices. `GET /titles/{id}/warnings` answers for a film or a whole show.
`GET /items/{id}/warning-marks` is for the player: when they happen in a film or episode, read from what people wrote,
so approximate and often missing.

- `state: "off"` means the person chose nothing. Show nothing.
- **Only an `answer` of `no` in a `ready` answer means that people voted no.** Show everything else as a warning or
  as not known: `unclear`, `unknown`, `unlisted`, `unavailable`, and a request that failed.
- With `moments=true` each warning has `moments`, which have a time or an episode, and `comments`, the rest of what
  people wrote. Most people write the time in the comment, so show both, and mark a comment that `saysNo`.
- Show the number of votes, and "Powered by DoesTheDogDie.com" wherever the votes appear, with a link where possible.
- Copies of the votes are kept for at most 28 days, outside the database and its backups, because of
  [their terms](https://www.doesthedogdie.com/api/terms).

## Playing something

1. `POST /playbacks` with the item and what this device can play. The server answers with a `url`.
2. Open `url` and seek to `startSeconds`. When `mimeType` is `application/vnd.apple.mpegurl` it is HLS.
   Safari and ExoPlayer play that directly, and other browsers need hls.js.
3. `POST /playbacks/{id}/progress` every 10 seconds, and on pause and seek. Keep sending it while paused.
4. `POST /playbacks/{id}/stop` when finished.

The timeline always covers the whole film, so seeking works normally in all three methods. If `url` starts
answering 404 the playback has ended, for example after a phone slept. Start a new one at the same position.

To change audio track or quality, start a new playback with a new `audioTrackId` or `maxHeight`, then stop the
old one. A player with `switchesTracks: true` can change audio itself when `method` is `direct`.

**Subtitles.** Text subtitles have a WebVTT `url`. HLS playlists list the same tracks. Picture-based subtitles
have no `url` and need `subtitleTrackId` in the request. The server draws them onto the video unless the player
sets `imageSubtitles`. Sending the chosen `subtitleTrackId` is right in every case; read `subtitleDelivery` to see
what to do with it. The first request for a subtitle file can take a while on a large film, since the server has
to read through the film to collect it.

### Starting points for capabilities

Detect these on the device where possible. `MediaCapabilities.decodingInfo()` and `canPlayType()` help in
browsers, and `MediaCodecList`, `AudioCapabilities` and `Display.getHdrCapabilities()` help on Google TV.

```jsonc
// Safari on a recent iPhone
{ "containers": ["mp4"], "videoCodecs": ["h264", "hevc"], "audioCodecs": ["aac", "mp3", "ac3", "eac3", "flac"],
  "hdr": ["hdr10", "hlg", "dolby-vision"], "maxAudioChannels": 6 }

// Chrome on a laptop
{ "containers": ["mp4", "webm"], "videoCodecs": ["h264", "vp9", "av1"],
  "audioCodecs": ["aac", "mp3", "flac", "opus"], "hdr": [], "maxAudioChannels": 2 }

// Google TV with ExoPlayer
{ "containers": ["mp4", "mkv", "webm", "ts"], "videoCodecs": ["h264", "hevc", "av1", "vp9", "mpeg2video"],
  "audioCodecs": ["aac", "mp3", "ac3", "eac3", "flac", "opus"], "hdr": ["hdr10", "hlg", "dolby-vision"],
  "maxAudioChannels": 6, "switchesTracks": true, "imageSubtitles": true }
```

## Downloading to a phone

`POST /items/{id}/download` prepares a film or episode as an MP4 that iPhones can keep in Photos, and
`GET` on the same address follows it until `state` is `ready`. Then open `url`, which downloads the file.

- A file that already suits an iPhone is ready at once. Otherwise the server makes a copy, one at a time. Only a
  picture that iPhones cannot play, or that would fill the phone, is converted, to 1080p at most.
- The copy has the main sound track and no subtitles.
- Copies are deleted a day after they were last fetched, and never touch the film drive.

## Group accounts

A group, such as a couple or a family, has no password and cannot be signed in to. People sign in as themselves.

- `POST /groups` makes one. Its first member is in charge: only they can invite, remove, rename and delete.
- `POST /groups/{id}/invitations` takes a `username`. The person joins only with `POST /groups/{id}/accept`.
- `PUT /auth/watching` with a `groupId` makes **this device** use the group's history, favorites and content
  warnings until changed. `null` goes back to the person's own. Swiping is always the person.
- `POST /groups/{id}/history` copies an account's history into the group, given that account's password.
- `GET /groups` lists your groups and invitations, and says which one the device is watching as.

Only an admin can list everyone with `GET /users`.

## Swiping

1. `POST /swipe/rounds` with a `groupId`, optional `participantIds` (members; all of them by default) and filters.
2. `GET /swipe/rounds/{id}/cards` returns the next films. Ask for more when few are left.
3. `PUT /swipe/rounds/{id}/votes/{movieId}` with `like`. `matched: true` means this swipe made a match.
4. `GET /groups/{id}/matches` lists everything the group has matched on.

Everyone sees the same films in the same order. The API never reveals how another person voted, only how far
they have got, until there is a match. A round lasts until someone closes it, so people need not be there at
once. Matches can be seen by the group's members and nobody else.

## Live updates

`GET /events` is a server-sent events stream. Each message's data is JSON with a `type`:

| Type | Meaning |
| --- | --- |
| `groups.changed` | A group or invitation of yours changed. |
| `signups.changed` | Admins only: someone asked for an account, or a request was answered. |
| `swipe.round` | A round you are in started, moved on or closed. Includes the round. |
| `swipe.match` | A new match. Includes the film. |
| `library.changed` | Films or shows were added, removed or corrected. Refetch what is on screen. |
| `review.changed` | The "needs checking" list changed. |

Events sent while disconnected are not repeated, so refetch after reconnecting.

## Trying it without a real library

`npm run demo` in `server/` creates a small made-up library with real playable videos, posters and two accounts,
then starts the server. See [server/README.md](../server/README.md).
