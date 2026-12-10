import '@fontsource-variable/inter';
// Hindi and other Devanagari lyrics (Inter has no Devanagari letters).
import '@fontsource-variable/noto-sans-devanagari/wght.css';
// Lyrics font choices (Settings → Lyrics font). Bundled, so they work offline; a face only
// downloads from the app's own files when it's first used.
import '@fontsource/special-elite/400.css';
import '@fontsource-variable/dancing-script/wght.css';
import '@fontsource-variable/playfair-display/wght.css';
import './styles.css';
import './dm.css';
import './standby.css';
import './lite.css';
import { Backdrop } from './background';
import { createAndroidBridge, isAndroidHost } from './bridge/android';
import { createExtensionBridge, isExtensionHost } from './bridge/extension';
import { createMockBridge } from './bridge/mock';
import type { Bridge, EditionInfo, NowPlaying } from './bridge/types';
import { createWindowsBridge, isWindowsHost } from './bridge/windows';
import { PlaybackClock } from './clock';
import { DmView } from './dmView';
import { FocusLayout } from './focusLayout';
import { LyricsView } from './lyricsView';
import { normalize } from './normalize';
import { StandbyView } from './standbyView';
import {
  ACCENTS,
  FONTS,
  loadSettings,
  saveSettings,
  TEXT_SCALE,
  type Accent,
  type LyricFont,
  type Settings,
  type TextSize,
} from './settings';
import { WordMotion, type Moods } from './wordMotion';

/** Font-face names behind each Lyrics font choice (see the @fontsource imports above). */
const FONT_FACE: Record<LyricFont, string> = {
  default: 'Inter Variable',
  typewriter: 'Special Elite',
  cursive: 'Dancing Script Variable',
  serif: 'Playfair Display Variable',
  hindi: 'Noto Sans Devanagari Variable',
};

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
    : isExtensionHost()
      ? createExtensionBridge()
      : createMockBridge();
document.documentElement.classList.add(`host-${bridge.platform}`);

const clock = new PlaybackClock();
const backdrop = new Backdrop($('#backdrop'));
/** Edition info from the native shell; NowLyrics (Spotify broadcasts, "lite") can't seek. */
let edition: EditionInfo = { edition: 'full', canSeek: true };
/** The app's name as people see it: on Android the "full" flavor is NowLyrics Pro. */
const appName = () => (bridge.platform === 'android' && edition.edition === 'full' ? 'NowLyrics Pro' : 'NowLyrics');
const seekToLyric = (lyricMs: number) => {
  if (!edition.canSeek) {
    showToast('Jumping to a line needs NowLyrics Pro');
    return;
  }
  bridge.seek(clock.toPlayerTime(lyricMs));
};
const lyrics = new LyricsView($('.lyrics-host'), seekToLyric);
const dm = new DmView($('section.dm'), seekToLyric);
const standby = new StandbyView($('section.sb'));

let current: NowPlaying | null = null;

function render(raw: NowPlaying | null) {
  const np = raw && normalize(raw);
  current = np;
  clock.update(np);
  lyrics.setTrack(np);
  dm.setTrack(np);
  standby.setTrack(np);

  if (app.dataset.state !== 'permission') app.dataset.state = np ? 'playing' : 'empty';
  paintSeek(true);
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
    'music.youtube.com': 'YouTube Music',
    'youtube.com': 'YouTube',
    'open.spotify.com': 'Spotify',
    'soundcloud.com': 'SoundCloud',
    'music.apple.com': 'Apple Music',
    'jiosaavn.com': 'JioSaavn',
    'gaana.com': 'Gaana',
    'deezer.com': 'Deezer',
    'listen.tidal.com': 'TIDAL',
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
  // DM and Standby modes draw their own lyrics; the (hidden) lyrics element only supplies the data.
  const ownView = settings.dm || settings.standby;
  wordMotion.tick(lyrics.element, t, current && !ownView ? moodsOf(settings) : NO_MOODS);
  if (current && settings.dm) dm.tick(lyrics.element, t);
  if (current && settings.standby) standby.tick(lyrics.element, t);
  if (current && !app.classList.contains('idle')) paintSeek();
  requestAnimationFrame(frame);
};

// ---------- Seek bar ----------
// Shows where the player is (no lyric offset). Dragging previews the time; letting go seeks.

const seekBox = $<HTMLElement>('.seek');
const seekRange = $<HTMLInputElement>('.seek-range');
const elapsedEl = $<HTMLElement>('.seek-elapsed');
const remainingEl = $<HTMLElement>('.seek-remaining');
let scrubbing = false;
// Right after a seek the player can take a moment to report its new position: hold the
// bar where it was dropped instead of letting it jump back.
let held: { ms: number; at: number } | null = null;
let lastSeekPaint = 0;

const fmtTime = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function paintSeek(force = false) {
  const now = performance.now();
  if (!force && now - lastSeekPaint < 100) return;
  lastSeekPaint = now;
  const d = clock.durationMs;
  seekBox.classList.toggle('no-duration', !d);
  if (!d) return;
  if (seekRange.max !== String(d)) seekRange.max = String(d);
  let pos = clock.playerNow();
  if (held) {
    const expected = held.ms + (current?.isPlaying ? now - held.at : 0);
    if (Math.abs(pos - expected) < 1500 || now - held.at > 2500) held = null;
    else pos = expected;
  }
  const v = scrubbing ? Number(seekRange.value) : Math.min(pos, d);
  if (!scrubbing) seekRange.value = String(Math.round(v));
  seekRange.style.setProperty('--p', `${(v / d) * 100}%`);
  elapsedEl.textContent = fmtTime(v);
  remainingEl.textContent = `-${fmtTime(d - v)}`;
}

seekRange.addEventListener('input', () => {
  scrubbing = true;
  paintSeek(true);
  wake();
});
seekRange.addEventListener('change', () => {
  const ms = Number(seekRange.value);
  bridge.seek(ms);
  held = { ms, at: performance.now() };
  scrubbing = false;
  paintSeek(true);
});

// ---------- Settings ----------

let settings: Settings = loadSettings();
/** Full-screen lyrics: artwork and controls hide when idle; taps on empty space toggle them. */
const isFullscreen = () => settings.fullscreen;
const settingsPanel = $<HTMLElement>('#settings');
// Every button that opens settings (top-left gear, DM back arrow, DM "+").
const settingsButtons = [...document.querySelectorAll<HTMLElement>('[data-action="open-settings"]')];
let settingsOpener: HTMLElement | null = null;
const moodsMaster = $<HTMLInputElement>('input[data-master="moods"]');

function applySettings(next: Settings) {
  const prev = settings;
  settings = next;
  saveSettings(next);

  const html = document.documentElement;
  html.classList.toggle('oled', next.oled);
  html.classList.toggle('fullscreen', next.fullscreen);
  html.classList.toggle('dm-mode', next.dm);
  html.classList.toggle('standby-mode', next.standby);
  // Which lyrics view is picked; settings show only the options for it (data-view-only).
  const view = next.dm ? 'dm' : next.standby ? 'standby' : 'classic';
  html.dataset.view = view;
  // Standby mode's clock and date can each be switched off.
  html.classList.toggle('sb-no-clock', !next.standbyClock);
  html.classList.toggle('sb-no-date', !next.standbyDate);
  html.dataset.sbStyle = String(next.standbyStyle);
  standby.setStyle(next.standbyStyle);
  html.dataset.accent = next.accent;
  html.dataset.font = next.font;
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
  for (const b of settingsPanel.querySelectorAll<HTMLElement>('[data-action="font"]')) {
    b.setAttribute('aria-checked', String(b.dataset.value === next.font));
  }
  for (const b of settingsPanel.querySelectorAll<HTMLElement>('[data-action="accent"]')) {
    b.setAttribute('aria-checked', String(b.dataset.value === next.accent));
  }
  for (const b of settingsPanel.querySelectorAll<HTMLElement>('[data-action="view"]')) {
    b.setAttribute('aria-checked', String(b.dataset.value === view));
  }
  for (const b of settingsPanel.querySelectorAll<HTMLElement>('[data-action="sb-style"]')) {
    b.setAttribute('aria-checked', String(b.dataset.value === String(next.standbyStyle)));
  }

  // Leaving full-screen mode or switching DM / Standby: bring the artwork back (and shrink zoomed lyrics).
  if (prev.fullscreen !== next.fullscreen || prev.dm !== next.dm || prev.standby !== next.standby) wake();

  // Lyrics area or text size changed: settle the current line into its new spot.
  if (prev.fullscreen !== next.fullscreen || prev.textSize !== next.textSize) {
    requestAnimationFrame(() => focus.recenter(true));
  }
  // New font: lines change height once its file has loaded, so re-centre after that.
  if (prev.font !== next.font) {
    void document.fonts
      .load(`700 40px "${FONT_FACE[next.font]}"`)
      .catch(() => undefined)
      .then(() => requestAnimationFrame(() => focus.recenter(true)));
  }
}

const isSettingsOpen = () => app.classList.contains('settings-open');

function openSettings(opener?: HTMLElement) {
  settingsOpener = opener ?? null;
  app.classList.add('settings-open');
  settingsPanel.removeAttribute('inert');
  settingsPanel.setAttribute('aria-hidden', 'false');
  for (const b of settingsButtons) b.setAttribute('aria-expanded', 'true');
  wake();
  settingsPanel.querySelector<HTMLElement>('[data-action="close-settings"]')?.focus({ preventScroll: true });
}

function closeSettings() {
  if (!isSettingsOpen()) return;
  app.classList.remove('settings-open');
  settingsPanel.setAttribute('inert', '');
  settingsPanel.setAttribute('aria-hidden', 'true');
  for (const b of settingsButtons) b.setAttribute('aria-expanded', 'false');
  // Return focus to whichever button opened it, or the one visible in this layout.
  const visible = settingsButtons.find((b) => b.offsetParent !== null);
  (settingsOpener?.offsetParent ? settingsOpener : visible)?.focus({ preventScroll: true });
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
  'open-settings': (btn) => (isSettingsOpen() ? closeSettings() : openSettings(btn)),
  'close-settings': () => closeSettings(),
  'text-size': (btn) => {
    const value = btn?.dataset.value as TextSize | undefined;
    if (value && value in TEXT_SCALE) applySettings({ ...settings, textSize: value });
  },
  font: (btn) => {
    const value = btn?.dataset.value as LyricFont | undefined;
    if (value && FONTS.includes(value)) applySettings({ ...settings, font: value });
  },
  // Lyrics view: Classic, Messages (DM mode) or Standby. Only one at a time.
  view: (btn) => {
    const value = btn?.dataset.value;
    if (value === 'classic' || value === 'dm' || value === 'standby') {
      applySettings({ ...settings, dm: value === 'dm', standby: value === 'standby' });
    }
  },
  'sb-style': (btn) => {
    const value = Number(btn?.dataset.value);
    if (value === 1 || value === 2 || value === 3) applySettings({ ...settings, standbyStyle: value });
  },
  accent: (btn) => {
    const value = btn?.dataset.value as Accent | undefined;
    if (value && ACCENTS.includes(value)) applySettings({ ...settings, accent: value });
  },
  play: () => bridge.togglePlay(),
  'open-spotify': () => bridge.openSpotify?.(),
  'open-pro': () => (closeUpgrade(), bridge.openPro?.()),
  'open-upgrade': () => openUpgrade(),
  'close-upgrade': () => closeUpgrade(),
  'upgrade-more': () => setUpgradeExpanded(true),
  next: () => bridge.next(),
  previous: () => bridge.previous(),
  fullscreen: () => bridge.toggleFullscreen?.(),
  'leave-fullscreen': () => bridge.leaveFullscreen?.(),
  exit: () => bridge.exit?.(),
  grant: () => void bridge.permission?.request(),
};

app.addEventListener('click', (e) => {
  const btn = (e.target as Element).closest<HTMLElement>('[data-action]');
  if (btn) actions[btn.dataset.action!]?.(btn);
});

window.addEventListener('keydown', (e) => {
  if (isUpgradeOpen()) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeUpgrade();
    }
    return;
  }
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
    n: 'next',
    p: 'previous',
    Escape: 'leave-fullscreen', // never quits: close the app with its ✕ or the window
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
  isFullscreen() &&
  !settings.dm &&
  !settings.standby &&
  app.classList.contains('idle') &&
  !portraitLayout.matches &&
  app.dataset.state === 'playing';

let idleTimer: number | undefined;
function goIdle() {
  if (isSettingsOpen() || isUpgradeOpen()) return; // keep everything up while a panel is open
  app.classList.add('idle');
  if (shouldExpand()) focus.setExpanded(true);
}
function wake() {
  app.classList.remove('idle');
  if (current) paintSeek(true);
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
    if (pathHas(e, 'button, [data-action], a, select, input, label, .settings, .upgrade')) {
      wake(); // a control: keep the UI up while it's being used
      return;
    }
    if (pathHas(e, '.lyrics-line, .msg')) {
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

// ---------- Settings: open-source licences ----------
// Licence texts ship with every app (web/public/licenses) and load when a row is opened.
for (const d of document.querySelectorAll<HTMLDetailsElement>('.licences details[data-licence]')) {
  d.addEventListener('toggle', () => {
    const pre = d.querySelector('pre');
    if (!d.open || !pre || pre.textContent) return;
    pre.textContent = 'Loading…';
    fetch(`./licenses/${d.dataset.licence}`)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((text) => (pre.textContent = text))
      .catch(() => (pre.textContent = 'Could not load this licence text.'));
  });
}

// ---------- Links ----------
// Links come from our footer and from lyric providers (songwriter credits). Only plain web
// links are allowed (no javascript: or other schemes), and on Windows they open in the default
// browser instead of a bare in-app window. Android and the extension already open them outside.
window.addEventListener(
  'click',
  (e) => {
    const link = e.composedPath().find((n): n is HTMLAnchorElement => n instanceof HTMLAnchorElement);
    if (!link || !link.getAttribute('href')) return;
    let url: URL;
    try {
      url = new URL(link.href);
    } catch {
      e.preventDefault();
      return;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (bridge.openExternal) {
      e.preventDefault();
      bridge.openExternal(url.href);
    }
  },
  { capture: true },
);

// ---------- Toast & Android back button ----------

const toastEl = $<HTMLElement>('.toast');
let toastTimer: number | undefined;
function showToast(text: string, ms = 2000) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), ms);
}

// Called by the Android shell (MainActivity) on every back press. Back closes settings first;
// otherwise the first press only warns, and a second press within 2 seconds exits.
const BACK_TO_EXIT_MS = 2000;
let lastBackAt = 0;
(window as unknown as { __nowlyricsBack: () => 'handled' | 'exit' }).__nowlyricsBack = () => {
  if (isUpgradeOpen()) {
    closeUpgrade();
    return 'handled';
  }
  if (isSettingsOpen()) {
    closeSettings();
    return 'handled';
  }
  const now = Date.now();
  if (now - lastBackAt < BACK_TO_EXIT_MS) return 'exit';
  lastBackAt = now;
  showToast('Press back again to exit', BACK_TO_EXIT_MS);
  return 'handled';
};

// ---------- NowLyrics (lite): "NowLyrics Pro" sheet ----------

const LITE_INTRO_KEY = 'nowlyrics.liteIntroSeen';
const upgradeEl = $<HTMLElement>('.upgrade');
const upgradeMoreBtn = $<HTMLButtonElement>('[data-action="upgrade-more"]');
const upgradeCloseBtn = upgradeEl.querySelector<HTMLButtonElement>('[data-action="close-upgrade"]')!;
const isUpgradeOpen = () => app.classList.contains('upgrade-open');

function setUpgradeExpanded(on: boolean) {
  upgradeEl.classList.toggle('expanded', on);
  upgradeMoreBtn.setAttribute('aria-expanded', String(on));
  upgradeCloseBtn.textContent = on ? 'Got it' : 'Not now';
  if (on) upgradeCloseBtn.focus({ preventScroll: true });
}

function openUpgrade() {
  if (isSettingsOpen()) closeSettings();
  setUpgradeExpanded(false);
  app.classList.add('upgrade-open');
  upgradeEl.removeAttribute('inert');
  upgradeEl.setAttribute('aria-hidden', 'false');
  wake();
  const primary = upgradeEl.querySelector<HTMLElement>(
    document.documentElement.classList.contains('pro-installed') ? '[data-action="open-pro"]' : '[data-action="upgrade-more"]',
  );
  primary?.focus({ preventScroll: true });
}

function closeUpgrade() {
  if (!isUpgradeOpen()) return;
  app.classList.remove('upgrade-open');
  upgradeEl.setAttribute('inert', '');
  upgradeEl.setAttribute('aria-hidden', 'true');
  try {
    localStorage.setItem(LITE_INTRO_KEY, '1');
  } catch {
    /* storage unavailable: the intro may show again next time */
  }
  wake();
}

function liteIntroSeen() {
  try {
    return localStorage.getItem(LITE_INTRO_KEY) === '1';
  } catch {
    return false;
  }
}

// ---------- Boot ----------

applySettings(settings);
requestAnimationFrame(frame);

async function boot() {
  if (bridge.info) edition = await bridge.info();
  const lite = edition.edition === 'lite';
  document.documentElement.classList.toggle('lite', lite);
  document.documentElement.classList.toggle('pro-installed', !!edition.proInstalled);
  $('.about-app').textContent = appName();
  seekRange.disabled = !edition.canSeek;
  if (lite) {
    // Introduce NowLyrics Pro once, shortly after the first launch (not if it's already installed).
    if (!liteIntroSeen() && !edition.proInstalled) window.setTimeout(openUpgrade, 1500);
    // Pro may get installed while this app is in the background: check again on return.
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState !== 'visible' || !bridge.info) return;
      const info = await bridge.info();
      document.documentElement.classList.toggle('pro-installed', !!info.proInstalled);
    });
  }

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
