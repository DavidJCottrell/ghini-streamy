# The GhiniStreamy server

It keeps track of the films and shows on a drive, sends them to the apps, and looks after accounts, progress and
swiping. The apps use [its API](../docs/api.md).

## Try the demo

You need [Node.js](https://nodejs.org) 22.13 or newer and [FFmpeg](https://ffmpeg.org).

```sh
cd server
npm install
npm run demo
```

This makes a small library of made-up films with test-pattern videos, which takes about a minute the first time.
It then runs at `http://localhost:8787`, and other devices on the network can reach it too.

| Username | Password | |
| --- | --- | --- |
| `alex` | `demo-password` | Admin |
| `sam` | `demo-password` | |

The demo includes films that need each kind of conversion, a file waiting in the Inbox, and a film that could not
be identified. Delete `server/demo-data` to start afresh.

## See what formats a drive holds

This only reads the drive, and it works on any computer with Node.js and FFmpeg:

```sh
npm run report -- "/path/to/the/drive"
```

It prints a summary and saves `format-report.json`. The report has file names only for videos it could not read.

## Run it for real

On a laptop with a fresh Ubuntu Server, this sets everything up. Running it again updates to the latest version.

```sh
curl -fsSLO https://raw.githubusercontent.com/DavidJCottrell/ghini-streamy/main/setup.sh
sudo bash setup.sh
```

It connects the film drive for reading only. `sudo bash setup.sh --inbox` allows writing too, which the Inbox needs.
`--films /srv/films` uses a folder on the computer instead of a drive, and later runs remember it. It first checks that
everything on the drive was copied there. `--films drive` goes back.

### Watching away from home

```sh
sudo bash setup.sh --away
```

This says which two changes the router needs, waits, and then checks them. Afterwards the app opens in any browser at
`https://` and your home's internet address, which is also shown in Settings. It stays on until
`sudo bash setup.sh --no-away`.

- [Caddy](https://caddyserver.com) answers the internet over https and passes requests on. Its certificate comes from
  [Let's Encrypt](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability), which gives them to plain
  addresses too. The server writes Caddy's settings, and again within five minutes when the address changes.
- Only port 443 is opened. The server's own port stays on the home network.
- Signing in from away needs a code from the person's phone, set up in Settings at home.
- The first account, signing TVs in and updating them, setting up phones, and choosing media folders only work at home.

### Without the setup script

On any other computer with Docker, use `compose.yaml` and `.env.example` from the top of this repository.

To run it without Docker instead:

```sh
npm install
npm run build
MEDIA_DIRS=/media/films INBOX_DIR=/media/films/Inbox npm start
```

Then open `http://<server address>:8787` and create the first account.

| Setting | Default | |
| --- | --- | --- |
| `MEDIA_DIRS` | none | Folders to scan, separated by commas. New files are filed into the first. |
| `MEDIA_NAME` | the path | What the app calls the first of those folders |
| `MEDIA_PLACES` | none | Where an admin can add more folders from, such as `Videos=/home/me/Videos,Drives=/media`. Nothing else can be seen. |
| `INBOX_DIR` | off | Folder to watch for new files |
| `DATA_DIR` | `data` | Database, posters and temporary video. Keep it on the internal drive. |
| `PORT` | `8787` | |
| `TMDB_TOKEN` | none | Can also be set in the app. Create a free one at [themoviedb.org](https://www.themoviedb.org/settings/api). |
| `VIDEO_ENCODER` | `auto` | `auto` uses the graphics chip when it works. `software` and `vaapi` force a choice. |
| `TRUST_PROXY` | `false` | Set to `true` behind a proxy on the same machine, such as Caddy |
| `AWAY_DIR` | off | Where to write Caddy's settings, for watching away from home |
| `SCAN_INTERVAL_MINUTES` | `15` | |
| `TV_APP_RELEASE_URL` | this repository | Where new versions of the TV app come from. `off` never looks for any. |
| `GITHUB_TOKEN` | none | Only needed to get the TV app from a private repository |

### How files should be named

Most common names work. These always do:

```text
Movies/The Lantern Keeper (2019)/The Lantern Keeper (2019).mkv
TV Shows/Harbour Lights/Season 01/Harbour Lights - S01E02.mkv
```

Subtitles can sit beside a video with the same name, such as `The Lantern Keeper (2019).en.srt`.

## Working on it

| Command | |
| --- | --- |
| `npm run dev` | Run and restart on changes |
| `npm test` | Tests, which make short videos with FFmpeg |
| `npm run typecheck` and `npm run lint` | Checks |
| `npm run openapi` | Update `docs/openapi.json` after changing `src/api` |

| Folder | |
| --- | --- |
| `src/api` | The API's definitions and what answers each request |
| `src/library` | Scanning, the Inbox, and reading the library |
| `src/media` | Reading video files and their names |
| `src/metadata` | TMDB and pictures |
| `src/playback` | Choosing how to play a file, and converting it |
| `src/demo` | The made-up library |
