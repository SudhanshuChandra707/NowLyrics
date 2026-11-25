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
dotnet publish -c Release        # web UI is copied into the publish folder as web\
```
Keys: Space play/pause · `[` / `]` lyrics earlier/later (saved per player) · F fullscreen · Esc quit.
Click a lyric line to seek.

## Android
Requires JDK 17 or 21 (JDK 26's jlink can't build Android's system image).
```
npm run android                  # build web + cap sync
cd android
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot"
.\gradlew.bat assembleDebug      # → app/build/outputs/apk/debug/app-debug.apk
```
On first launch, tap **Open settings** and enable NowLyrics under Notification access.

Licensing notes for the lyrics component and Monochrome styling: see `web/NOTICE`.
