# NowLyrics

Detects the song playing on your device (Spotify, YouTube Music, browsers, …) and shows its
lyrics full-screen with Apple Music-style word-by-word glow, styled after Monochrome.

- **web/** — shared UI (Vite + TS). Lyrics come from `@uimaxbai/am-lyrics`, the same component
  Monochrome uses (word-synced where available, line-synced or plain text otherwise).
- **windows/NowLyrics.Desktop/** — WPF + WebView2 shell; reads Windows' system media sessions.
- **android/** — Capacitor shell; `NowPlayingPlugin.java` reads media sessions via notification access.

## Develop the UI in a browser
```
npm install
npm run dev
```
Open http://localhost:5173 — a mock player plays "Blinding Lights". Try another song with
`?title=…&artist=…&album=…&duration=<ms>&t=<start ms>`.

## Windows
```
cd windows/NowLyrics.Desktop
dotnet run                       # builds web/ automatically on first build
dotnet run -- --dev              # load the Vite dev server instead (run `npm run dev` first)
dotnet run -- --probe out.json   # write what Windows reports as playing, no window
```

Release app (runs on any 64-bit Windows 10/11 PC, no .NET needed; uses the WebView2 runtime
that ships with Windows):
```
cd windows/NowLyrics.Desktop
dotnet publish -p:PublishProfile=win-x64   # → windows/publish/NowLyrics/ (NowLyrics.exe + web\)
```
Keep `NowLyrics.exe` and the `web` folder together. Zip that folder to share it.

Keys: Space play/pause · `[` / `]` lyrics earlier/later (saved per player) · S settings ·
O OLED mode · F fullscreen · Esc close settings / leave full screen (it never quits; use ✕) ·
N / P next / previous song. Click a lyric line to seek; with Full-screen lyrics on
click empty space to show or hide the artwork and controls.

## Android
Requires JDK 17 or 21 (JDK 26's jlink can't build Android's system image).
```
npm run android                  # build web + cap sync
cd android
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot"
.\gradlew.bat assembleFullDebug  # → app/build/outputs/apk/full/debug/app-full-debug.apk
```
On first launch, tap **Open settings** and enable NowLyrics under Notification access.
Back closes settings; otherwise press back twice to exit.

Signed release APK (for sharing):
```
.\gradlew.bat assembleFullRelease assembleLiteRelease
# → app/build/outputs/apk/full/release/app-full-release.apk
# → app/build/outputs/apk/lite/release/app-lite-release.apk
```
Signing uses `android/keystore/keystore.properties` and the `.jks` it points to. Both are
gitignored. Back them up: future versions only install as updates if signed with the same key.
Without them the release build comes out unsigned.

Two editions:
- **Full** (`app.nowlyrics`): detects any player through notification access, with seeking.
- **Lite** (`app.nowlyrics.lite`, "NowLyrics Lite"): Spotify only, through Spotify's *Device broadcast
  status* setting (Spotify → Settings → Playback → Listening controls). It declares no notification listener, so Play Protect lets it install from a file.
  Play/pause and next/previous work as media-button presses; seeking isn't possible. It shows a
  one-time prompt (also in settings) explaining how to get the full version.

Sharing note: in some countries (India included), Google Play Protect blocks installing apps that
request notification access when the APK comes from a browser, messaging app or file manager.
Installing over USB (`adb install NowLyrics-1.0.0.apk`) isn't affected.

Licensing notes for the lyrics component and Monochrome styling: see `web/NOTICE`.
