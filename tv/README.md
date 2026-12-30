# GhiniStreamy for Google TV

The app for the TV. It works on the home network, with the [server](../server/README.md) running.

## Put it on the TV

You do this once. It takes about ten minutes.

1. **Allow it.** On the TV, install the free app **Downloader** (by AFTVnews) from the Play Store. Then open
   Settings, Apps, Security and restrictions, Unknown sources, and switch on Downloader. The names differ a little
   between TVs.
2. **Get it.** Open Downloader, type this address and choose Install when the TV asks:

   ```text
   github.com/DavidJCottrell/ghini-streamy/releases/latest/download/ghinistreamy-tv.apk
   ```

3. **Connect it.** Open GhiniStreamy. It looks for the server by itself. If it finds nothing, type the address of the
   computer that the server runs on, such as `192.168.1.20`.
4. **Sign in.** The TV shows a six-character code. Type it into the web app on a phone or laptop.

### Newer versions

You never need Downloader again. When there is a new version, the app says so as it opens: choose **Update now**, and
open it again when it closes. The first time, the TV also asks you to allow it, and the app shows how. You stay
signed in. After **Later**, it is in Settings until the app next opens. **Check for updates** in Settings looks right
away.

New versions come from the home server, which looks for them on GitHub every five minutes, and also when a TV asks. Versions 0.1.15 and older
cannot do this, so replace those by repeating step 2.

### From a computer instead

This also works for a file you were sent. It needs
[Android's platform tools](https://developer.android.com/tools/releases/platform-tools).

1. On the TV, open Settings, System, About, and press OK on "Android TV OS build" seven times.
2. In Settings, System, Developer options, switch on USB debugging (and Wireless debugging, if it is there).
3. On a computer on the same network, using the TV's address from its network settings:

   ```sh
   adb connect 192.168.1.30
   adb install -r ghinistreamy-tv.apk
   ```

If it says `INSTALL_FAILED_UPDATE_INCOMPATIBLE`, the two versions were signed with different keys. Run
`adb uninstall com.ghinistreamy.tv`, install again, and sign in again.

## Using it

| Button | While choosing | While watching |
| --- | --- | --- |
| Arrows | Move | Left and right skip 10 seconds. Up and down show the controls. |
| OK | Play, or open a show | Pause and carry on |
| Hold OK | More about the film or show | |
| Back | Go back | Hide the controls, then leave |

**Favorites** is each person's own list of films and whole shows. Hold OK on one and choose **Add to favorites**. On a
show's page the button is above the episodes.

**Content warnings** are chosen by each person in the web app's settings. They appear on the pages of films and shows,
and only while the TV is using that person's name. **Content warnings** on such a page opens the full list, with the
times and comments people added.
While playing, warnings that have a time are marked on the progress bar and announced two minutes before.

**Together** lists the films that everyone swiped right on, for each of your group accounts. The swiping itself is
done in the web app.

**Group accounts**, such as a couple or a family, are made and joined in the web app. Each then appears on the
"who's watching" screen, with its own history, favorites and continue watching. The TV stays on a group until you
change it in **Settings**.

**If a film does not play properly**, press Down, choose **Playback details** and take a photo. It says whether the
film was converted, which HDR the TV was given, and what went wrong. When the TV cannot play a file, the app asks
the server for a converted one by itself, and the details say so.

## Working on it

Kotlin, with Compose for the screens and Media3 (ExoPlayer) for playback. Open this folder in Android Studio, or:

```sh
./gradlew :app:assembleRelease :app:testReleaseUnitTest :app:lintRelease
```

| Folder | |
| --- | --- |
| `data/` | The server's API, finding the server, and who is signed in |
| `playback/` | What the TV can play, and the player |
| `update/` | Replacing the app with a newer version from the server |
| `ui/Stage.kt` | The highlighted film behind the rows. Browsing, search and show pages all use it. |
| `ui/theme/Theme.kt` | Every colour, size and typeface |
| `ui/screens/` | One file for each screen |

- `ContractTest` compares `data/Models.kt` with [openapi.json](../docs/openapi.json), so a mismatch with the server
  fails the build.
- `RemoteControlTest`, in `remote-test`, uses the real app on a simulated TV against `npm run demo`, with only the remote's buttons.
  GitHub runs it on every pull request and keeps a picture of each screen under "pictures".
- A simulated TV cannot show whether HDR, surround sound or 4K work. Only the real one can.

### Signing

Android only installs an update that is signed with the same key as the version before. GitHub takes the key from two
repository secrets, `TV_SIGNING_KEY` (the keystore, in base64) and `TV_SIGNING_PASSWORD`. Without them each build gets
a throwaway key, and the old version has to be removed first. Never commit the key: this repository is public.
