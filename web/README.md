# The GhiniStreamy web app

For phones and laptops. The server hosts the finished app, so there is nothing separate to run at home.

## Run it

Start the [server](../server/README.md) first. `npm run demo` there is the easiest way. Then:

```sh
cd web
npm install
npm run dev
```

It opens at `http://localhost:5173` and passes requests on to a server at `http://localhost:8787`. Set
`GHINI_SERVER` to use another address. Other devices on the network can open it too.

`npm run build` makes the finished app in `web/dist`, which the server picks up the next time it starts.

On an iPhone, open the app in Safari and choose Share, then Add to Home Screen, to use it full screen.

## Working on it

| Command | |
| --- | --- |
| `npm test` | Tests |
| `npm run typecheck` and `npm run lint` | Checks |
| `npm run api` | Update `src/api/schema.d.ts` after `docs/openapi.json` changes |

| Folder | |
| --- | --- |
| `src/api` | Talking to the server. The types are generated. |
| `src/app` | The frame around every screen, addresses and live updates |
| `src/features` | One folder for each part: watch, library, title, player, download, swipe, warnings, auth and settings |
| `src/ui` | Pieces that several screens share |
| `src/styles` | How everything looks. Colours, type and sizes are in `tokens.css`. |

What the player and the swiping *do* is kept apart from how they look. `playerSession.ts` and `useSwipeDeck.ts` know
nothing about the screen, so `Controls.tsx`, `Deck.tsx` and the stylesheets can be changed freely.

## Good to know

- A group account has no password. People stay signed in as themselves, join by accepting an invitation, and can
  switch a device to watch as the group.

- The look is "Lights Down": one film fills the screen, and all colour comes from its artwork.
- Subtitles are drawn by the app, so they look the same everywhere. The exception is an iPhone's own full-screen
  player and picture in picture, where the browser draws them.
- If a video will not play, the player tries once more, then asks the server for the most widely supported formats
  before it gives up.
- The Download button only appears on iPhones and iPads. A web page cannot put a film straight into Photos, so the
  button downloads to Files and explains the last step. Apps opened from the home screen get stuck on downloads
  ([WebKit bug 290847](https://bugs.webkit.org/show_bug.cgi?id=290847)), so there the link opens in Safari instead.
- Sound, subtitle and quality choices are remembered on each device.

## Still to do

- The TMDB logo has to be added to the About screen (`src/features/settings/AboutPage.tsx`), as their terms require.
- The "needs checking" screen, for files the server could not identify.
- Opening without a connection. There is no service worker yet.
