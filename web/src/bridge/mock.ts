import type { Bridge, NowPlaying } from './types';

/**
 * Fake player for developing in a normal browser.
 * Override the song with ?title=&artist=&album=&duration=(ms)&t=(start ms)&paused
 */
export function createMockBridge(): Bridge {
  const q = new URLSearchParams(location.search);
  const np: NowPlaying = {
    trackKey: '',
    appName: 'Mock player',
    title: q.get('title') ?? 'Blinding Lights',
    artist: q.get('artist') ?? 'The Weeknd',
    album: q.get('album') ?? 'After Hours',
    durationMs: Number(q.get('duration') ?? 200040),
    positionMs: Number(q.get('t') ?? 0),
    positionAtEpochMs: Date.now(),
    rate: 1,
    isPlaying: q.get('paused') === null,
    artwork: makeArtwork(),
  };
  np.trackKey = `${np.title}|${np.artist}`;

  let emit: (np: NowPlaying | null) => void = () => {};
  const currentPos = () =>
    np.isPlaying ? np.positionMs + (Date.now() - np.positionAtEpochMs) * np.rate : np.positionMs;
  const push = () => emit({ ...np });

  // ?lite previews NowLyrics, the Spotify-only edition (no seeking), in the browser;
  // add &pro to preview it with NowLyrics Pro installed alongside.
  const lite = q.has('lite');
  if (lite) np.appName = 'com.spotify.music';

  return {
    platform: 'web',
    info: async () => ({ edition: lite ? 'lite' : 'full', canSeek: !lite, proInstalled: lite && q.has('pro') }),
    openPro: () => console.info('[mock] open NowLyrics Pro'),
    openSpotify: () => console.info('[mock] open Spotify'),
    async start(onUpdate) {
      emit = onUpdate;
      // ?empty previews the "nothing playing" screen.
      if (q.has('empty')) {
        emit(null);
        return;
      }
      push();
      // Real players re-report position every few seconds; do the same.
      setInterval(() => {
        if (!np.isPlaying) return;
        np.positionMs = currentPos();
        np.positionAtEpochMs = Date.now();
        if (np.durationMs && np.positionMs >= np.durationMs) np.positionMs = 0;
        push();
      }, 5000);
    },
    seek(ms) {
      np.positionMs = ms;
      np.positionAtEpochMs = Date.now();
      push();
    },
    // No real queue in the browser: previous restarts the song, next jumps near the end.
    previous() {
      this.seek(0);
    },
    next() {
      this.seek(Math.max(0, (np.durationMs ?? 0) - 5000));
    },
    togglePlay() {
      np.positionMs = currentPos();
      np.positionAtEpochMs = Date.now();
      np.isPlaying = !np.isPlaying;
      push();
    },
  };
}

/** A generated "album cover" so the backdrop has something to work with. */
function makeArtwork(): string {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#d7263d');
  grad.addColorStop(0.55, '#7a0f2a');
  grad.addColorStop(1, '#12060c');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.beginPath();
  g.arc(170, 90, 34, 0, Math.PI * 2);
  g.fill();
  return c.toDataURL('image/jpeg', 0.9);
}
