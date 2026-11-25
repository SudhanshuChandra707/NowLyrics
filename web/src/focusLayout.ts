/**
 * "Focus" layout for full-screen lyrics when the UI is asleep.
 *
 * Landscape: the lyrics grow to fill the whole screen. The column widens to full width and the
 * font scales by the same ratio, so lines wrap the same way. The current line is re-centred
 * and the change is animated FLIP-style: the pane starts transformed so the active line sits
 * exactly where it was, then eases to its new place on an Apple-style curve.
 *
 * (Portrait is pure CSS: the pane slides up into the header's space; see styles.css.)
 */

type AmLyricsElement = HTMLElement & {
  lineMotion?: string;
  /** Internal am-lyrics method (present in the published bundle). */
  scrollToActiveLineYouLy?: (line: HTMLElement, force?: boolean) => void;
};

/** iOS sheet / Apple Music curve: fast start, long soft settle, no overshoot. */
export const APPLE_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const DURATION_MS = 750;
const MAX_ZOOM = 1.9;

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export class FocusLayout {
  private expanded = false;

  constructor(
    private app: HTMLElement,
    private pane: HTMLElement,
    private host: HTMLElement,
  ) {}

  get isExpanded() {
    return this.expanded;
  }

  private parts() {
    const el = this.host.querySelector<AmLyricsElement>('am-lyrics');
    const root = el?.shadowRoot;
    const container = root?.querySelector<HTMLElement>('.lyrics-container') ?? null;
    const active = root?.querySelector<HTMLElement>('.lyrics-line.active') ?? null;
    const sample = active ?? root?.querySelector<HTMLElement>('.lyrics-line') ?? null;
    return { el, container, active, sample };
  }

  /** Scroll so the current line sits at the component's selected position. */
  recenter(animated: boolean) {
    const { el, active } = this.parts();
    if (!el || !active || typeof el.scrollToActiveLineYouLy !== 'function') return;
    if (animated) {
      el.scrollToActiveLineYouLy(active, true);
      return;
    }
    const prev = el.lineMotion;
    el.lineMotion = 'instant';
    try {
      el.scrollToActiveLineYouLy(active, true);
    } finally {
      el.lineMotion = prev;
    }
  }

  setExpanded(on: boolean, animate = true) {
    if (on === this.expanded) return;
    const { el, container, active, sample } = this.parts();
    if (on && (!el || !container || !sample)) return; // no lyrics on screen: nothing to grow

    // Where the active line is right now, including any animation in flight.
    const before = active?.getBoundingClientRect();
    const fontBefore = active ? parseFloat(getComputedStyle(active).fontSize) : 0;
    this.pane.getAnimations().forEach((a) => a.cancel());

    const s = this.app.style;
    if (on) {
      // Freeze the current sizes as the base, then scale them by the width gain.
      const cs = getComputedStyle(container!);
      s.setProperty('--focus-font', `${parseFloat(getComputedStyle(sample!).fontSize)}px`);
      s.setProperty('--focus-gap', `${parseFloat(cs.getPropertyValue('--am-lyrics-line-spacing')) || 25}px`);
      s.setProperty('--focus-pad', `${parseFloat(cs.getPropertyValue('--lyplus-padding-line')) || 8}px`);
      const oldWidth = this.host.getBoundingClientRect().width;
      this.app.classList.add('expanded');
      const newWidth = this.host.getBoundingClientRect().width;
      const zoom = Math.min(MAX_ZOOM, Math.max(1, newWidth / Math.max(1, oldWidth)));
      s.setProperty('--lyric-zoom', zoom.toFixed(4));
    } else {
      this.app.classList.remove('expanded');
      for (const p of ['--focus-font', '--focus-gap', '--focus-pad', '--lyric-zoom']) s.removeProperty(p);
    }
    this.expanded = on;

    this.recenter(false);

    if (!animate || !active || !before || !before.height || reducedMotion()) return;

    // FLIP: transform the pane so the active line appears where it was, then release.
    const after = active.getBoundingClientRect();
    const fontAfter = parseFloat(getComputedStyle(active).fontSize);
    if (!after.height || !fontAfter) return;
    const k = fontBefore / fontAfter;
    const p = this.pane.getBoundingClientRect();
    const tx = before.left - p.left - (after.left - p.left) * k;
    const ty = before.top - p.top - (after.top - p.top) * k;
    this.pane.animate(
      [
        { transformOrigin: '0 0', transform: `translate(${tx}px, ${ty}px) scale(${k})` },
        { transformOrigin: '0 0', transform: 'none' },
      ],
      { duration: DURATION_MS, easing: APPLE_EASE },
    );
  }
}
