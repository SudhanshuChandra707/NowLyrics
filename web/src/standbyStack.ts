import { jitter, lastStarted, type Token } from './standbyWords';

/**
 * Standby mode, Style 2: the lyrics on a drum that turns towards you.
 *
 *   previous word   small, tipped back over the top of the drum
 *   WORD BEING SUNG big and gold, facing you
 *   [next word]     small, tipped under, as a highlighted block
 *
 * When the next word starts, the drum turns one step: the block rolls forward into the big gold
 * word, the big word rolls up into the top spot and the old top word rolls over and out of sight.
 * The letters smear through horizontal slices as they move. When a new line takes over, the old
 * words flash orange and roll away, and the new line's first word rolls up from underneath; just
 * before a line starts, that word waits in the middle as a block. The 3D is CSS (see .sb2-word in
 * standby.css). Some words get a small icon (a heart for "love", and so on).
 */

type Slot = 'spawn' | 'cue' | 'next' | 'cur' | 'prev' | 'up' | 'out' | 'fade';

const CUE_MS = 700; // a line's first word shows as a block this long before it's sung
const MIN_CUE_GAP_MS = 250; // ...unless the line follows straight on from the last one
const HOLD_MS = 3000; // keep the last words on screen this long into an instrumental gap
const LEAVE_MS = 600; // removed after leaving

export class WordStack {
  private tokens: Token[] = [];
  private els = new Map<number, HTMLElement>();
  private key = '';

  constructor(private root: HTMLElement) {}

  setTokens(tokens: Token[]) {
    this.tokens = tokens;
    this.clear();
  }

  clear() {
    for (const el of this.els.values()) el.remove();
    this.els.clear();
    this.key = '';
  }

  /** Lyrics font / text size / window size changed: re-fit the words. */
  relayout() {
    this.els.forEach((el, i) => this.place(el, i));
  }

  render(t: number) {
    const tk = this.tokens;
    if (!tk.length) return;

    const i = lastStarted(tk, t);
    const want = new Map<number, Slot>();
    const n = i + 1;
    // The next line is about to start: show its first word as a block (unless lines run on).
    const gap = n < tk.length ? tk[n].start - (i >= 0 ? tk[i].end : -Infinity) : 0;
    const cueing =
      n < tk.length &&
      (i < 0 || tk[n].line !== tk[i].line) &&
      gap >= MIN_CUE_GAP_MS &&
      tk[n].start - t <= Math.min(CUE_MS, gap);

    if (cueing) {
      want.set(n, 'cue');
    } else if (i >= 0 && t <= tk[i].end + HOLD_MS) {
      want.set(i, 'cur');
      if (i > 0 && tk[i - 1].line === tk[i].line) want.set(i - 1, 'prev');
      if (n < tk.length && tk[n].line === tk[i].line) want.set(n, 'next');
    }

    const key = [...want].map(([k, s]) => `${k}:${s}`).join(',');
    if (key === this.key) return;
    this.key = key;

    // Leaving: the top word of the same line floats up; anything else (a new line, a seek, a long
    // gap) fades, with a flash when a new line takes over.
    const showing = want.size ? tk[want.keys().next().value!].line : -1;
    for (const [k, el] of this.els) {
      if (want.has(k)) continue;
      this.els.delete(k);
      if (el.dataset.slot === 'prev' && want.has(k + 1)) el.dataset.slot = 'up';
      else el.dataset.slot = showing >= 0 && tk[k].line !== showing ? 'out' : 'fade';
      this.move(el);
      window.setTimeout(() => el.remove(), LEAVE_MS);
    }

    for (const [k, slot] of want) {
      let el = this.els.get(k);
      if (!el) {
        el = this.create(tk[k].text);
        // Every new word rolls up into view from under the drum.
        el.dataset.slot = 'spawn';
        this.root.append(el);
        this.place(el, k);
        void el.offsetWidth; // commit the start state so the transition runs
        this.els.set(k, el);
      }
      if (el.dataset.slot !== slot) {
        el.dataset.slot = slot;
        this.move(el);
      }
    }
  }

  /** Restart the smear that plays while the drum turns (see .sb2-word.moving in standby.css). */
  private move(el: HTMLElement) {
    el.classList.remove('moving');
    void el.offsetWidth;
    el.classList.add('moving');
  }

  private create(text: string): HTMLElement {
    const el = document.createElement('span');
    el.className = 'sb2-word';
    const inner = document.createElement('span');
    inner.className = 'sb2-in';
    const word = document.createElement('span');
    word.className = 'sb2-text';
    word.textContent = text;
    const icon = iconFor(text);
    if (icon) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('class', 'sb2-icon');
      svg.innerHTML = icon;
      // Icons sit before or after the word, whichever side has more room.
      inner.append(...(text.length % 2 ? [svg, word] : [word, svg]));
    } else inner.append(word);
    el.append(inner);
    return el;
  }

  /** Fit long words to the screen, and nudge each word a little left or right of centre. */
  private place(el: HTMLElement, index: number) {
    const W = this.root.clientWidth;
    const w = el.offsetWidth; // layout width: transforms don't change it
    const fit = Math.min(1, (W * 0.86) / Math.max(1, w));
    const room = Math.max(0, W * 0.46 - (w * fit) / 2);
    const dx = jitter(index * 7 + 3) * Math.min(room, W * 0.07, 90);
    el.style.setProperty('--fit', fit.toFixed(3));
    el.style.setProperty('--dx', `${Math.round(dx)}px`);
  }
}

/* Small filled icons (24×24) for a few common words. */
const ICONS: [RegExp, string][] = [
  [
    /^(love|loved|loving|lover|heart|hearts|feel|feeling|feelings|kiss)$/,
    '<path d="M12 20.5s-7.8-4.7-9.3-9.6C1.6 7.3 3.9 4 7.3 4c2 0 3.6 1.1 4.7 2.8C13.1 5.1 14.7 4 16.7 4c3.4 0 5.7 3.3 4.6 6.9-1.5 4.9-9.3 9.6-9.3 9.6Z"/>',
  ],
  [/^(fire|burn|burning|flame|flames|hot|heat)$/, '<path d="M12.6 2.5c.6 3.4 4.9 5.6 4.9 10.6a5.5 5.5 0 0 1-11 0c0-2.4 1.1-4 2.4-5.2.1 1.7.9 2.9 2 3.4-.4-3.2.4-6.3 1.7-8.8Z"/>'],
  [/^(star|stars|shine|shining|sparkle)$/, '<path d="m12 2.8 2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.7l-5.6 3.1 1.3-6.2L3 9.3l6.3-.7Z"/>'],
  [/^(moon|night|tonight|midnight|dream|dreams|dreaming)$/, '<path d="M20.2 14.7A8.6 8.6 0 1 1 9.3 3.8a7 7 0 0 0 10.9 10.9Z"/>'],
  [
    /^(sun|sunshine|sunlight|light|bright|summer)$/,
    '<circle cx="12" cy="12" r="4.6"/><path d="M12 1.8v3.1M12 19.1v3.1M1.8 12h3.1M19.1 12h3.1M4.8 4.8l2.2 2.2M17 17l2.2 2.2M4.8 19.2 7 17M17 7l2.2-2.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  ],
  [/^(music|song|songs|sing|singing|dance|dancing|melody)$/, '<path d="M9 17.4V5.6l11-2.2v11.4a3 3 0 1 1-2-2.8V7.8l-7 1.4v8.4a3 3 0 1 1-2-0.2Z"/>'],
  [/^(you|your|you're|yours)$/, '<circle cx="12" cy="7.6" r="4.3"/><path d="M3.8 20.6c.8-4.3 4.1-6.8 8.2-6.8s7.4 2.5 8.2 6.8Z"/>'],
  [/^(give|gave|gift|giving)$/, '<path d="M3.5 8.5h17v4h-17ZM5 12.5h14V21H5Z"/><path d="M12 8.5V21M12 8.5C10.5 4.5 6.5 4.6 7.2 7c.4 1.3 2.6 1.5 4.8 1.5Zm0 0c1.5-4 5.5-3.9 4.8-1.5-.4 1.3-2.6 1.5-4.8 1.5Z" stroke="#1b1004" stroke-width="1.4" fill="none"/>'],
  [
    /^(lose|lost|losing|never|no|goodbye|bye)$/,
    '<circle cx="12" cy="12" r="9.5"/><path d="m8.4 8.4 7.2 7.2M15.6 8.4l-7.2 7.2" stroke="#1b1004" stroke-width="2.2" stroke-linecap="round"/>',
  ],
];

function iconFor(text: string): string | null {
  const w = text.toLowerCase().replace(/[^\p{L}']/gu, '');
  for (const [re, svg] of ICONS) if (re.test(w)) return svg;
  return null;
}
