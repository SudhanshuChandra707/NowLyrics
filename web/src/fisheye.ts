/**
 * Fisheye: a soft magnifying lens that follows the word being sung.
 *
 * Every frame, the lens position is worked out from the word timings (it glides through each
 * word as it is sung) and each word gets a target size from a Gaussian of its distance to the
 * lens. Each word's actual size then chases that target on a spring, so zooming in and out has
 * a little momentum and a soft settle instead of snapping. Words beside a magnified word are
 * pushed apart (from the sprung sizes) so nothing overlaps.
 *
 * Uses the individual `scale` / `translate` CSS properties, which combine with the `transform`
 * am-lyrics already animates on `.lyrics-word` instead of replacing it.
 */

const STRENGTH = 0.32; // current word grows by up to 32%
const SPREAD = 0.75; // lens width, in words
const RAMP_MS = 280; // fade the lens in before the first word / out after the last

// Spring: slightly under-damped (damping ratio ~0.78) for a gentle, iOS-like settle.
const STIFFNESS = 190;
const DAMPING = 21.5;
const MAX_STEP = 1 / 120; // integrate in small steps for stability
const REST = 0.0006;

interface WordState {
  el: HTMLElement;
  start: number;
  end: number;
  width: number;
  row: number;
  s: number; // current (sprung) scale
  v: number; // scale velocity, per second
}

interface LineState {
  words: WordState[];
  layoutKey: string;
  active: boolean;
}

const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);

export class Fisheye {
  private lines = new Map<HTMLElement, LineState>();
  private lastFrame = 0;

  /** Call every animation frame. `timeMs` is the lyric clock. */
  tick(host: HTMLElement | null, timeMs: number, enabled: boolean) {
    const now = performance.now();
    const dt = this.lastFrame ? Math.min((now - this.lastFrame) / 1000, 1 / 20) : 1 / 60;
    this.lastFrame = now;

    const active = enabled
      ? (host?.shadowRoot?.querySelector<HTMLElement>('.lyrics-line.active') ?? null)
      : null;

    for (const state of this.lines.values()) state.active = false;
    if (active) {
      let state = this.lines.get(active);
      if (!state) {
        state = { words: [], layoutKey: '', active: true };
        this.lines.set(active, state);
      }
      state.active = true;
      // Re-measure when the line's box changes (rotation, text size, focus zoom).
      const key = `${active.offsetWidth}x${active.offsetHeight}`;
      if (key !== state.layoutKey) {
        state.layoutKey = key;
        state.words = measure(active, state.words);
      }
    }

    for (const [line, state] of this.lines) {
      if (!line.isConnected) {
        this.lines.delete(line); // new song: elements are gone
        continue;
      }
      const targets = state.active ? lensTargets(state.words, timeMs) : null;
      let moving = false;
      state.words.forEach((w, i) => {
        if (spring(w, targets ? targets[i] : 1, dt)) moving = true;
      });
      layout(state.words);
      if (!state.active && !moving) {
        for (const w of state.words) write(w.el, 1, 0);
        this.lines.delete(line);
      }
    }
  }
}

/** Target scale for each word of the active line. */
function lensTargets(words: WordState[], t: number): number[] {
  if (!words.length) return [];
  const first = words[0];
  const last = words[words.length - 1];

  // Lens position in word units: word i spans [i, i + 1).
  let p = 0;
  if (t >= last.end) p = words.length;
  else if (t > first.start) {
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (t < w.start) {
        p = i; // in a gap: rest between words
        break;
      }
      if (t < w.end) {
        p = i + (t - w.start) / Math.max(1, w.end - w.start);
        break;
      }
    }
  }

  let amp = 1;
  if (t < first.start) amp = Math.max(0, 1 - (first.start - t) / RAMP_MS);
  else if (t > last.end) amp = Math.max(0, 1 - (t - last.end) / RAMP_MS);
  amp = easeOut(amp);

  return words.map((_, i) => {
    const d = i + 0.5 - p;
    return 1 + STRENGTH * amp * Math.exp(-(d * d) / (2 * SPREAD * SPREAD));
  });
}

/** Advance one word's scale toward `target`. Returns true while it is still moving. */
function spring(w: WordState, target: number, dt: number): boolean {
  let left = dt;
  while (left > 0) {
    const h = Math.min(MAX_STEP, left);
    const accel = STIFFNESS * (target - w.s) - DAMPING * w.v;
    w.v += accel * h;
    w.s += w.v * h;
    left -= h;
  }
  if (Math.abs(target - w.s) < REST && Math.abs(w.v) < REST * 10) {
    w.s = target;
    w.v = 0;
    return false;
  }
  return true;
}

/** Per visual row, keep the most magnified word in place and push the others outward. */
function layout(words: WordState[]) {
  let rowStart = 0;
  while (rowStart < words.length) {
    let rowEnd = rowStart;
    while (rowEnd + 1 < words.length && words[rowEnd + 1].row === words[rowStart].row) rowEnd++;
    let anchor = rowStart;
    for (let i = rowStart; i <= rowEnd; i++) if (words[i].s > words[anchor].s) anchor = i;
    const extra = (i: number) => words[i].width * (words[i].s - 1);

    write(words[anchor].el, words[anchor].s, 0);
    let acc = extra(anchor) / 2;
    for (let j = anchor + 1; j <= rowEnd; j++) {
      write(words[j].el, words[j].s, acc + extra(j) / 2);
      acc += extra(j);
    }
    acc = extra(anchor) / 2;
    for (let j = anchor - 1; j >= rowStart; j--) {
      write(words[j].el, words[j].s, -(acc + extra(j) / 2));
      acc += extra(j);
    }
    rowStart = rowEnd + 1;
  }
}

function measure(line: HTMLElement, previous: WordState[]): WordState[] {
  const prev = new Map(previous.map((w) => [w.el, w]));
  const els = line.querySelectorAll<HTMLElement>('.main-vocal-container .lyrics-word');
  const words: WordState[] = [];
  for (const el of els) {
    const start = Number(el.dataset.virtualWordStart);
    const end = Number(el.dataset.virtualWordEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const old = prev.get(el);
    // offset* ignore transforms, so these are the unmagnified layout values.
    words.push({
      el,
      start,
      end,
      width: el.offsetWidth,
      row: Math.round(el.offsetTop),
      s: old?.s ?? 1,
      v: old?.v ?? 0,
    });
  }
  return words;
}

function write(el: HTMLElement, scale: number, dx: number) {
  if (Math.abs(scale - 1) < 0.002 && Math.abs(dx) < 0.3) {
    el.style.removeProperty('scale');
    el.style.removeProperty('translate');
    return;
  }
  el.style.scale = scale.toFixed(4);
  el.style.translate = `${dx.toFixed(2)}px 0`;
}
