# NowLyrics

Full-screen, word-synced lyrics for whatever you're playing, with an Apple Music-style glow.
NowLyrics detects the song on your device (Spotify, YouTube Music, JioSaavn, your browser…),
finds its lyrics and lights them up word by word as they're sung. Includes OLED mode, DM mode
(lyrics as Instagram-style messages), Moods (Fisheye, Drop, Focus, Wave), lyrics fonts
(including one made for Hindi lyrics) and accent colours.

<p align="center">
  <img src="docs/screenshots/windows-desktop.jpg" alt="NowLyrics on Windows: album art on the left, lyrics on the right in the Typewriter font, with the current words lit up" width="860">
</p>

<p align="center">
  <img src="docs/screenshots/android-lyrics.jpg" alt="NowLyrics on Android in OLED mode: the line being sung glows word by word on a black background" width="260">
  &nbsp;
  <img src="docs/screenshots/android-dm-mode.jpg" alt="DM mode: lyrics arrive as Instagram-style chat bubbles under the song's artwork" width="260">
  &nbsp;
  <img src="docs/screenshots/android-settings.jpg" alt="Settings: OLED mode, DM mode, full-screen lyrics, accent colours and Moods" width="260">
</p>

<p align="center"><sub>Windows app with the Typewriter font &nbsp;·&nbsp; Android: OLED mode, DM mode and settings</sub></p>

| Edition | For | File |
|---|---|---|
| [NowLyrics for Android](#android-nowlyrics-full) | any music app, online or offline | `NowLyrics-1.1.0.apk` |
| [NowLyrics Lite for Android](#android-nowlyrics-lite) | Spotify only, easiest to install | `NowLyrics-Lite-1.1.0.apk` |
| [NowLyrics for Windows](#windows) | any app in Windows' media controls | `NowLyrics-win-x64.zip` |
| [Browser extension](#browser-extension-chrome-brave-edge) | music in Chrome, Brave or Edge tabs | `NowLyrics-extension-1.1.0.zip` |

Download the files from the [Releases page](https://github.com/SudhanshuChandra707/NowLyrics/releases).

---

## Download & install

### Android: NowLyrics (full)

Works with every music app (Spotify, YouTube Music, JioSaavn, Apple Music, downloaded songs),
online or offline, with seeking and full playback controls. Android 7.0 or newer.

**Install**
1. On your phone, download `NowLyrics-1.1.0.apk` and open it.
2. If asked, allow your browser or Files app to **Install unknown apps**.
3. If Google Play Protect shows **"App blocked to protect your device"**, see *Points to notice*
   below, then install it one of these ways:
   - **Pause Play Protect briefly:** Play Store → your profile picture → **Play Protect** → ⚙ →
     turn off **Scan apps with Play Protect**. Install the APK, then turn the scan back on.
   - **Or install from a computer** (USB debugging on): `adb install NowLyrics-1.1.0.apk`.
     USB installs aren't blocked.
4. Open NowLyrics, tap **Open settings** and turn on **NowLyrics** under *Notification access*.
5. Play a song in any app. Lyrics appear.

**Points to notice**
- **Why Android calls it unsafe.** Android only shares "what's playing" with apps that have
  *notification access*. Scam apps misuse that permission to read OTPs, so Play Protect blocks
  every app that asks for it when it isn't installed from the Play Store. NowLyrics is flagged
  for the permission, not for anything it does.
- **What NowLyrics actually reads.** Only the media info your music app publishes (song, artist,
  album, artwork, position). Its notification listener is
  [an empty class](android/app/src/full/java/app/nowlyrics/MediaListenerService.java) that exists
  only so Android grants access; NowLyrics never reads your messages or other notifications.
  The source is all here to check.
- **Limit it further if you like.** On Android 12 and newer, open the same *Notification access*
  screen, tap **NowLyrics** and switch off **Conversations** and the other notification types it
  doesn't need. If lyrics stop appearing on your phone after that, turn the types back on.
- **Updates:** install the newer APK over the old one. Settings are kept.
- **Internet** is needed to look up lyrics.

### Android: NowLyrics Lite

Spotify only, with **no notification access**, so it installs like a normal app (no Play
Protect block). You can keep it installed alongside the full version.

**Install**
1. Download `NowLyrics-Lite-1.1.0.apk` on your phone and open it. Allow **Install unknown apps**
   if asked. If Play Protect offers to scan the app first, let it, then tap **Install**.
2. In Spotify: **Settings → Playback → Device broadcast status → on** (under *Listening
   controls*).
3. Play a song in Spotify and open NowLyrics Lite.

**Points to notice**
- **Spotify only.** For other apps, use the full version. Lite shows how to get it from its
  settings.
- **No seeking.** Spotify's broadcasts don't allow jumping to a position, so tapping a lyric line
  does nothing and the seek bar shows progress only. Play/pause and next/previous work.
- **If Device broadcast status is missing or greyed out**, force-close Spotify and reopen it, or
  reinstall Spotify.

### Windows

Works with anything that shows up in Windows' media controls: Spotify, YouTube in any browser,
Media Player, and more. 64-bit Windows 10 or 11; no .NET install needed.

**Install**
1. Download `NowLyrics-win-x64.zip` and unzip it somewhere permanent, e.g. `Documents\NowLyrics`.
2. Keep `NowLyrics.exe` and the `web` folder together, and run `NowLyrics.exe`.
3. Optional: right-click `NowLyrics.exe` → **Send to → Desktop (create shortcut)**, or pin it to Start.

**Points to notice**
- **"Windows protected your PC" (SmartScreen).** The app isn't code-signed, so Windows warns on
  first launch. Click **More info → Run anyway**.
- **Antivirus** tools sometimes flag new self-contained apps they haven't seen before. It's a
  false positive; you can check the source here or build it yourself.
- **Blank window on older Windows 10:** install Microsoft's
  [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) (built into Windows 11).
- **Keys:** Space play/pause · N / P next / previous · `[` / `]` lyrics earlier / later · S settings ·
  O OLED · F full screen · Esc leaves full screen (it never quits; close with ✕).

### Browser extension (Chrome, Brave, Edge)

Lyrics for music playing in browser tabs: YouTube, YouTube Music, Spotify Web, SoundCloud, Apple
Music, JioSaavn, Gaana, Deezer, TIDAL and Amazon Music.

**Install**
1. Download `NowLyrics-extension-1.1.0.zip` and unzip it into a permanent folder. The browser
   runs the extension from that folder, so don't delete it.
2. Open `chrome://extensions` (Brave: `brave://extensions`, Edge: `edge://extensions`).
3. Turn on **Developer mode**, click **Load unpacked** and choose the unzipped folder.
4. Pin NowLyrics from the puzzle-piece menu, play music in a tab, and click the NowLyrics icon.
   Press **F** for full screen.

**Points to notice**
- **"Disable developer mode extensions"** may appear when Chrome starts. That's Chrome's standard
  warning for extensions not installed from the Web Store; choose to keep it. Brave usually
  doesn't show it.
- **Updates:** replace the folder's contents with the new version, then click **↻** on
  NowLyrics' card in the extensions page.
- **It only runs on the music sites listed above**, not on other websites.
- Previous/next press the site's own buttons on YouTube, YouTube Music, Spotify and SoundCloud.
  Official music videos often have intros, so use the **− / +** timing buttons if the lyrics run
  early or late.

### Privacy (all editions)

- No account, no ads, no analytics. Settings stay on your device.
- To find lyrics, the song's title, artist, album and length are sent to public lyrics services
  (lrc.red, BiniLyrics, LyricsPlus, LRCLIB, Unison, Spicy Lyrics, a Genius proxy). They see your
  IP address, like any website. Nothing else is sent.
- Lyrics aren't stored in this repository; they're fetched from those services as you play.

---

## For developers

- **web/**: the shared lyrics screen (Vite + TypeScript). Lyrics come from
  [`@uimaxbai/am-lyrics`](https://github.com/uimaxbai/apple-music-web-components), the component
  Monochrome uses (word-synced where available, line-synced or plain text otherwise).
- **windows/NowLyrics.Desktop/**: WPF + WebView2 shell; reads Windows' system media sessions.
- **android/**: Capacitor shell with two editions (`full`: media sessions via notification
  access; `lite`: Spotify broadcasts).
- **browser-extension/**: Manifest V3 extension around the same lyrics screen.

### Lyrics screen in a browser
```
npm install
npm run dev
```
Open http://localhost:5173. A mock player plays "Blinding Lights". Try another song with
`?title=…&artist=…&album=…&duration=<ms>&t=<start ms>`, the Lite UI with `?lite`, or the empty
screen with `?empty`.

### Windows
```
cd windows/NowLyrics.Desktop
dotnet run                                  # builds web/ automatically on first build
dotnet run -- --dev                         # use the Vite dev server (run `npm run dev` first)
dotnet run -- --probe out.json              # write what Windows reports as playing, no window
dotnet publish -p:PublishProfile=win-x64    # → windows/publish/NowLyrics/ (exe + web\); zip to share
```

### Android
Requires JDK 17 or 21 (JDK 26's jlink can't build Android's system image).
```
npm run android                             # build web + cap sync
cd android
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot"
.\gradlew.bat assembleFullDebug             # → app/build/outputs/apk/full/debug/
.\gradlew.bat assembleFullRelease assembleLiteRelease
# → app/build/outputs/apk/full/release/app-full-release.apk
# → app/build/outputs/apk/lite/release/app-lite-release.apk
```
Release signing uses `android/keystore/keystore.properties` and the `.jks` it points to. Both
are gitignored; without them release builds come out unsigned. Keep them backed up: new
versions only install as updates if signed with the same key.

The **Lite** edition (`app.nowlyrics.lite`) declares no notification listener; it reads Spotify's
*Device broadcast status* broadcasts, fetches artwork via Spotify oEmbed and sends media-button
presses for play/pause and next/previous.

### Browser extension
```
npm run build:extension                     # → browser-extension/dist; zip its contents to share
```
`page-hook.js` runs inside the music sites and reads what they publish for the browser's media
controls plus the playing `<audio>`/`<video>` element (exact position). `content.js` relays to
`background.js`, which picks the playing tab and feeds the lyrics window.

### Publishing a release
Attach the four files to a GitHub release:
```
gh release create v1.1.0 --title "NowLyrics 1.1.0" release/NowLyrics-1.1.0.apk release/NowLyrics-Lite-1.1.0.apk windows/publish/NowLyrics-win-x64.zip release/NowLyrics-extension-1.1.0.zip
```

## Credits & licences

- Lyrics rendering: [`@uimaxbai/am-lyrics`](https://github.com/uimaxbai/apple-music-web-components)
  (MPL-2.0), used unmodified.
- Fullscreen lyrics styling adapted from [Monochrome](https://github.com/monochrome-music/monochrome)
  (Apache-2.0).
- Fonts: Inter, Noto Sans Devanagari, Dancing Script and Playfair Display (SIL Open Font License 1.1); Special Elite (Apache License 2.0).

Details in [`web/NOTICE`](web/NOTICE).
