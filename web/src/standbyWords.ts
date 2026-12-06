import type { DmLine } from './dmView';

/** Lyrics as whole words with timings, shared by both Standby styles. */

export interface Token {
  text: string;
  start: number;
  end: number;
  /** Which lyrics line the word belongs to. */
  line: number;
}

/** The word on show changes a touch before it's sung, like the main view. */
export const LEAD_MS = 60;

/** Index of the last word starting by `t` (-1 if none). */
export function lastStarted(tk: Token[], t: number): number {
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

/** A steady pseudo-random number in [-1, 1] for each word. */
export function jitter(i: number): number {
  const x = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

/** Whole words with start and end times, across all lines. */
export function tokenize(lines: DmLine[]): Token[] {
  const out: Token[] = [];
  lines.forEach((line, n) => {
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
    if (!words.length) return;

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
      out.push({ text: w.text, start: w.start, end: Math.max(end, w.start + 150), line: n });
    });
  });
  out.sort((a, b) => a.start - b.start);
  return out;
}
