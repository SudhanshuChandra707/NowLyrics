import '@uimaxbai/am-lyrics/am-lyrics.js';
import type { NowPlaying } from './bridge/types';
import { anyMood, type Moods } from './wordMotion';

type AmLyricsElement = HTMLElement & {
  currentTime: number;
  paused: boolean;
};

// ---------- Hindi (and other Indic) words ----------
// For a short word that is held for a while, am-lyrics splits the word into one inline-block per
// code point so each letter can grow and glow. In Devanagari a vowel sign or anusvara (ी ो ं…)
// is its own code point, so it ends up in a box away from its consonant and the browser draws it
// on a dotted circle: "न◌ी◌ंद◌ो◌ं". am-lyrics already skips this effect for Arabic and Hebrew;
// do the same for any word where letters are built from more than one code point. Such words keep
// the normal word wipe; Latin, Chinese, Japanese and Korean words are unaffected.
// (Patches am-lyrics 1.9.2's static characterMotionMode; the package version is pinned for it.)

type MotionMode = (text: string, durationMs: number, background?: boolean) => string;
const AmLyricsClass = customElements.get('am-lyrics') as
  | (CustomElementConstructor & { characterMotionMode?: MotionMode })
  | undefined;
const graphemes = 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

/** True when splitting `text` per code point would break a letter apart. */
function splitsLetters(text: string) {
  if (graphemes) return Array.from(text).length !== Array.from(graphemes.segment(text)).length;
  return /[\p{M}‌‍]/u.test(text);
}

const originalMotionMode = AmLyricsClass?.characterMotionMode;
if (AmLyricsClass && typeof originalMotionMode === 'function') {
  AmLyricsClass.characterMotionMode = function (text, durationMs, background = false) {
    return splitsLetters(text.trim()) ? 'none' : originalMotionMode.call(this, text, durationMs, background);
  };
}

/**
 * Shadow-root tweaks Monochrome injects for its fullscreen lyrics.
 * Adapted from monochrome-music/monochrome js/lyrics.js (applyFullscreenLyricsShadowTweaks), Apache-2.0.
 */
const FULLSCREEN_TWEAKS = `
  .lyrics-container {
    scrollbar-width: none !important;
    -ms-overflow-style: none !important;
  }
  .lyrics-container::-webkit-scrollbar {
    width: 0 !important;
    height: 0 !important;
    display: none !important;
    background: transparent !important;
  }
  .lyrics-line {
    transform-origin: left center;
    transition:
      opacity 0.42s ease,
      transform 0.55s cubic-bezier(0.22, 1, 0.36, 1) var(--lyrics-line-delay, 0ms),
      filter 0.48s cubic-bezier(0.22, 1, 0.36, 1) !important;
  }
  .lyrics-line:not(.active):not(.pre-active) {
    opacity: 0.44;
  }
  .lyrics-line-container {
    transition:
      transform 0.72s cubic-bezier(0.22, 1, 0.36, 1),
      background-color 0.3s ease,
      color 0.3s ease !important;
  }
  .lyrics-line.active .lyrics-line-container,
  .lyrics-line.pre-active .lyrics-line-container {
    transition:
      transform 0.56s cubic-bezier(0.22, 1, 0.36, 1),
      background-color 0.22s ease,
      color 0.22s ease !important;
  }
  .lyrics-line.active .lyrics-line-container {
    transform: scale(1.015);
  }
  .no-lyrics {
    opacity: 0.55;
  }
  /* Sung out (.nl-sung, see markSungLines): every word has finished, but am-lyrics keeps the line
     active until the next one starts (up to 7 s later). Ease it into the look it will have once
     the next line takes over, while it stays active so scrolling and the moods are unchanged.
     The highlight colour is turned down through --lyplus-text-primary, which every wipe, glow and
     finished word paints with; --nl-sung-fade is registered below so that colour can ease. */
  .lyrics-line.active.nl-sung:not(.lyrics-gap) {
    --nl-sung-fade: 45%; /* = --lyplus-text-secondary */
    --lyplus-text-primary: color-mix(in srgb, var(--lyplus-lyrics-palette), transparent var(--nl-sung-fade));
    opacity: 0.44;
  }
  /* Same opacity and blur as am-lyrics gives a line that is no longer active. */
  .lyrics-container:not(.is-unsynced):not(.not-focused) .lyrics-line.active.nl-sung:not(.lyrics-gap) {
    opacity: var(--lyric-distance-opacity, 0.46);
  }
  .lyrics-container.blur-inactive-enabled:not(.not-focused)
    .lyrics-line.active.nl-sung:not(.lyrics-gap, [data-lyric-viewport='far']) {
    filter: blur(var(--lyric-distance-blur, var(--lyplus-blur-amount)));
  }
  .lyrics-line.active.nl-sung .lyrics-line-container {
    transform: scale(var(--lyric-line-rest-scale, var(--am-lyrics-inactive-scale)));
  }
  .lyrics-container:not(.reduced-motion) .lyrics-line.active.nl-sung:not(.lyrics-gap) {
    transition:
      opacity 0.8s ease,
      transform 0.55s cubic-bezier(0.22, 1, 0.36, 1) var(--lyrics-line-delay, 0ms),
      filter 0.8s ease,
      --nl-sung-fade 0.8s ease !important;
  }
  .lyrics-container:not(.reduced-motion) .lyrics-line.active.nl-sung .lyrics-line-container {
    transition:
      transform 0.8s cubic-bezier(0.22, 1, 0.36, 1),
      background-color 0.3s ease,
      color 0.3s ease !important;
  }
  /* Moods (see wordMotion.ts). Words grow from just below their middle, like a lens. */
  :host(.moods) .lyrics-word {
    transform-origin: 50% 70%;
  }
  /* Focus: other lines sink toward black the further they are from the one being sung. */
  :host(.mood-focus) .lyrics-line:not(.active) {
    opacity: 0.03 !important;
  }
  :host(.mood-focus) .lyrics-line:not(.active)[data-focus-distance='1'] {
    opacity: 0.16 !important;
  }
  :host(.mood-focus) .lyrics-line:not(.active)[data-focus-distance='2'] {
    opacity: 0.07 !important;
  }
  /* A sung-out line sinks to where it will sit once the next line starts. */
  :host(.mood-focus) .lyrics-line.active.nl-sung:not(.lyrics-gap) {
    opacity: 0.16 !important;
  }
  /* Credits footer stays in the app font whatever the Lyrics font is. */
  .lyrics-footer {
    font-family: var(--font-family);
    font-size-adjust: none;
    font-synthesis-weight: auto;
    letter-spacing: normal;
  }
  /* Credits footer: the am-lyrics line smaller, the NowLyrics line under it. */
  .lyrics-footer .amlyrics-credit {
    font-size: 0.72em;
    opacity: 0.75;
  }
  .lyrics-footer .amlyrics-credit a {
    font-size: 0.85em;
  }
  .lyrics-footer .nowlyrics-credit {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 2px;
    line-height: 1.4;
  }
  .lyrics-footer .nowlyrics-credit a,
  .lyrics-footer .nowlyrics-credit b {
    white-space: nowrap;
  }
`;

export interface LyricsOptions {
  blur: boolean;
  hidePlayed: boolean;
  moods: Moods;
}

/** Owns the <am-lyrics> element: one fresh element per track so it fetches exactly once. */
export class LyricsView {
  private el: AmLyricsElement | null = null;
  private trackKey: string | null = null;
  private pending: number | undefined;
  private options: LyricsOptions = {
    blur: true,
    hidePlayed: false,
    moods: { fisheye: false, drop: false, focus: false, wave: false },
  };

  /** The live <am-lyrics> element, if one is mounted. */
  get element(): HTMLElement | null {
    return this.el;
  }

  setOptions(options: LyricsOptions) {
    this.options = options;
    if (this.el) applyOptions(this.el, options);
  }

  constructor(
    private host: HTMLElement,
    private onLineClick: (lyricMs: number) => void,
  ) {}

  /** Call on every update; remounts only when the track actually changes. */
  setTrack(np: NowPlaying | null) {
    this.latest = np;
    const key = np ? np.trackKey : null;
    if (this.el) this.el.paused = !np?.isPlaying;
    if (key === this.trackKey) return;
    this.trackKey = key;

    // Players often send title, then artist/album/duration a moment later: wait for it to settle.
    clearTimeout(this.pending);
    this.pending = window.setTimeout(() => this.mount(np), np ? 300 : 0);
  }

  /** Called every animation frame. */
  tick(positionMs: number) {
    if (!this.el) return;
    this.el.currentTime = positionMs;
    markSungLines(this.el, positionMs);
  }

  private latest: NowPlaying | null = null;

  private mount(initial: NowPlaying | null) {
    // Use the freshest metadata for the same track, not the first partial update.
    const np = this.latest && initial && this.latest.trackKey === initial.trackKey ? this.latest : initial;
    this.el?.remove();
    this.el = null;
    if (!np) return;

    const el = document.createElement('am-lyrics') as AmLyricsElement;
    el.setAttribute('song-title', np.title);
    el.setAttribute('song-artist', np.artist);
    if (np.album) el.setAttribute('song-album', np.album);
    if (np.durationMs) el.setAttribute('song-duration', String(Math.round(np.durationMs)));
    el.setAttribute('query', `${np.title} ${np.artist}`.trim());
    el.setAttribute('highlight-color', '#ffffff');
    el.setAttribute('autoscroll', '');
    el.setAttribute('interpolate', '');
    el.paused = !np.isPlaying;
    applyOptions(el, this.options);
    el.addEventListener('line-click', (e) => {
      const ts = (e as CustomEvent<{ timestamp: number }>).detail?.timestamp;
      if (typeof ts === 'number') this.onLineClick(ts);
    });

    this.host.appendChild(el);
    this.el = el;
    injectTweaks(el);
  }
}

function applyOptions(el: HTMLElement, o: LyricsOptions) {
  el.toggleAttribute('no-blur', !o.blur);
  el.toggleAttribute('hide-played-lines', o.hidePlayed);
  el.classList.toggle('moods', anyMood(o.moods));
  el.classList.toggle('mood-focus', o.moods.focus);
}

// ---------- Lines that have been sung out ----------
// am-lyrics keeps a line active (fully lit) until the next line starts whenever the gap is under
// 7 s, so in a short instrumental break the last line stays highlighted after its last word has
// ended. Mark such a line .nl-sung once all its words are done; the CSS above fades it to the
// look of a line already sung. It keeps .active, so am-lyrics' scrolling, the moods and Focus
// layout still treat it as the current line until the next one takes over.

const SUNG = 'nl-sung';
/** Let the last word's wipe finish before the line starts to fade. */
const SUNG_GRACE_MS = 150;

// Custom properties only transition when registered. Registration is document-wide, so it also
// covers the shadow root. Without it (older engines) the sung colour simply switches.
try {
  CSS.registerProperty?.({ name: '--nl-sung-fade', syntax: '<percentage>', inherits: false, initialValue: '0%' });
} catch {
  // Already registered (hot reload).
}

/**
 * When the last word of `line` ends, in ms, or null if the line has no word timings (line-timed
 * lyrics just stay lit until the next line, as before). Includes background vocals.
 * Read every frame, but only for the one or two active lines.
 */
function lineWordsEnd(line: HTMLElement): number | null {
  if (line.querySelector('.lyrics-syllable.line-synced')) return null;
  let end = -Infinity;
  for (const syllable of line.querySelectorAll<HTMLElement>('.lyrics-syllable[data-end-time]')) {
    const e = Number(syllable.dataset.endTime);
    if (Number.isFinite(e) && e > end) end = e;
  }
  const start = Number(line.dataset.startTime) || 0;
  return end > start ? end : null;
}

function markSungLines(el: HTMLElement, timeMs: number) {
  const root = el.shadowRoot;
  if (!root) return;
  // Lines am-lyrics has let go of no longer need the mark.
  for (const line of root.querySelectorAll<HTMLElement>(`.lyrics-line.${SUNG}:not(.active)`)) {
    line.classList.remove(SUNG);
  }
  // Toggling both ways also un-marks a line when playback seeks back into it.
  for (const line of root.querySelectorAll<HTMLElement>('.lyrics-line.active:not(.lyrics-gap):not(.lyrics-footer)')) {
    const end = lineWordsEnd(line);
    const sung = end !== null && timeMs >= end + SUNG_GRACE_MS;
    if (line.classList.contains(SUNG) !== sung) line.classList.toggle(SUNG, sung);
  }
}

function injectTweaks(el: HTMLElement) {
  let attempts = 0;
  const tryInject = () => {
    const root = el.shadowRoot;
    if (root) {
      const style = document.createElement('style');
      style.id = 'nowlyrics-fullscreen-tweaks';
      style.textContent = FULLSCREEN_TWEAKS;
      root.appendChild(style);
      watchFooter(root);
      return;
    }
    if (++attempts < 24) requestAnimationFrame(tryInject);
  };
  tryInject();
}

// ---------- Credits footer under the lyrics ----------
// am-lyrics ends every song with "am-lyrics v1.9.2 • Star me on GitHub" (its own repo). Keep that
// credit (smaller, with the link labelled "Visit") and add a NowLyrics line under it:
// app version, author, GitHub and Instagram.

const APP_VERSION = '1.3.2';
const AUTHOR_NAME = 'Shudd';
const AUTHOR_URL = 'https://github.com/SudhanshuChandra707';
const INSTAGRAM_URL = 'https://www.instagram.com/sudhanshu_chandra1?jplx=MTFlcmZwenNmN3Ayaw==';

function footerLink(href: string, text: string) {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = text;
  return a;
}

function bold(text: string) {
  const b = document.createElement('b');
  b.style.fontWeight = '750';
  b.textContent = text;
  return b;
}

function tweakFooter(root: ShadowRoot) {
  const version = root.querySelector<HTMLElement>('.lyrics-footer .version-info:not(.nowlyrics-credit)');
  if (!version) return;
  version.classList.add('amlyrics-credit');
  const link = version.querySelector<HTMLAnchorElement>('a[href*="apple-music-web-components"]');
  if (link && link.textContent?.trim() !== 'Visit') link.textContent = 'Visit';
  if (!version.parentElement?.querySelector('.nowlyrics-credit')) {
    const line = document.createElement('span');
    line.className = 'version-info nowlyrics-credit';
    const row = (...parts: (string | Node)[]) => {
      const span = document.createElement('span');
      span.className = 'credit-row';
      span.append(...parts);
      return span;
    };
    line.append(
      row('App version ', bold(APP_VERSION)),
      row('App by ', bold(AUTHOR_NAME)),
      row(footerLink(AUTHOR_URL, 'Star me on GitHub'), ' • ', footerLink(INSTAGRAM_URL, 'INSTAGRAM')),
    );
    version.after(line);
  }
}

/** The footer is rebuilt when lyrics reload or the source is switched: re-apply each time. */
function watchFooter(root: ShadowRoot) {
  tweakFooter(root);
  // Cheap and idempotent: once applied, re-running finds nothing to change (no loop).
  new MutationObserver(() => tweakFooter(root)).observe(root, { childList: true, subtree: true });
}
