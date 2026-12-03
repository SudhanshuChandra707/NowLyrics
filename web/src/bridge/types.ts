/** What the OS says is playing right now. Sent by the native shell on every change. */
export interface NowPlaying {
  /** Stable id for the track; a change means a new song. */
  trackKey: string;
  /** Player that owns the session, e.g. "Spotify.exe" or "com.spotify.music". */
  appName: string;
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  /** Playback position in ms, valid at `positionAtEpochMs`. */
  positionMs: number;
  /** Wall-clock time (Date.now() scale) when `positionMs` was true. */
  positionAtEpochMs: number;
  rate: number;
  isPlaying: boolean;
  /** data: URL of the cover art, if the player exposes one. */
  artwork?: string;
}

export type Platform = 'windows' | 'android' | 'web' | 'extension';

/**
 * Android editions, by their build-flavor names:
 *  lite → "NowLyrics": Spotify broadcasts only, no seeking. The main mobile app.
 *  full → "NowLyrics Pro": any player (notification access). Windows, the extension and the
 *         browser preview also report full.
 */
export type Edition = 'full' | 'lite';

export interface EditionInfo {
  edition: Edition;
  canSeek: boolean;
  /** NowLyrics (lite) only: NowLyrics Pro is installed on this phone too. */
  proInstalled?: boolean;
}

export interface Bridge {
  readonly platform: Platform;
  /** Which edition is running (defaults to full when not provided). */
  info?(): Promise<EditionInfo>;
  /** NowLyrics (lite): open Spotify (to play something or turn on its broadcasts). */
  openSpotify?(): void;
  /** NowLyrics (lite): open NowLyrics Pro when it's installed. */
  openPro?(): void;
  /** Start listening. `onUpdate(null)` means nothing is playing. */
  start(onUpdate: (np: NowPlaying | null) => void): Promise<void>;
  seek(ms: number): void;
  togglePlay(): void;
  /** Skip to the next / previous track in the player. */
  next(): void;
  previous(): void;
  /** Android only: notification-listener access, needed to read media sessions. */
  permission?: {
    check(): Promise<boolean>;
    request(): Promise<void>;
    /** Fires when the user comes back from the settings screen. */
    onChange(cb: (granted: boolean) => void): void;
  };
  /** Windows only. */
  toggleFullscreen?(): void;
  /** Open an http(s) link in the system browser (Windows: otherwise it opens in-app). */
  openExternal?(url: string): void;
  /** Windows only: back to a normal window if full screen (Esc). */
  leaveFullscreen?(): void;
  exit?(): void;
}
