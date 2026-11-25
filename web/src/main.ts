import '@fontsource-variable/inter';
import './styles.css';
import { Backdrop } from './background';
import { createAndroidBridge, isAndroidHost } from './bridge/android';
import { createMockBridge } from './bridge/mock';
import type { Bridge, NowPlaying } from './bridge/types';
import { createWindowsBridge, isWindowsHost } from './bridge/windows';
import { PlaybackClock } from './clock';
import { FocusLayout } from './focusLayout';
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
  oled: () => {
    setOled(!isOled());
    // The lyrics area changes height in portrait; settle the current line into its new spot.
    requestAnimationFrame(() => focus.recenter(true));
  },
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
const portraitLayout = matchMedia('(orientation: portrait), (max-width: 560px)');
const focus = new FocusLayout(app, $('.lyrics-pane'), $('.lyrics-host'));

/** OLED + asleep + two-column layout: let the lyrics take over the screen. */
const shouldExpand = () =>
  isOled() && app.classList.contains('idle') && !portraitLayout.matches && app.dataset.state === 'playing';

let idleTimer: number | undefined;
function goIdle() {
  app.classList.add('idle');
  if (shouldExpand()) focus.setExpanded(true);
}
function wake() {
  app.classList.remove('idle');
  focus.setExpanded(false);
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(goIdle, isOled() ? OLED_REVEAL_MS : IDLE_MS);
}

// Portrait: the lyrics slide up by exactly the header's height when it hides.
const nowEl = $<HTMLElement>('.now');
const stageEl = $<HTMLElement>('.stage');
new ResizeObserver(() => {
  const gap = parseFloat(getComputedStyle(stageEl).rowGap) || 0;
  app.style.setProperty('--now-h', `${nowEl.offsetHeight + gap}px`);
}).observe(nowEl);

// Rotating or resizing invalidates the zoom maths: rebuild without animation.
window.addEventListener('resize', () => {
  if (!focus.isExpanded) return;
  focus.setExpanded(false, false);
  if (shouldExpand()) focus.setExpanded(true, false);
});
// After a tap hides the UI, ignore the pointer moves that trail it so it doesn't pop back.
let ignoreMovesUntil = 0;
window.addEventListener('pointermove', () => {
  if (performance.now() >= ignoreMovesUntil) wake();
}, { passive: true });
for (const ev of ['pointerdown', 'touchstart']) {
  window.addEventListener(ev, wake, { passive: true });
}
wake();

// OLED mode: a tap toggles the artwork and controls. Tap on the dark screen to show them,
// tap again (anywhere but a button) to hide them. Lyric taps never seek here; they would
// fight with the toggle since lyrics cover most of the screen.
let tapStartedAsleep = false;
window.addEventListener(
  'pointerdown',
  () => {
    // Capture phase: runs before wake() clears the idle state.
    tapStartedAsleep = app.classList.contains('idle');
  },
  { capture: true },
);
window.addEventListener(
  'click',
  (e) => {
    if (!isOled()) return;
    // composedPath() reaches inside am-lyrics' shadow DOM (its translate / source buttons).
    // Only real controls count: lyric lines carry role="button" but must toggle, not seek.
    const onButton = e
      .composedPath()
      .some((n) => n instanceof Element && n.matches('button, [data-action], a, select, input'));
    if (onButton) return; // controls keep working; wake() already restarted the timer
    e.stopPropagation();
    e.preventDefault();
    if (tapStartedAsleep) return; // this tap revealed the UI
    hideNow();
  },
  { capture: true },
);

function hideNow() {
  clearTimeout(idleTimer);
  ignoreMovesUntil = performance.now() + 700;
  goIdle();
}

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
