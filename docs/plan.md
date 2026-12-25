# GhiniStreamy plan

GhiniStreamy is a home media server and the apps to watch it with. It is built from scratch so that every
feature can be changed. It should replace paid streaming services for a two-person household.

## The pieces

| Piece | Folder | What it does |
| --- | --- | --- |
| Server | `server/` | Runs on a laptop at home. Keeps the library and accounts, and sends video. |
| Web app | `web/` | For phones and laptops, at home and away. The server hosts it. |
| TV app | `tv/` | For Google TV, on the home network only. |

## Decisions

| Decision | Why |
| --- | --- |
| One repository | A change to the server and its apps can be reviewed together. |
| Built in the cloud, then pulled onto devices | An unfinished change cannot break the server at home. |
| TypeScript on Node.js for the server | The same language as the web app, and it runs on Linux and Windows. |
| SQLite for storage | One file, nothing extra to install, and easy to back up. |
| FFmpeg for video work | The standard tool for reading and converting video. |
| TMDB for posters and descriptions | Free for personal use. Needs a free account and key. |
| The API is one table of definitions | Checks, types and documentation are generated from it. |
| The original file is played whenever possible | Best quality, and almost no work for the laptop. |

## Promises about your files

- Files already in the library are never changed, renamed, moved or deleted.
- Only files in the Inbox are moved, and never on top of another file.
- If the drive is unplugged, the library waits for it to come back. Nothing is forgotten.

## Stages

1. **Playback test.** Run the format report on the drive, then play a few real films on the TV and a phone.
   *Done when:* we know which films play as they are and which need converting.
2. **Library.** Scanning, posters, accounts, browsing and search.
   *Done when:* the whole collection appears with the right names.
3. **Watching.** Playback, subtitles, resume and the Inbox.
   *Done when:* you can start on one device and carry on with another.
4. **Away from home.** Private remote access.
   *Done when:* a film plays over mobile data.
5. **Swiping.** Both people swipe through the films and get a list of matches.
   *Done when:* a film night has been chosen with it.
6. **TV app.** Browse, play and resume with a remote.
   *Done when:* it is the first thing opened on the TV.

After that, run it beside the paid services for a month before cancelling them.

## Still to decide

- What the server laptop runs. Linux is recommended, but installing it erases the laptop.
- How to reach the server away from home. A private network such as Tailscale is recommended, because nothing is
  then exposed to the internet.
- How the apps look and feel.
