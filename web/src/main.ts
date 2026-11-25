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
import { loadSettings, saveSettings, TEXT_SCALE, type Settings, type TextSize } from './settings';
import { WordMotion, type Moods } from './wordMotion';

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

const wordMotion = new WordMotion();
const NO_MOODS: Moods = { fisheye: false, drop: false, focus: false, wave: false };
const moodsOf = (s: Settings): Moods => ({ fisheye: s.fisheye, drop: s.drop, focus: s.focus, wave: s.wave });

// Per-frame position feed.
const frame = () => {
  const t = clock.now();
  if (current) lyrics.tick(t);
  wordMotion.tick(lyrics.element, t, current ? moodsOf(settings) : NO_MOODS);
  requestAnimationFrame(frame);
};

// ---------- Settings ----------

let settings: Settings = loadSettings();
/** Full-screen lyrics: artwork and controls hide when idle; taps on empty space toggle them. */
const isFullscreen = () => settings.fullscreen;
const settingsPanel = $<HTMLElement>('#settings');
const gearButton = $<HTMLButtonElement>('[data-action="open-settings"]');
const moodsMaster = $<HTMLInputElement>('input[data-master="moods"]');

function applySettings(next: Settings) {
  const prev = settings;
  settings = next;
  saveSettings(next);

  const html = document.documentElement;
  html.classList.toggle('oled', next.oled);
  html.classList.toggle('fullscreen', next.fullscreen);
  html.style.setProperty('--text-scale', String(TEXT_SCALE[next.textSize]));
  lyrics.setOptions({ blur: next.blur, hidePlayed: next.hidePlayed, moods: moodsOf(next) });

  for (const input of settingsPanel.querySelectorAll<HTMLInputElement>('input[data-setting]')) {
    input.checked = Boolean(next[input.dataset.setting as keyof Settings]);
  }
  // "All moods": on when every mood is on, half-on (indeterminate) when only some are.
  const moods = Object.values(moodsOf(next));
  const allOn = moods.every(Boolean);
  moodsMaster.checked = allOn;
  moodsMaster.indeterminate = !allOn && moods.some(Boolean);
  for (const b of settingsPanel.querySelectorAll<HTMLElement>('[data-action="text-size"]')) {
    b.setAttribute('aria-checked', String(b.dataset.value === next.textSize));
  }

  // Leaving full-screen mode: bring the artwork back (and shrink zoomed lyrics) right away.
  if (prev.fullscreen !== next.fullscreen) wake();

  // Lyrics area or text size changed: settle the current line into its new spot.
  if (prev.fullscreen !== next.fullscreen || prev.textSize !== next.textSize) {
    requestAnimationFrame(() => focus.recenter(true));
  }
}

const isSettingsOpen = () => app.classList.contains('settings-open');

function openSettings() {
  app.classList.add('settings-open');
  settingsPanel.removeAttribute('inert');
  settingsPanel.setAttribute('aria-hidden', 'false');
  gearButton.setAttribute('aria-expanded', 'true');
  wake();
  settingsPanel.querySelector<HTMLElement>('[data-action="close-settings"]')?.focus({ preventScroll: true });
}

function closeSettings() {
  if (!isSettingsOpen()) return;
  app.classList.remove('settings-open');
  settingsPanel.setAttribute('inert', '');
  settingsPanel.setAttribute('aria-hidden', 'true');
  gearButton.setAttribute('aria-expanded', 'false');
  gearButton.focus({ preventScroll: true });
  wake();
}

settingsPanel.addEventListener('change', (e) => {
  const input = e.target as HTMLInputElement;
  if (input.dataset.master === 'moods') {
    // From "some on" a click lands on checked=true, so it turns everything on first.
    const on = input.checked;
    applySettings({ ...settings, fisheye: on, drop: on, focus: on, wave: on });
    return;
  }
  const key = input.dataset.setting as keyof Settings | undefined;
  if (key) applySettings({ ...settings, [key]: input.checked });
});

// ---------- Controls ----------

const actions: Record<string, (btn?: HTMLElement) => void> = {
  earlier: () => (clock.nudge(-100), showOffset()),
  later: () => (clock.nudge(100), showOffset()),
  oled: () => applySettings({ ...settings, oled: !settings.oled }),
  'open-settings': () => (isSettingsOpen() ? closeSettings() : openSettings()),
  'close-settings': () => closeSettings(),
  'text-size': (btn) => {
    const value = btn?.dataset.value as TextSize | undefined;
    if (value && value in TEXT_SCALE) applySettings({ ...settings, textSize: value });
  },
  play: () => bridge.togglePlay(),
  fullscreen: () => bridge.toggleFullscreen?.(),
  exit: () => bridge.exit?.(),
  grant: () => void bridge.permission?.request(),
};

app.addEventListener('click', (e) => {
  const btn = (e.target as Element).closest<HTMLElement>('[data-action]');
  if (btn) actions[btn.dataset.action!]?.(btn);
});

window.addEventListener('keydown', (e) => {
  // Inside the sidebar, let switches and buttons use Space/Enter normally.
  if (isSettingsOpen()) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeSettings();
    }
    return;
  }
  const map: Record<string, string> = {
    ' ': 'play',
    '[': 'earlier',
    ']': 'later',
    f: 'fullscreen',
    F11: 'fullscreen',
    o: 'oled',
    s: 'open-settings',
    Escape: 'exit',
  };
  const action = map[e.key];
  if (!action) return;
  e.preventDefault();
  actions[action]();
  wake();
});

// Hide the controls and cursor after a few seconds without input
// (with full-screen lyrics on, this also hides the artwork and song info).
const IDLE_MS = 3000;
const FULLSCREEN_REVEAL_MS = 5000;
const portraitLayout = matchMedia('(orientation: portrait), (max-width: 560px)');
const focus = new FocusLayout(app, $('.lyrics-pane'), $('.lyrics-host'));

/** Full screen + asleep + two-column layout: let the lyrics take over the screen. */
const shouldExpand = () =>
  isFullscreen() && app.classList.contains('idle') && !portraitLayout.matches && app.dataset.state === 'playing';

let idleTimer: number | undefined;
function goIdle() {
  if (isSettingsOpen()) return; // keep everything up while the sidebar is open
  app.classList.add('idle');
  if (shouldExpand()) focus.setExpanded(true);
}
function wake() {
  app.classList.remove('idle');
  focus.setExpanded(false);
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(goIdle, isFullscreen() ? FULLSCREEN_REVEAL_MS : IDLE_MS);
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
// Moving a mouse shows the UI (desktop). Touch screens use taps instead (below), so a finger
// on a lyric line doesn't flash the UI. After a click hides the UI, ignore the moves that
// trail it so it doesn't pop straight back.
let ignoreMovesUntil = 0;
window.addEventListener(
  'pointermove',
  (e) => {
    if (e.pointerType === 'mouse' && performance.now() >= ignoreMovesUntil) wake();
  },
  { passive: true },
);

// Not full screen: any touch shows the controls (and lyric taps still seek).
window.addEventListener(
  'pointerdown',
  () => {
    if (!isFullscreen()) wake();
  },
  { passive: true },
);
wake();

// Full-screen lyrics:
// - tap a lyric line: jump the song to it, and leave the UI as it is;
// - tap empty space: toggle full screen (show / hide the artwork and controls);
// - buttons work as usual.
// composedPath() reaches inside am-lyrics' shadow DOM (its lines and its own buttons).
const pathHas = (e: Event, selector: string) =>
  e.composedPath().some((n) => n instanceof Element && n.matches(selector));

window.addEventListener(
  'click',
  (e) => {
    if (!isFullscreen()) return;
    if (pathHas(e, 'button, [data-action], a, select, input, label, .settings')) {
      wake(); // a control: keep the UI up while it's being used
      return;
    }
    if (pathHas(e, '.lyrics-line')) {
      if (!app.classList.contains('idle')) wake(); // if the UI is up, keep it up a little longer
      return; // let am-lyrics seek
    }
    e.stopPropagation();
    e.preventDefault();
    if (app.classList.contains('idle')) wake();
    else hideNow();
  },
  { capture: true },
);

function hideNow() {
  clearTimeout(idleTimer);
  ignoreMovesUntil = performance.now() + 700;
  goIdle();
}

// ---------- Boot ----------

applySettings(settings);
requestAnimationFrame(frame);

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
