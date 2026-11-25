/**
 * Word-level "moods" for the line being sung: Fisheye, Drop, Focus and Wave.
 *
 * Every frame, a lens position is worked out from the word timings (it glides through each word
 * as it is sung). Each enabled mood turns that into per-word targets: size (Fisheye), height
 * (Drop, Wave) and brightness (Focus, Drop). Each word chases its targets on springs, so every
 * mood has the same soft momentum, and moods can be combined.
 *
 * Fisheye rows are pinned to their text edge (left, or right for RTL) and words beside a
 * magnified word are pushed apart from the sprung sizes, so nothing overlaps or jumps.
 *
 * Writes the individual `scale` / `translate` / `opacity` properties, which combine with the
 * `transform` am-lyrics already animates on `.lyrics-word` instead of replacing it.
 */

export interface Moods {
  fisheye: boolean;
  drop: boolean;
  focus: boolean;
  wave: boolean;
}

export const anyMood = (m: Moods) => m.fisheye || m.drop || m.focus || m.wave;

const FISHEYE_STRENGTH = 0.32; // current word grows by up to 32%
const LENS_SPREAD = 0.75; // lens width, in words
const RAMP_MS = 280; // fade the lens in before the first word / out after the last

const DROP_HEIGHT_EM = 0.55; // unsung words wait this far above the line
const DROP_FLOOR = 0; // ...at this brightness
const DROP_LEAD_MS = 90; // start falling slightly early so the word lands on its beat

const FOCUS_SPREAD = 0.85; // how quickly brightness falls off, in words
const FOCUS_FLOOR = 0.05; // darkest a word in the current line gets

const WAVE_HEIGHT_EM = 0.22; // how far the wave lifts the word being sung
const WAVE_SPREAD = 0.9;

// Springs (stiffness, damping). Size and fade: slightly under-damped, iOS-like settle.
// Height: a touch bouncier when Drop is on, so words land with a small bounce.
const SIZE_SPRING = [190, 21.5] as const;
const FADE_SPRING = [200, 26] as const;
const LIFT_SPRING = [190, 21.5] as const;
const DROP_SPRING = [240, 15] as const;
const MAX_STEP = 1 / 120; // integrate in small steps for stability

interface Spring {
  x: number;
  v: number;
}

interface WordState {
  el: HTMLElement;
  start: number;
  end: number;
  left: number; // unmagnified x within the line's text box
  width: number;
  row: number;
  scale: Spring;
  lift: Spring; // px, negative = up
  fade: Spring; // 0..1 opacity
}

type Align = 'left' | 'right' | 'center';

interface LineState {
  words: WordState[];
  layoutKey: string;
  active: boolean;
  align: Align;
  /** Visible horizontal range in the words' coordinate space (text box + side padding). */
  range: [number, number];
  /** Line font size in px, for em-based heights. */
  em: number;
}

interface Targets {
  scale: number;
  lift: number;
  fade: number;
}

const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const gauss = (d: number, spread: number) => Math.exp(-(d * d) / (2 * spread * spread));

export class WordMotion {
  private lines = new Map<HTMLElement, LineState>();
  private lastFrame = 0;

  /** Call every animation frame. `timeMs` is the lyric clock. */
  tick(host: HTMLElement | null, timeMs: number, moods: Moods) {
    const now = performance.now();
    const dt = this.lastFrame ? Math.min((now - this.lastFrame) / 1000, 1 / 20) : 1 / 60;
    this.lastFrame = now;

    // Instrumental gaps ("• • •") have no words to animate.
    const active = anyMood(moods)
      ? (host?.shadowRoot?.querySelector<HTMLElement>('.lyrics-line.active:not(.lyrics-gap)') ?? null)
      : null;

    for (const state of this.lines.values()) state.active = false;
    if (active) {
      let state = this.lines.get(active);
      const isNew = !state;
      if (!state) {
        state = { words: [], layoutKey: '', active: true, align: 'left', range: [0, 0], em: 16 };
        this.lines.set(active, state);
      }
      state.active = true;
      // Re-measure when the line's box changes (rotation, text size, focus zoom).
      const key = `${active.offsetWidth}x${active.offsetHeight}`;
      if (key !== state.layoutKey) {
        state.layoutKey = key;
        state.words = measure(active, state.words);
        state.align = alignmentOf(active);
        state.range = visibleRange(active, state.words);
        state.em = parseFloat(getComputedStyle(active).fontSize) || 16;
      }
      // Drop: a line that has just become current starts with its unsung words already up
      // and hidden, so they can fall in one by one (rather than first flying up).
      if (isNew && moods.drop) {
        state.words.forEach((w) => {
          if (timeMs < w.start - DROP_LEAD_MS) {
            w.lift.x = -DROP_HEIGHT_EM * state!.em;
            w.fade.x = DROP_FLOOR;
          }
        });
      }
    }

    for (const [line, state] of this.lines) {
      if (!line.isConnected) {
        this.lines.delete(line); // new song: elements are gone
        continue;
      }
      const targets = state.active ? wordTargets(state, timeMs, moods) : null;
      const [liftK, liftC] = moods.drop ? DROP_SPRING : LIFT_SPRING;
      let moving = false;
      state.words.forEach((w, i) => {
        const t = targets?.[i] ?? REST_TARGET;
        if (step(w.scale, t.scale, dt, SIZE_SPRING[0], SIZE_SPRING[1], 0.0006)) moving = true;
        if (step(w.lift, t.lift, dt, liftK, liftC, 0.05)) moving = true;
        if (step(w.fade, t.fade, dt, FADE_SPRING[0], FADE_SPRING[1], 0.002)) moving = true;
        w.fade.x = Math.min(1, Math.max(0, w.fade.x));
      });
      layout(state.words, state.align, state.range);
      if (!state.active && !moving) {
        for (const w of state.words) write(w.el, 1, 0, 0, 1);
        this.lines.delete(line);
      }
    }
  }
}

const REST_TARGET: Targets = { scale: 1, lift: 0, fade: 1 };

/** Per-word targets for the line being sung, from every enabled mood. */
function wordTargets(state: LineState, t: number, moods: Moods): Targets[] {
  const words = state.words;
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

  // Lens strength: fades in just before the first word and out after the last.
  let amp = 1;
  if (t < first.start) amp = Math.max(0, 1 - (first.start - t) / RAMP_MS);
  else if (t > last.end) amp = Math.max(0, 1 - (t - last.end) / RAMP_MS);
  amp = easeOut(amp);

  return words.map((w, i) => {
    const d = i + 0.5 - p;
    let scale = 1;
    let lift = 0;
    let fade = 1;
    if (moods.fisheye) scale += FISHEYE_STRENGTH * amp * gauss(d, LENS_SPREAD);
    if (moods.wave) lift -= WAVE_HEIGHT_EM * state.em * amp * gauss(d, WAVE_SPREAD);
    if (moods.focus) {
      const lit = Math.max(FOCUS_FLOOR, gauss(d, FOCUS_SPREAD));
      fade *= 1 - amp * (1 - lit);
    }
    if (moods.drop && t < w.start - DROP_LEAD_MS) {
      lift -= DROP_HEIGHT_EM * state.em;
      fade *= DROP_FLOOR;
    }
    return { scale, lift, fade };
  });
}

/** Advance a spring toward `target`. Returns true while it is still moving. */
function step(s: Spring, target: number, dt: number, k: number, c: number, rest: number): boolean {
  let left = dt;
  while (left > 0) {
    const h = Math.min(MAX_STEP, left);
    s.v += (k * (target - s.x) - c * s.v) * h;
    s.x += s.v * h;
    left -= h;
  }
  if (Math.abs(target - s.x) < rest && Math.abs(s.v) < rest * 10) {
    s.x = target;
    s.v = 0;
    return false;
  }
  return true;
}

/**
 * Per visual row, make room for magnified words while keeping the row pinned to its text edge
 * (left for left-aligned text, right for right-aligned / RTL, centre for centred). Every offset
 * is a running sum of the words' extra widths, which change smoothly, so rows never jump.
 */
function layout(words: WordState[], align: Align, [minX, maxX]: [number, number]) {
  let rowStart = 0;
  while (rowStart < words.length) {
    let rowEnd = rowStart;
    while (rowEnd + 1 < words.length && words[rowEnd + 1].row === words[rowStart].row) rowEnd++;

    // Visual left-to-right order (DOM order runs right-to-left for RTL text).
    const row = words.slice(rowStart, rowEnd + 1).sort((a, b) => a.left - b.left);
    const naturalLeft = row[0].left;
    const naturalRight = row[row.length - 1].left + row[row.length - 1].width;

    // If the row can't grow by the full amount without leaving the visible area, scale the
    // magnification down just enough to fit. This factor changes smoothly too, so no jumps.
    const growth = row.reduce((sum, w) => sum + w.width * Math.max(0, w.scale.x - 1), 0);
    const room = maxX - minX - (naturalRight - naturalLeft);
    const fit = maxX > minX && growth > room ? Math.max(0, room) / growth : 1;

    const dx = new Array<number>(row.length);
    const scale = new Array<number>(row.length);
    let total = 0;
    row.forEach((w, i) => {
      scale[i] = 1 + (w.scale.x - 1) * fit;
      const extra = w.width * (scale[i] - 1);
      dx[i] = total + extra / 2; // grow from the centre, pushed right by everything before it
      total += extra;
    });

    // Pin the row to its edge, then keep it inside the visible area.
    let shift = align === 'right' ? -total : align === 'center' ? -total / 2 : 0;
    if (maxX > minX) {
      const overflowRight = naturalRight + total + shift - maxX;
      if (overflowRight > 0) shift -= overflowRight;
      const overflowLeft = minX - (naturalLeft + shift);
      if (overflowLeft > 0) shift += overflowLeft;
    }

    row.forEach((w, i) => write(w.el, scale[i], dx[i] + shift, w.lift.x, w.fade.x));
    rowStart = rowEnd + 1;
  }
}

function alignmentOf(line: HTMLElement): Align {
  const box = line.querySelector<HTMLElement>('.main-vocal-container') ?? line;
  const cs = getComputedStyle(box);
  const rtl = cs.direction === 'rtl';
  switch (cs.textAlign) {
    case 'center':
      return 'center';
    case 'right':
      return 'right';
    case 'left':
      return 'left';
    case 'end':
      return rtl ? 'left' : 'right';
    default: // start, justify, …
      return rtl ? 'right' : 'left';
  }
}

/**
 * The horizontal range a row may grow into, in the words' coordinate space: the line's text
 * box plus am-lyrics' side padding, up to the edges of the <am-lyrics> element (which clips).
 */
function visibleRange(line: HTMLElement, words: WordState[]): [number, number] {
  const box = words[0]?.el.offsetParent as HTMLElement | null;
  const host = (line.getRootNode() as ShadowRoot).host as HTMLElement | undefined;
  if (!box || !host) return [0, 0];
  const b = box.getBoundingClientRect();
  const h = host.getBoundingClientRect();
  const k = box.offsetWidth ? b.width / box.offsetWidth : 1; // undo the active line's scale
  const margin = 6;
  const minX = Math.min(0, (h.left - b.left) / k + margin);
  const maxX = Math.max(box.clientWidth, (h.right - b.left) / k - margin);
  return [minX, maxX];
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
      left: el.offsetLeft,
      width: el.offsetWidth,
      row: Math.round(el.offsetTop),
      scale: old?.scale ?? { x: 1, v: 0 },
      lift: old?.lift ?? { x: 0, v: 0 },
      fade: old?.fade ?? { x: 1, v: 0 },
    });
  }
  return words;
}

function write(el: HTMLElement, scale: number, dx: number, dy: number, opacity: number) {
  const st = el.style;
  if (Math.abs(scale - 1) < 0.002) st.removeProperty('scale');
  else st.scale = scale.toFixed(4);
  if (Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3) st.removeProperty('translate');
  else st.translate = `${dx.toFixed(2)}px ${dy.toFixed(2)}px`;
  if (opacity > 0.995) st.removeProperty('opacity');
  else st.opacity = opacity.toFixed(3);
}
