import { readLyricLines, type DmLine, type Status } from './dmView';
import { Particles } from './particles';

/**
 * Standby mode: a lock-screen clock, and the lyrics flying towards you one word at a time.
 *
 * The words wait in a line that runs back into the distance (towards the clock). The word at the
 * front is the one being sung. When the next word starts, the front word rushes past the viewer
 * (it grows, blurs and drops away) and every word behind it moves one step closer, while a new
 * word emerges from the distance. Real CSS 3D (perspective + translateZ) does the travelling.
 * Specks of light (src/particles.ts) fly through the same space and rush past with each word.
 *
 * Like DM mode, the timings come from the (hidden) <am-lyrics> element. Syllables are joined back
 * into whole words; lines with only line timing get their words spread across the line.
 */

interface Token {
  text: string;
  start: number;
  end: number;
}

/** 0: the word being sung; 1–3: upcoming words, further and further away. */
type Slot = 'spawn' | '0' | '1' | '2' | '3' | 'pass' | 'back';

const LEAD_MS = 60; // the front word changes a touch before it's sung, like the main view
const HOLD_MS = 1200; // keep the last word at the front this long into an instrumental gap
const APPROACH_MS = 2500; // after a gap, the next words appear in the distance this early
const QUEUE_SPAN_MS = 6000; // don't line up words that come after a long pause
const DEPTH = 3; // upcoming words in view
const LEAVE_MS = 1000; // removed after flying past / fading away

export class StandbyView {
  private dateEl: HTMLElement;
  private timeEl: HTMLElement;
  private space: HTMLElement;
  private notice: HTMLElement;
  private particles: Particles;
  private particleCanvas: HTMLCanvasElement;
  private camera = { perspective: 800, vx: 0, vy: 0 };
  private playing = false;

  private trackKey: string | null = null;
  private tokens: Token[] = [];
  private signature = '';
  private lastSync = 0;
  private lastClock = '';
  private timeSvg: SVGSVGElement;
  private timeTexts: SVGTextElement[];
  private key = '';
  private els = new Map<number, HTMLElement>();
  private dateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  private timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

  constructor(root: HTMLElement) {
    const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
    this.dateEl = q('.sb-date');
    this.timeEl = q('.sb-time');
    this.timeSvg = root.querySelector<SVGSVGElement>('.sb-time-svg')!;
    this.timeTexts = [...root.querySelectorAll<SVGTextElement>('.sb-time-face, .sb-time-shape, .sb-time-rim')];
    this.space = q('.sb-space');
    this.notice = q('.sb-notice');
    this.particleCanvas = q<HTMLCanvasElement>('.sb-particles');
    this.particles = new Particles(this.particleCanvas, () => this.camera);
    // Lyrics font / text size / window size changed: re-fit the words in view.
    new ResizeObserver(() => this.relayout()).observe(this.space);
    document.fonts?.addEventListener?.('loadingdone', () => this.relayout());
  }

  private relayout() {
    this.els.forEach((el, i) => this.place(el, i));
    this.readCamera();
    this.layoutClock();
  }

  /** Size the glass clock to its digits; the face and the frosted cut-out share one layout. */
  private layoutClock() {
    const face = this.timeTexts[0];
    if (!face.textContent || !this.timeEl.isConnected) return;
    for (const t of this.timeTexts) t.setAttribute('x', '0'), t.setAttribute('y', '0');
    let box: DOMRect;
    try {
      box = face.getBBox();
    } catch {
      return; // not rendered (Standby mode off): laid out again when it shows
    }
    if (!box.width) return;
    const pad = 4; // room for the rim
    for (const t of this.timeTexts) {
      t.setAttribute('x', String(pad - box.x));
      t.setAttribute('y', String(pad - box.y));
    }
    const w = Math.ceil(box.width + pad * 2);
    const h = Math.ceil(box.height + pad * 2);
    this.timeSvg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    this.timeEl.style.width = `${w}px`;
    this.timeEl.style.height = `${h}px`;
  }

  /** The words' camera, so the particles share their vanishing point. */
  private readCamera() {
    const cs = getComputedStyle(this.space);
    const [ox, oy] = cs.perspectiveOrigin.split(' ').map(parseFloat);
    const perspective = parseFloat(cs.perspective);
    if (!Number.isFinite(ox) || !Number.isFinite(oy)) return;
    // The particles cover the whole screen; the words' space starts below the clock.
    const a = this.space.getBoundingClientRect();
    const b = this.particleCanvas.getBoundingClientRect();
    this.camera = { perspective: perspective || 800, vx: ox + a.left - b.left, vy: oy + a.top - b.top };
  }

  /** Call on every now-playing update. */
  setTrack(np: { trackKey: string; isPlaying: boolean } | null) {
    this.playing = !!np?.isPlaying;
    if (!np || np.trackKey === this.trackKey) return;
    this.trackKey = np.trackKey;
    this.tokens = [];
    this.signature = '';
    this.clear();
  }

  /** Call every animation frame while Standby mode is on. */
  tick(host: HTMLElement | null, t: number) {
    const now = performance.now();
    if (now - this.lastSync > 350) {
      this.lastSync = now;
      this.sync(host);
      this.paintClock();
      this.readCamera(); // text size or lyrics font may have changed
    }
    this.render(t);
    if (!reducedMotion()) this.particles.frame(this.playing);
  }

  private paintClock() {
    const d = new Date();
    // Drop "AM"/"PM": the lock-screen look is just the digits.
    const time = this.timeFmt
      .formatToParts(d)
      .filter((p) => p.type !== 'dayPeriod')
      .map((p) => p.value)
      .join('')
      .trim();
    if (time === this.lastClock) return;
    this.lastClock = time;
    for (const t of this.timeTexts) t.textContent = time;
    this.timeEl.setAttribute('aria-label', time);
    this.layoutClock();
    this.dateEl.textContent = this.dateFmt.format(d);
  }

  private sync(host: HTMLElement | null) {
    const { status, lines } = readLyricLines(host);
    const sig = `${status}|${lines.length}|${lines[0]?.start}|${lines.at(-1)?.start}|${lines[0]?.text}`;
    if (sig === this.signature) return;
    this.signature = sig;
    this.tokens = status === 'ready' ? tokenize(lines) : [];
    this.notice.hidden = status !== 'none' && status !== 'unsynced';
    this.notice.textContent = status === 'unsynced' ? "This song's lyrics aren't timed." : 'No lyrics for this song.';
    this.clear();
  }

  private clear() {
    for (const el of this.els.values()) el.remove();
    this.els.clear();
    this.key = '';
  }

  /** Index of the last word starting by `t` (-1 if none). */
  private lastStarted(t: number): number {
    const tk = this.tokens;
    let lo = 0;
    let hi = tk.length - 1;
    let i = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (tk[mid].start <= t + LEAD_MS) {
        i = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return i;
  }

  private render(t: number) {
    const tk = this.tokens;
    if (!tk.length) return;

    // Which word is at the front (if any), and which words wait behind it.
    const i = this.lastStarted(t);
    const singing = i >= 0 && t <= tk[i].end + HOLD_MS;
    const front = singing ? i : -1;
    const next = i + 1;
    const want = new Map<number, Slot>();
    if (front >= 0) want.set(front, '0');
    if (next < tk.length && (singing || tk[next].start - t < APPROACH_MS)) {
      const from = tk[next].start;
      for (let k = 0; k < DEPTH && next + k < tk.length; k++) {
        // A long pause in the song: words after it aren't lined up yet.
        if (tk[next + k].start - from > QUEUE_SPAN_MS) break;
        want.set(next + k, String(k + 1) as Slot);
      }
    }

    const key = [...want].map(([k, s]) => `${k}:${s}`).join(',');
    if (key === this.key) return;
    this.key = key;

    // Words leaving the view: already sung ones fly past; others (after a seek back) recede.
    for (const [k, el] of this.els) {
      if (want.has(k)) continue;
      this.els.delete(k);
      const passing = k <= i && el.dataset.slot === '0';
      el.dataset.slot = k <= i ? 'pass' : 'back';
      if (passing) this.particles.kick();
      window.setTimeout(() => el.remove(), LEAVE_MS);
    }

    for (const [k, slot] of want) {
      let el = this.els.get(k);
      if (!el) {
        el = document.createElement('span');
        el.className = 'sb-word';
        el.textContent = tk[k].text;
        el.dataset.slot = 'spawn';
        // Behind the words already in view, so nearer words paint on top.
        this.space.prepend(el);
        this.place(el, k);
        void el.offsetWidth; // commit the start state so the transition runs
        this.els.set(k, el);
      }
      // At the front the word keeps drifting gently closer while it's sung (see standby.css).
      if (slot === '0' && el.dataset.slot !== '0') {
        const dur = Math.min(4000, Math.max(500, tk[k].end - tk[k].start + 400));
        el.style.setProperty('--dur', `${Math.round(dur)}ms`);
      }
      el.dataset.slot = slot;
    }
  }

  /** Size a word to fit the screen at the front, and give it its own sideways drift. */
  private place(el: HTMLElement, index: number) {
    const W = this.space.clientWidth;
    const w = el.offsetWidth; // layout width: transforms don't change it
    const fit = Math.min(1, (W * 0.9) / Math.max(1, w));
    // Words sit a little left or right of the centre line, so they spread apart as they come
    // closer, like stars. Never so far that the front word leaves the screen.
    const room = Math.max(0, W * 0.47 - (w * fit) / 2);
    const dx = jitter(index) * Math.min(room, W * 0.14);
    el.style.setProperty('--fit', fit.toFixed(3));
    el.style.setProperty('--dx', `${Math.round(dx)}px`);
  }
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A steady pseudo-random number in [-1, 1] for each word. */
function jitter(i: number): number {
  const x = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

/** Whole words with start and end times, across all lines. */
function tokenize(lines: DmLine[]): Token[] {
  const out: Token[] = [];
  for (const line of lines) {
    const words: { text: string; start: number }[] = [];
    if (line.words.length) {
      // am-lyrics splits words into syllables; a word ends where a piece ends in a space.
      let text = '';
      let start = 0;
      line.words.forEach((p, k) => {
        if (!text) start = p.start;
        text += p.text;
        if (/\s$/.test(p.text) || k === line.words.length - 1) {
          if (text.trim()) words.push({ text: text.trim(), start });
          text = '';
        }
      });
    } else {
      for (const w of line.text.split(/\s+/)) if (w) words.push({ text: w, start: line.start });
    }
    if (!words.length) continue;

    const lineEnd = line.end > line.start ? line.end : line.start + 600 * words.length;
    // Line timing only: spread the words over the line, by length.
    if (words.length > 1 && words.every((w) => w.start === words[0].start)) {
      const total = words.reduce((n, w) => n + w.text.length + 1, 0);
      let acc = 0;
      for (const w of words) {
        w.start = line.start + ((lineEnd - line.start) * acc) / total;
        acc += w.text.length + 1;
      }
    }
    words.forEach((w, k) => {
      const end = k + 1 < words.length ? words[k + 1].start : lineEnd;
      out.push({ text: w.text, start: w.start, end: Math.max(end, w.start + 150) });
    });
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}
