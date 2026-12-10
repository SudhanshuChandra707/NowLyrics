import { jitter, lastStarted, type Token } from './standbyWords';
import './standbyPoster.css';

/**
 * Standby mode, Style 3: the lyrics as a gig poster that sets itself while the line is sung.
 *
 * Each lyric line (long lines are split in two or three) is one composition: a block of type that
 * fills the stage. Its words are laid out up front, so nothing shifts while the line plays, and
 * each word pops into its place as it's sung. The word being sung is full white and glowing; the
 * words sung before it stay in place, dimmed. When the next line starts the whole composition
 * leaves in its own way (lifts, drops back, is wiped off or scatters) and the next one builds.
 *
 * Every composition follows one of four templates:
 *
 *   stack     one word per row, each row sized to fill the width (short lines)
 *   flow      words grouped into rows by length, the longest word alone on its own row
 *   stagger   like flow but narrower rows, set alternately left and right (zig-zag)
 *   spine     the line's first word runs up the left edge (or its last word down the right edge),
 *             rotated 90 degrees, with the other words set beside it
 *
 * Every row is scaled to fill the block's width (justified), then the whole block is scaled down
 * if it's too tall, so nothing overflows whatever the stage size. Words are set in a few
 * treatments: plain white, accent colour, outline (filled in, karaoke-style, across the time it's
 * sung), on an accent block, knocked out of a white block (dark letters), and tiny letter-spaced
 * labels for small words like "the" that sit at the top-left of the next word. A block or knock-out word alone on its row
 * becomes a full-width band. They pop in different ways: scale with overshoot, slide, rise out of
 * a mask, wipe, flip, slam (with a little shake), letter by letter, glitch.
 *
 * The template, treatments, animations and exit are picked by a random generator seeded from the
 * line index, so a line looks the same every time it plays (or after a seek). Only the row
 * grouping depends on the stage's shape (fewer letters per row on a phone held upright).
 * The styling and animations are CSS (standbyPoster.css); this file decides and places.
 */

type Treatment = 'solid' | 'accent' | 'outline' | 'block' | 'knock' | 'label';
type Pop = 'pop' | 'slide' | 'rise' | 'wipe' | 'flip' | 'slam' | 'letters' | 'glitch' | 'fade';
type Template = 'stack' | 'flow' | 'stagger' | 'spine';
type Exit = 'lift' | 'drop' | 'wipe' | 'scatter';

interface WordPlan {
  text: string;
  tr: Treatment;
  pop: Pop;
  /** Slide / wipe direction: 1 from the left, -1 from the right. */
  dir: 1 | -1;
  hero: boolean;
}

interface Comp {
  /** Token indices: first and last word. */
  first: number;
  last: number;
  seed: number;
  template: Template;
  align: 'left' | 'center' | 'right' | 'stagger';
  exit: Exit;
  /** Index (within the composition) of the word set vertically, or -1. */
  vertical: number;
  side: 'left' | 'right';
  words: WordPlan[];
}

/** A composition on screen. */
interface View {
  index: number;
  el: HTMLElement;
  words: HTMLElement[];
  rule: HTMLElement;
  shown: number;
}

const HOLD_MS = 3000; // keep the last line up this long into an instrumental gap
const EXIT_MS = 900; // removed after leaving (longest exit animation, with stagger)
const MAX_WORDS = 6; // longer lines are split into two or more compositions
const REF = 100; // words are measured at this font size (px), then scaled
const LABEL_SCALE = 0.3; // a label word's size next to the word it sits on
const WORD_GAP_EM = 0.24; // between words in a row
const LABEL_GAP_EM = 0.1; // after a label
const ROW_GAP_EM = 0.06; // between rows: tight, like set type
const QUIET_JUMP = 3; // more words than this appearing at once (a seek): fade them in
const WAIT = '0.22s'; // a new composition's first pop waits this long for the old one to clear

/** Small words that become labels (English only; other languages just don't get labels). */
const LABEL_WORDS = new Set(
  'a an the of to in on at by for and or but so as is with from into than then if'.split(' '),
);

/** Latin script only for letter-by-letter: splitting other scripts breaks their joined forms. */
const LATIN = /^[\p{Script=Latin}\p{N}\p{P}\p{S}]+$/u;

export class PosterView {
  private tokens: Token[] = [];
  private comps: Comp[] = [];
  /** Token index → composition index. */
  private compOf: number[] = [];
  private view: View | null = null;
  private key = '';
  /** Laid out while hidden (zero size): lay out again once the stage has a size. */
  private dirty = false;
  /** Lyrics font and text size the composition was fitted for. */
  private look = '';

  constructor(private root: HTMLElement) {
    ensureOutlineFilters();
  }

  setTokens(tokens: Token[]) {
    this.tokens = tokens;
    this.comps = [];
    this.compOf = [];
    // Consecutive words of the same line make a line; long lines are split evenly.
    for (let a = 0; a < tokens.length; ) {
      let b = a;
      while (b + 1 < tokens.length && tokens[b + 1].line === tokens[a].line) b++;
      const n = b - a + 1;
      const parts = Math.ceil(n / MAX_WORDS);
      let from = a;
      for (let p = 0; p < parts; p++) {
        const size = Math.floor(n / parts) + (p < n % parts ? 1 : 0);
        const comp = plan(tokens, from, from + size - 1, tokens[a].line * 7919 + p * 131 + 17);
        for (let k = from; k < from + size; k++) this.compOf[k] = this.comps.length;
        this.comps.push(comp);
        from += size;
      }
      a = b + 1;
    }
    this.clear();
  }

  clear() {
    this.root.replaceChildren();
    this.view = null;
    this.key = '';
  }

  /** Lyrics font / text size / window size changed: re-fit the composition on show. */
  relayout() {
    if (this.view) this.layout(this.view);
  }

  render(t: number) {
    const tk = this.tokens;
    if (!tk.length) return;
    // A new lyrics font or text size doesn't resize the stage, so nothing calls relayout():
    // check for it here (two cheap reads a frame).
    const html = document.documentElement;
    const look = `${html.dataset.font}|${html.style.getPropertyValue('--text-scale')}`;
    if (look !== this.look) {
      this.look = look;
      this.dirty = true;
    }
    if (this.dirty && this.view && this.root.clientWidth) this.layout(this.view);

    const i = lastStarted(tk, t);
    let ci = -1;
    let count = 0;
    if (i >= 0 && t <= tk[i].end + HOLD_MS) {
      ci = this.compOf[i];
      count = i - this.comps[ci].first + 1;
    }
    const key = ci < 0 ? '' : `${ci}:${count}`;
    if (key === this.key) return;
    this.key = key;

    let v = this.view;
    if (v && (v.index !== ci || count < v.shown)) {
      if (v.index === ci) v.el.remove(); // seeked back within the line: rebuild it as it was
      else this.leave(v, ci < 0 ? 'fade' : this.comps[v.index].exit);
      v = this.view = null;
    }
    if (ci < 0) return;

    let fresh = false;
    let wait = false;
    if (!v) {
      // While the old composition is still leaving, the new one's first words wait a beat.
      wait = this.root.childElementCount > 0;
      v = this.view = this.build(ci);
      fresh = true;
    }
    this.show(v, count, fresh, wait);
  }

  /** Reveal words up to `count`: the newest pops in; a jump (a seek) fades the rest in. */
  private show(v: View, count: number, fresh: boolean, wait: boolean) {
    const comp = this.comps[v.index];
    const quietUpTo = fresh || count - v.shown > QUIET_JUMP ? count - 1 : v.shown;
    if (wait) v.rule.style.setProperty('--pd', WAIT);
    for (let k = v.shown; k < count; k++) {
      const el = v.words[k];
      if (k < quietUpTo) el.classList.add('quiet');
      if (wait) el.style.setProperty('--pd', WAIT);
      el.classList.add('on');
      if (k >= quietUpTo && comp.words[k].pop === 'slam') this.shake(v.el);
    }
    for (let k = 0; k < count; k++) {
      v.words[k].classList.toggle('cur', k === count - 1);
      v.words[k].classList.toggle('past', k < count - 1);
    }
    if (count > 0) v.rule.classList.add('on');
    v.shown = count;
  }

  /** A slammed word shakes the whole composition a little as it lands. */
  private shake(el: HTMLElement) {
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }

  private leave(v: View, exit: Exit | 'fade') {
    v.el.dataset.exit = exit;
    v.el.classList.add('out');
    window.setTimeout(() => v.el.remove(), EXIT_MS);
  }

  private build(index: number): View {
    const comp = this.comps[index];
    const el = document.createElement('div');
    el.className = 'sp-comp';
    const rule = document.createElement('span');
    rule.className = 'sp-rule';
    el.append(rule);
    const words = comp.words.map((w, k) => {
      const word = document.createElement('span');
      word.className = 'sp-w';
      word.dataset.tr = w.tr;
      word.dataset.pop = w.pop;
      word.style.setProperty('--dir', String(w.dir));
      word.style.setProperty('--k', String(k));
      if (k === comp.vertical) word.classList.add('vert');
      const inner = document.createElement('span');
      inner.className = 'sp-in';
      if (w.pop === 'letters') {
        const letters = Array.from(w.text);
        // The whole word lands within half a second, however long it is.
        const step = Math.min(45, 420 / Math.max(1, letters.length));
        letters.forEach((ch, j) => {
          const l = document.createElement('span');
          l.className = 'sp-l';
          l.textContent = ch;
          l.style.setProperty('--d', `${Math.round(j * step)}ms`);
          inner.append(l);
        });
      } else if (w.tr === 'outline') {
        // The outline is drawn from the letters' silhouette (see ensureOutlineFilters); a solid
        // copy on top is wiped in across the time the word is sung, like a karaoke fill.
        const line = document.createElement('span');
        line.className = 'sp-t';
        line.textContent = w.text;
        const fill = document.createElement('span');
        fill.className = 'sp-fill';
        fill.textContent = w.text;
        const tok = this.tokens[comp.first + k];
        word.style.setProperty('--wd', `${Math.round(clamp(tok.end - tok.start, 300, 2000))}ms`);
        inner.append(line, fill);
      } else inner.textContent = w.text;
      word.append(inner);
      el.append(word);
      return word;
    });
    this.root.append(el);
    const v: View = { index, el, words, rule, shown: 0 };
    this.layout(v);
    return v;
  }

  /** Measure the words, group them into rows, fit the rows to the stage and place everything. */
  private layout(v: View) {
    const W = this.root.clientWidth;
    const H = this.root.clientHeight;
    if (!W || !H) {
      this.dirty = true;
      return;
    }
    this.dirty = false;
    const comp = this.comps[v.index];
    const plans = comp.words;
    const ts = parseFloat(getComputedStyle(this.root).getPropertyValue('--text-scale')) || 1;
    const padX = clamp(W * 0.06, 14, 80);
    // A little more room at the bottom, where the player controls appear.
    const padY = clamp(H * 0.04, 10, 40);
    const padBottom = clamp(H * 0.12, 14, 110);
    const bw = W - padX * 2;
    const bh = H - padY - padBottom;

    // Measure at REF px (layout sizes: the pop transforms don't change them). Write all, then read.
    for (const el of v.words) {
      el.style.fontSize = `${REF}px`;
      el.style.width = '';
      el.classList.remove('band');
    }
    const nat = v.words.map((el) => ({ w: el.offsetWidth, h: el.offsetHeight }));
    const scaleOf = (k: number) => (plans[k].tr === 'label' ? LABEL_SCALE : 1);

    // Fewer letters per row on a tall, narrow stage.
    const budget = clamp(Math.round(5 + (bw / bh) * 5), 8, 18);
    const rows = groupRows(comp, budget);
    const rowNat = rows.map((r) => {
      let w = 0;
      let h = 0;
      const letters = r.reduce((n, k) => n + Array.from(plans[k].text).length, 0);
      r.forEach((k, j) => {
        if (j) w += (plans[r[j - 1]].tr === 'label' ? LABEL_GAP_EM : WORD_GAP_EM) * REF;
        w += nat[k].w * scaleOf(k);
        h = Math.max(h, nat[k].h * scaleOf(k));
      });
      // A row of only a letter or two (a one-letter line) is capped lower.
      return { w: Math.max(1, w), h: Math.max(1, h), cap: letters <= 2 ? 0.6 : 1 };
    });

    // Each row fills the width (a single short word is capped by height instead), then the whole
    // block shrinks to fit the height. Bigger text sizes allow bigger words; smaller ones also
    // narrow the block.
    const capFrac = (rows.length <= 1 ? 0.5 : 0.34) * ts;
    const widthFrac = (comp.template === 'stagger' ? 0.8 : 1) * Math.min(1, ts);
    const fit = (availW: number) => {
      const fs = rowNat.map((r) => Math.min((availW * widthFrac * REF) / r.w, (bh * capFrac * r.cap * REF) / r.h));
      let T = 0;
      fs.forEach((f, j) => (T += (rowNat[j].h * f) / REF + (j ? f * ROW_GAP_EM : 0)));
      const k = Math.min(1, bh / Math.max(1, T));
      return { fs: fs.map((f) => f * k), T: T * k };
    };

    let res = fit(bw);
    let spine = { f: 0, len: 0, thick: 0, gap: 0 };
    if (comp.vertical >= 0) {
      // The spine runs the height of the rows beside it; that height depends on how much width
      // the spine leaves them, so settle it in two passes.
      const n = nat[comp.vertical];
      for (let pass = 0; pass < 2; pass++) {
        const minRow = Math.min(...res.fs);
        // Ideally as long as the rows are tall; a long word may run longer rather than shrink
        // below about half the rows' size.
        const len = Math.min(bh, Math.max(res.T, (n.w * minRow * 0.55) / REF));
        const f = Math.min((len * REF) / n.w, (bw * 0.26 * REF) / n.h, (bh * 0.34 * ts * REF) / n.h);
        const thick = (n.h * f) / REF;
        spine = { f, len: (n.w * f) / REF, thick, gap: thick * 0.14 };
        res = fit(bw - thick - spine.gap);
      }
    }

    const rowW = rows.map((_, j) => (rowNat[j].w * res.fs[j]) / REF);
    const rowsW = Math.max(...rowW);
    const blockW = rowsW + (spine.f ? spine.thick + spine.gap : 0);
    const blockH = Math.max(res.T, spine.len);
    // Centred, sitting a touch above the middle (optical centre).
    const x0 = padX + (bw - blockW) / 2;
    const y0 = padY + (bh - blockH) * 0.46;
    const rx = spine.f && comp.side === 'left' ? x0 + spine.thick + spine.gap : x0;
    const ry = y0 + (blockH - res.T) / 2;
    let y = ry;

    rows.forEach((r, j) => {
      const f = res.fs[j];
      const align = comp.align === 'stagger' ? (j % 2 ? 'right' : 'left') : comp.align;
      let x = align === 'left' ? rx : align === 'right' ? rx + rowsW - rowW[j] : rx + (rowsW - rowW[j]) / 2;
      // A block or knock-out word alone on its row stretches into a full-width band.
      const band = r.length === 1 && (plans[r[0]].tr === 'block' || plans[r[0]].tr === 'knock');
      if (band) x = rx;
      r.forEach((k, i) => {
        if (i) x += (plans[r[i - 1]].tr === 'label' ? LABEL_GAP_EM : WORD_GAP_EM) * f;
        const fk = f * scaleOf(k);
        const el = v.words[k];
        el.style.fontSize = `${fk.toFixed(2)}px`;
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        outlineFor(el, fk);
        if (band) {
          el.classList.add('band');
          el.style.width = `${rowsW.toFixed(1)}px`;
        }
        x += (nat[k].w * fk) / REF;
      });
      y += (rowNat[j].h * f) / REF + f * ROW_GAP_EM;
    });

    if (spine.f) {
      const el = v.words[comp.vertical];
      el.style.fontSize = `${spine.f.toFixed(2)}px`;
      outlineFor(el, spine.f);
      // Rotated about its top-left corner: -90deg reads upwards (left edge), 90deg downwards.
      const mid = y0 + blockH / 2;
      el.style.transform =
        comp.side === 'left'
          ? `translate(${x0.toFixed(1)}px, ${(mid + spine.len / 2).toFixed(1)}px) rotate(-90deg)`
          : `translate(${(x0 + blockW).toFixed(1)}px, ${(mid - spine.len / 2).toFixed(1)}px) rotate(90deg)`;
    }

    // A short accent rule over the rows, on the side the type lines up with.
    const ruleW = Math.max(24, rowsW * 0.16);
    const ruleH = clamp(Math.min(...res.fs) * 0.06, 3, 8);
    const ruleX =
      comp.align === 'right' ? rx + rowsW - ruleW : comp.align === 'center' ? rx + (rowsW - ruleW) / 2 : rx;
    const ruleY = Math.max(2, ry - ruleH - clamp(H * 0.025, 6, 22));
    v.rule.style.width = `${ruleW.toFixed(1)}px`;
    v.rule.style.height = `${ruleH.toFixed(1)}px`;
    // Placed with left/top: its transform is free for the draw-in (scaleX).
    v.rule.style.left = `${ruleX.toFixed(1)}px`;
    v.rule.style.top = `${ruleY.toFixed(1)}px`;
    // Drawn in from the side the type lines up with.
    v.rule.style.transformOrigin = comp.align === 'right' ? '100% 50%' : comp.align === 'center' ? '50% 50%' : '0 50%';

    // Where each word flies to if the composition scatters on its way out.
    v.words.forEach((el, k) => {
      el.style.setProperty('--ex', `${Math.round(jitter(comp.seed + k * 3) * W * 0.22)}px`);
      el.style.setProperty('--ey', `${Math.round(jitter(comp.seed + k * 5 + 1) * H * 0.18)}px`);
    });
  }
}

/** Pick a composition's template, treatments and animations, seeded from its line. */
function plan(tk: Token[], first: number, last: number, seed: number): Comp {
  const rnd = random(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
  const texts = tk.slice(first, last + 1).map((w) => w.text);
  const n = texts.length;
  const bare = texts.map((s) => s.toLowerCase().replace(/[^\p{L}\p{N}']/gu, ''));
  const len = texts.map((s) => Array.from(s).length);

  // A side word: the first word up the left edge, or the last word down the right edge.
  const spineOk = (k: number) => len[k] >= 3 && len[k] <= 14 && !LABEL_WORDS.has(bare[k]);
  const sides = [spineOk(0) && 'left', spineOk(n - 1) && 'right'].filter(Boolean) as ('left' | 'right')[];
  let template: Template;
  if (n <= 2) template = 'stack';
  else if (n <= 4) template = pick(sides.length ? (['stack', 'flow', 'spine'] as const) : (['stack', 'flow'] as const));
  else template = pick(sides.length ? (['flow', 'stagger', 'spine'] as const) : (['flow', 'stagger'] as const));
  const side = template === 'spine' ? pick(sides) : 'left';
  const vertical = template === 'spine' ? (side === 'left' ? 0 : n - 1) : -1;
  const align =
    template === 'stagger'
      ? 'stagger'
      : template === 'spine'
        ? side
        : pick(template === 'stack' ? (['left', 'center'] as const) : (['center', 'left'] as const));

  // Labels: small words that sit on the next word. Never the last word, at most two in a row.
  const tr: Treatment[] = texts.map(() => 'solid');
  if (n >= 3 && rnd() < 0.75) {
    let run = 0;
    for (let k = 0; k < n - 1; k++) {
      const ok = LABEL_WORDS.has(bare[k]) && k !== vertical && k + 1 !== vertical && run < 2;
      if (ok) tr[k] = 'label';
      run = ok ? run + 1 : 0;
    }
    // Leave at least two words full size.
    if (tr.filter((x) => x !== 'label').length < 2) tr.fill('solid');
  }

  // The hero: the longest full-size word (later wins a tie), set in a strong treatment.
  let hero = -1;
  for (let k = 0; k < n; k++) if (tr[k] !== 'label' && k !== vertical && (hero < 0 || len[k] >= len[hero])) hero = k;
  if (hero < 0) hero = 0;
  tr[hero] = pick(['block', 'outline', 'knock', 'accent', 'block', 'solid'] as const);
  // At most one more special treatment, never the hero's, never next to a block.
  const extras = (['accent', 'outline', 'knock', 'block'] as const).filter((x) => x !== tr[hero]);
  let extra = n >= 3 ? 1 : 0;
  for (let k = 0; k < n; k++) {
    if (k === hero || tr[k] === 'label') continue;
    // A one-letter word is lost in a block or outline: it stays plain.
    if (len[k] < 2 && k !== vertical) continue;
    if (k === vertical) tr[k] = pick(['solid', 'outline', 'accent'] as const);
    else if (extra && rnd() < 0.3) {
      const near = [tr[k - 1], tr[k + 1]];
      const x = pick(extras);
      if (!((x === 'block' || x === 'knock') && (near.includes('block') || near.includes('knock')))) {
        tr[k] = x;
        extra--;
      }
    }
  }

  // How each word pops in; never the same way twice running.
  let prev: Pop | '' = '';
  const words = texts.map((text, k): WordPlan => {
    let pops: Pop[];
    if (tr[k] === 'label') pops = ['fade'];
    else if (k === vertical) pops = ['wipe', 'rise'];
    else if (tr[k] === 'block' || tr[k] === 'knock') pops = ['wipe', 'slam', 'pop'];
    else if (k === hero) pops = ['slam', 'pop', 'letters', 'glitch'];
    else pops = ['pop', 'slide', 'rise', 'flip', 'letters', 'pop', 'slide', 'glitch'];
    const lettersOk = LATIN.test(text) && len[k] >= 3 && len[k] <= 12 && tr[k] !== 'outline';
    pops = pops.filter((p) => (p !== 'letters' || lettersOk) && (p !== prev || pops.length === 1));
    const pop = pops.length ? pick(pops) : 'pop';
    prev = pop;
    return { text, tr: tr[k], pop, dir: rnd() < 0.5 ? 1 : -1, hero: k === hero };
  });

  const exit = pick(['lift', 'drop', 'wipe', 'scatter'] as const);
  return { first, last, seed, template, align, exit, vertical, side, words };
}

/** Group the composition's horizontal words into rows. Labels ride on the word after them. */
function groupRows(comp: Comp, budget: number): number[][] {
  const rows: number[][] = [];
  let row: number[] = [];
  let chars = 0;
  let labels: number[] = [];
  const size = (k: number) => Array.from(comp.words[k].text).length;
  comp.words.forEach((w, k) => {
    if (k === comp.vertical) return;
    if (w.tr === 'label') {
      labels.push(k);
      return;
    }
    const prevHero = row.length > 0 && comp.words[row[row.length - 1]].hero;
    const full = chars + size(k) > budget;
    // A word of one or two letters never stands alone (it would be set enormous): it joins the
    // next word's row.
    const short = !prevHero && chars <= 3; // chars counts a space after each word
    if (row.length && (full || (!short && (comp.template === 'stack' || w.hero || prevHero)))) {
      rows.push(row);
      row = [];
      chars = 0;
    }
    row.push(...labels, k);
    chars += size(k) + labels.reduce((s, j) => s + size(j) * LABEL_SCALE, 0) + 1;
    labels = [];
  });
  row.push(...labels);
  if (row.length) rows.push(row);
  return rows;
}

/** Outline strokes for small, medium and large words (px around the letters). */
const OUTLINE_RADII = [1.5, 2.5, 3.5];

/**
 * SVG filters that turn a word into its outline: the letters' silhouette grown by a few pixels,
 * minus the silhouette. -webkit-text-stroke can't be used: variable fonts (Inter) draw each glyph
 * from overlapping parts, and a stroke traces every part, so lines show inside the letters.
 */
function ensureOutlineFilters() {
  if (document.getElementById('sp-outline-0')) return;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.position = 'absolute';
  svg.innerHTML = OUTLINE_RADII.map(
    (r, i) =>
      `<filter id="sp-outline-${i}" x="-10%" y="-20%" width="120%" height="140%" color-interpolation-filters="sRGB">` +
      `<feMorphology in="SourceAlpha" operator="dilate" radius="${r}" result="fat"/>` +
      `<feComposite in="fat" in2="SourceAlpha" operator="out" result="ring"/>` +
      `<feFlood flood-color="#fff"/><feComposite in2="ring" operator="in"/></filter>`,
  ).join('');
  document.body.append(svg);
}

/** Pick the outline weight for a word's size (the filter works in pixels, not em). */
function outlineFor(el: HTMLElement, fontSize: number) {
  if (el.dataset.tr !== 'outline') return;
  const i = fontSize < 90 ? 0 : fontSize < 200 ? 1 : 2;
  el.style.setProperty('--sp-outline', `url(#sp-outline-${i})`);
}

/** A small seeded random generator (mulberry32): the same line always gets the same look. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}
