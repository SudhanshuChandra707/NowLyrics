import '@fontsource-variable/inter';
import './styles.css';
import { Backdrop } from './background';
import { createAndroidBridge, isAndroidHost } from './bridge/android';
import { createMockBridge } from './bridge/mock';
import type { Bridge, NowPlaying } from './bridge/types';
import { createWindowsBridge, isWindowsHost } from './bridge/windows';
import { PlaybackClock } from './clock';
import { LyricsView } from './lyricsView';
import { normalize } from './normalize';

const $ = <T extends Element>(sel: string) => document.querySelector<T>(sel)!;

const app = $<HTMLDivElement>('#app');
const cover = $<HTMLImageElement>('.cover');
const titleEl = $('.title');
const artistEl = $('.artist');
const sourceEl = $('.source');
const offsetEl = $('.offset-value');

const bridge: Bridge = isWindowsHost()
  ? createWindowsBridge()
  : isAndroidHost()
    ? createAndroidBridge()
    : createMockBridge();
document.documentElement.classList.add(`host-${bridge.platform}`);

const clock = new PlaybackClock();
const backdrop = new Backdrop($('#backdrop'));
const lyrics = new LyricsView($('.lyrics-host'), (lyricMs) => bridge.seek(clock.toPlayerTime(lyricMs)));

let current: NowPlaying | null = null;

function render(raw: NowPlaying | null) {
  const np = raw && normalize(raw);
  current = np;
  clock.update(np);
  lyrics.setTrack(np);

  if (app.dataset.state !== 'permission') app.dataset.state = np ? 'playing' : 'empty';
  app.classList.toggle('paused', !np?.isPlaying);
  showOffset();
  if (!np) return;

  titleEl.textContent = np.title;
  artistEl.textContent = [np.artist, np.album].filter(Boolean).join(' — ');
  sourceEl.textContent = prettyAppName(np.appName);
  document.title = `${np.title} · ${np.artist}`;

  if (np.artwork !== cover.dataset.src) {
    cover.dataset.src = np.artwork ?? '';
    cover.classList.remove('loaded');
    if (np.artwork) {
      cover.onload = () => cover.classList.add('loaded');
      cover.src = np.artwork;
    } else {
      cover.removeAttribute('src');
    }
  }
  void backdrop.setArtwork(np.artwork);
}

function prettyAppName(id: string) {
  const known: Record<string, string> = {
    'spotify.exe': 'Spotify',
    'com.spotify.music': 'Spotify',
    'com.google.android.apps.youtube.music': 'YouTube Music',
    'com.google.android.youtube': 'YouTube',
    'msedge.exe': 'Microsoft Edge',
    'chrome.exe': 'Chrome',
    'firefox.exe': 'Firefox',
    'com.apple.android.music': 'Apple Music',
    'com.amazon.mp3': 'Amazon Music',
  };
  const key = id.toLowerCase();
  if (known[key]) return known[key];
  // Store apps report e.g. "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify" — keep the part after "!".
  const bang = id.split('!').pop() ?? id;
  return bang.replace(/\.exe$/i, '');
}

function showOffset() {
  const s = clock.offsetMs / 1000;
  offsetEl.textContent = `${s > 0 ? '+' : ''}${s.toFixed(1)}s`;
}

// Per-frame position feed.
const frame = () => {
  if (current) lyrics.tick(clock.now());
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);

// ---------- Controls ----------

// ---------- OLED mode ----------
// Pure black screen; artwork, title and controls appear on tap and fade out again.

const OLED_KEY = 'nowlyrics.oled';
const oledButton = $<HTMLButtonElement>('[data-action="oled"]');

function setOled(on: boolean) {
  document.documentElement.classList.toggle('oled', on);
  oledButton.setAttribute('aria-pressed', String(on));
  try {
    localStorage.setItem(OLED_KEY, on ? '1' : '0');
  } catch {
    /* storage unavailable: mode just won't persist */
  }
}

const isOled = () => document.documentElement.classList.contains('oled');

try {
  setOled(localStorage.getItem(OLED_KEY) === '1');
} catch {
  setOled(false);
}

const actions: Record<string, () => void> = {
  earlier: () => (clock.nudge(-100), showOffset()),
  later: () => (clock.nudge(100), showOffset()),
  oled: () => setOled(!isOled()),
  play: () => bridge.togglePlay(),
  fullscreen: () => bridge.toggleFullscreen?.(),
  exit: () => bridge.exit?.(),
  grant: () => void bridge.permission?.request(),
};

app.addEventListener('click', (e) => {
  const btn = (e.target as Element).closest<HTMLElement>('[data-action]');
  if (btn) actions[btn.dataset.action!]?.();
});

window.addEventListener('keydown', (e) => {
  const map: Record<string, string> = {
    ' ': 'play',
    '[': 'earlier',
    ']': 'later',
    f: 'fullscreen',
    F11: 'fullscreen',
    o: 'oled',
    Escape: 'exit',
  };
  const action = map[e.key];
  if (!action) return;
  e.preventDefault();
  actions[action]();
  wake();
});

// Hide the controls and cursor after a few seconds without input
// (in OLED mode this also hides the artwork and song info).
const IDLE_MS = 3000;
const OLED_REVEAL_MS = 5000;
let idleTimer: number | undefined;
function wake() {
  app.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => app.classList.add('idle'), isOled() ? OLED_REVEAL_MS : IDLE_MS);
}
for (const ev of ['pointermove', 'pointerdown', 'touchstart']) {
  window.addEventListener(ev, wake, { passive: true });
}
wake();

// In OLED mode a tap on the dark screen should only reveal the UI, not seek to the lyric
// line under the finger. Remember whether the screen was asleep when the tap began
// (capture phase, before wake() runs) and swallow that tap's click.
let tapWasReveal = false;
window.addEventListener(
  'pointerdown',
  () => {
    tapWasReveal = isOled() && app.classList.contains('idle');
  },
  { capture: true },
);
window.addEventListener(
  'click',
  (e) => {
    if (!tapWasReveal) return;
    tapWasReveal = false;
    e.stopPropagation();
    e.preventDefault();
  },
  { capture: true },
);

// ---------- Boot ----------

async function boot() {
  const perm = bridge.permission;
  if (perm) {
    const granted = await perm.check();
    if (!granted) {
      app.dataset.state = 'permission';
      await new Promise<void>((resolve) =>
        perm.onChange((ok) => {
          if (ok) resolve();
        }),
      );
      app.dataset.state = 'empty';
    }
  }
  await bridge.start(render);
}

boot().catch((err) => console.error('NowLyrics failed to start', err));
