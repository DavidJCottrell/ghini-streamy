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

On a laptop with a fresh Ubuntu Server, this sets everything up. Running it again
updates to the latest version straight away.

```sh
curl -fsSLO https://raw.githubusercontent.com/DavidJCottrell/ghini-streamy/main/setup.sh
sudo bash setup.sh
```

From then on it updates itself. It looks for a new version every five minutes, waits until nobody is watching, and
goes back to the version before if the new one does not work, with the database as it was. Admins can turn this off in
the app's settings. `journalctl -u ghini-streamy-update` on the server shows what it did.

A few versions change `compose.yaml` or `setup.sh`. The app then says to run `setup.sh` again, because the updater runs
as root and never replaces those by itself. Raise `SETUP` in `setup.sh` and its label in `Dockerfile` for such a version.

It connects the film drive for reading only. `sudo bash setup.sh --inbox` allows writing too, which the Inbox needs.
`--films /srv/films` uses a folder on the computer instead of a drive, and later runs remember it. It first checks that
everything on the drive was copied there. `--films drive` goes back.
On any other computer with Docker, use `compose.yaml` and `.env.example` from the top of this repository.

To run it without Docker instead:

```sh
npm install
npm run build
MEDIA_DIRS=/media/films INBOX_DIR=/media/films/Inbox npm start
```

Then open `http://<server address>:8787` and create the first account, which is an admin.

After that, anyone who can reach the server can choose "Create account" on the sign-in screen. Nothing can be done
with it until an admin approves it under Settings > People. Requests are forgotten after two weeks, and only a few
can wait at once. Admins can also add people by hand.

| Setting | Default | |
| --- | --- | --- |
| `MEDIA_DIRS` | none | Folders to scan, separated by commas. New files are filed into the first. |
| `MEDIA_NAME` | the path | What the app calls the first of those folders |
| `MEDIA_ALSO_AT` | none | Where that first folder can also be found inside `MEDIA_PLACES`, so that it is not added twice |
| `MEDIA_PLACES` | none | Where an admin can add more folders from, such as `Videos=/home/me/Videos,Drives=/media`. Nothing else can be seen. |
| `INBOX_DIR` | off | Folder to watch for new files |
| `DATA_DIR` | `data` | Database, posters and temporary video. Keep it on the internal drive. |
| `PORT` | `8787` | |
| `TMDB_TOKEN` | none | Can also be set in the app. Create a free one at [themoviedb.org](https://www.themoviedb.org/settings/api). |
| `DTDD_KEY` | none | For content warnings. Can also be set in the app. Free at [doesthedogdie.com](https://www.doesthedogdie.com/api). |
| `VIDEO_ENCODER` | `auto` | `auto` uses the graphics chip when it works. `software` and `vaapi` force a choice. |
| `TRUST_PROXY` | `false` | Set to `true` behind a proxy on the same machine, such as Tailscale Serve |
| `SCAN_INTERVAL_MINUTES` | `15` | |
| `TV_APP_RELEASE_URL` | this repository | Where new versions of the TV app come from. `off` never looks for any. |
| `UPDATES_DIR` | none | Where `update.sh` says what it found. Set by `setup.sh`. |
| `GITHUB_TOKEN` | none | Only needed to get the TV app from a private repository |

### Away from home

The server is reached over [Tailscale](https://tailscale.com), a private network, so nothing is opened on the router
and nothing is public. On the server:

```sh
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
```

Sign in with the link it prints. Then, in [Tailscale's admin console](https://login.tailscale.com/admin/machines),
open the menu beside the server and choose "Disable key expiry", or it has to be signed in again every six months.
Settings in the web app and on the TV then show the address, which looks like `http://100.101.102.103:8787`.

Install Tailscale on each phone, laptop or TV that will be used away from home, and switch it on. On a TV, install
our app too and type just the number.

**Friends and family** make their own free Tailscale account. In the admin console, choose "Share" beside the server
and send them the invite link. In GhiniStreamy they choose "Create account", and you approve it in Settings. Before sharing, open "Access controls" and
replace the rule that lets everything reach everything with these two, so that people you share with can only reach
GhiniStreamy:

```json
"grants": [
  { "src": ["autogroup:member"], "dst": ["*"], "ip": ["*"] },
  { "src": ["autogroup:shared"], "dst": ["*"], "ip": ["tcp:8787"] }
]
```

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
| `sudo bash test/update.test.sh <image>` | Tries `update.sh` with real containers, after `docker build` |
| `npm run typecheck` and `npm run lint` | Checks |
| `npm run openapi` | Update `docs/openapi.json` after changing `src/api` |

| Folder | |
| --- | --- |
| `src/api` | The API's definitions and what answers each request |
| `src/library` | Scanning, the Inbox, and reading the library |
| `src/media` | Reading video files and their names |
| `src/metadata` | TMDB, pictures and content warnings |
| `src/playback` | Choosing how to play a file, and converting it |
| `src/demo` | The made-up library |
