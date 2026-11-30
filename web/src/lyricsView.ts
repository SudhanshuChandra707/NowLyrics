import '@uimaxbai/am-lyrics/am-lyrics.js';
import type { NowPlaying } from './bridge/types';
import { anyMood, type Moods } from './wordMotion';

type AmLyricsElement = HTMLElement & {
  currentTime: number;
  paused: boolean;
};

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
    if (this.el) this.el.currentTime = positionMs;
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
// credit but label the link "Visit", and add a line linking to the NowLyrics author.

const AUTHOR_URL = 'https://github.com/SudhanshuChandra707';

function tweakFooter(root: ShadowRoot) {
  const version = root.querySelector<HTMLElement>('.lyrics-footer .version-info');
  if (!version) return;
  const link = version.querySelector<HTMLAnchorElement>('a[href*="apple-music-web-components"]');
  if (link && link.textContent?.trim() !== 'Visit') link.textContent = 'Visit';
  if (!version.parentElement?.querySelector('.nowlyrics-credit')) {
    const line = document.createElement('span');
    line.className = 'version-info nowlyrics-credit';
    line.style.marginTop = '8px';
    const a = document.createElement('a');
    a.href = AUTHOR_URL;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = 'Star me on GitHub';
    line.appendChild(a);
    version.after(line);
  }
}

/** The footer is rebuilt when lyrics reload or the source is switched: re-apply each time. */
function watchFooter(root: ShadowRoot) {
  tweakFooter(root);
  // Cheap and idempotent: once applied, re-running finds nothing to change (no loop).
  new MutationObserver(() => tweakFooter(root)).observe(root, { childList: true, subtree: true });
}
