import type { NowPlaying } from './bridge/types';

/**
 * DM mode: lyrics arrive as Instagram-style direct messages.
 *
 * The lyric data comes from the (hidden) <am-lyrics> element, which still fetches, parses and
 * times everything; this view reads its lines and words from the shadow DOM.
 *
 * - The main singer's lines are *sent* messages (right, accent gradient); lines am-lyrics marks
 *   as the second singer (`singer-right`, the "opposite agent") arrive as *received* messages.
 * - A line pops into the chat when it starts; the bubble being sung lights up word by word.
 * - Before a sent line it is typed into the message field; before a received line the "…"
 *   typing bubble shows.
 * - Tapping a message seeks to it. The chat follows new messages while you're at the bottom.
 */

type Side = 'sent' | 'recv';

export interface DmWord {
  text: string;
  start: number;
}

export interface DmLine {
  start: number;
  end: number;
  side: Side;
  text: string;
  words: DmWord[];
}

export type Status = 'loading' | 'none' | 'ready' | 'unsynced';

const APPEAR_LEAD_MS = 40;
const ANIMATE_WITHIN_MS = 1500; // only pop messages that just arrived (not a burst after a seek)
const TYPING_MS = 1400; // how early the typing effects start
const RECV_TYPING_MS = 1500;

export class DmView {
  private chat: HTMLElement;
  private list: HTMLElement;
  private typingBubble: HTMLElement;
  private field: HTMLElement;
  private fieldText: HTMLElement;
  private bar: HTMLElement;
  private avatarEls: HTMLImageElement[];
  private titleEl: HTMLElement;
  private subEl: HTMLElement;
  private startTitle: HTMLElement;
  private startSub: HTMLElement;
  private notice: HTMLElement;

  private trackKey: string | null = null;
  private artwork = '';
  private lines: DmLine[] = [];
  private status: Status = 'loading';
  private signature = '';
  private lastSync = 0;
  private bubbles: HTMLElement[] = [];
  private stickToBottom = true;
  private programmaticScrollUntil = 0;
  private typed = '';

  constructor(
    root: HTMLElement,
    private onSeek: (lyricMs: number) => void,
  ) {
    const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
    this.chat = q('.dm-chat');
    this.list = q('.dm-list');
    this.typingBubble = q('.dm-typing');
    this.field = q('.dm-field');
    this.fieldText = q('.dm-field-text');
    this.bar = q('.dm-bar');
    this.avatarEls = [...root.querySelectorAll<HTMLImageElement>('.dm-avatar-img')];
    this.titleEl = q('.dm-title');
    this.subEl = q('.dm-sub');
    this.startTitle = q('.dm-start-title');
    this.startSub = q('.dm-start-sub');
    this.notice = q('.dm-notice');

    this.chat.addEventListener(
      'scroll',
      () => {
        if (performance.now() < this.programmaticScrollUntil) return;
        const fromBottom = this.chat.scrollHeight - this.chat.scrollTop - this.chat.clientHeight;
        this.stickToBottom = fromBottom < 80;
      },
      { passive: true },
    );

    this.list.addEventListener('click', (e) => {
      const msg = (e.target as Element).closest<HTMLElement>('.msg[data-start]');
      if (msg) this.onSeek(Number(msg.dataset.start));
    });
  }

  /** Call on every now-playing update. */
  setTrack(np: NowPlaying | null) {
    if (!np) return;
    if (np.trackKey !== this.trackKey) {
      this.trackKey = np.trackKey;
      this.reset();
    }
    this.titleEl.textContent = np.title;
    this.subEl.textContent = np.isPlaying ? `${np.artist} · playing` : np.artist;
    this.startTitle.textContent = np.title;
    this.startSub.textContent = [np.artist, np.album].filter(Boolean).join(' · ');
    this.bar.closest('.dm')?.classList.toggle('is-playing', np.isPlaying);
    const art = np.artwork ?? '';
    if (art !== this.artwork) {
      this.artwork = art;
      for (const img of this.avatarEls) {
        if (art) img.src = art;
        else img.removeAttribute('src');
      }
      for (const img of this.list.querySelectorAll<HTMLImageElement>('.msg-avatar')) {
        if (art) img.src = art;
      }
    }
  }

  /** Call every animation frame while DM mode is on. */
  tick(host: HTMLElement | null, t: number) {
    const now = performance.now();
    if (now - this.lastSync > 350) {
      this.lastSync = now;
      this.sync(host);
    }
    this.render(t);
  }

  private reset() {
    this.lines = [];
    this.signature = '';
    this.status = 'loading';
    for (const b of this.bubbles) b.remove();
    this.bubbles = [];
    this.stickToBottom = true;
    this.setTyped('');
  }

  /** Read lines from am-lyrics; rebuild the chat when they change (new song, source switch). */
  private sync(host: HTMLElement | null) {
    const { status, lines } = readLyricLines(host);
    const sig = `${status}|${lines.length}|${lines[0]?.start}|${lines.at(-1)?.start}|${lines[0]?.text}`;
    if (sig === this.signature) return;
    this.signature = sig;
    this.lines = lines;
    this.status = status;
    for (const b of this.bubbles) b.remove();
    this.bubbles = [];
    this.notice.hidden = status !== 'none';
  }

  private render(t: number) {
    const lines = this.lines;
    const ready = this.status === 'ready';

    // How many lines have been "sent" by now.
    let target = 0;
    if (this.status === 'unsynced') target = lines.length;
    else if (ready) while (target < lines.length && lines[target].start <= t + APPEAR_LEAD_MS) target++;

    let added = false;
    if (target < this.bubbles.length) {
      // Seeked backwards: take back the later messages.
      for (const b of this.bubbles.splice(target)) b.remove();
      this.regroupTail();
    }
    while (this.bubbles.length < target) {
      const i = this.bubbles.length;
      const animate = ready && t - lines[i].start < ANIMATE_WITHIN_MS;
      this.bubbles.push(this.appendBubble(lines[i], animate, ready ? t : Infinity));
      added = true;
    }

    // Light up the words of the message(s) being sung.
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const line = lines[i];
      if (ready && line.end < t - 400) break;
      const spans = this.bubbles[i].querySelectorAll<HTMLElement>('.w');
      spans.forEach((s, k) => s.classList.toggle('sung', !ready || line.words[k].start <= t));
    }

    // Typing effects for the next message.
    const next = ready ? lines[this.bubbles.length] : undefined;
    const prev = lines[this.bubbles.length - 1];
    let typed = '';
    let othersTyping = this.status === 'loading';
    if (next) {
      const untilNext = next.start - t;
      if (next.side === 'sent') {
        const window = Math.min(TYPING_MS, next.start - (prev?.start ?? next.start - TYPING_MS) - 150);
        if (window > 200 && untilNext <= window) {
          const progress = 1 - Math.max(0, untilNext) / window;
          typed = next.text.slice(0, Math.ceil(next.text.length * progress));
        }
      } else if (untilNext < RECV_TYPING_MS && (!prev || t > prev.end - 100)) {
        othersTyping = true;
      }
    }
    this.setTyped(typed);
    if (this.typingBubble.hidden === othersTyping) {
      this.typingBubble.hidden = !othersTyping;
      if (othersTyping) added = true;
    }

    if (added && this.stickToBottom) this.scrollToBottom();
  }

  /** `t`: words already sung by then start lit (messages added in a burst after a seek). */
  private appendBubble(line: DmLine, animate: boolean, t: number): HTMLElement {
    const msg = document.createElement('div');
    msg.className = `msg ${line.side}`;
    msg.dataset.start = String(line.start);
    if (animate) msg.classList.add('pop');

    if (line.side === 'recv') {
      const avatar = document.createElement('img');
      avatar.className = 'msg-avatar';
      avatar.alt = '';
      if (this.artwork) avatar.src = this.artwork;
      msg.appendChild(avatar);
    }
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    if (line.words.length) {
      for (const w of line.words) {
        const span = document.createElement('span');
        span.className = w.start <= t ? 'w sung' : 'w';
        span.textContent = w.text;
        bubble.appendChild(span);
      }
    } else {
      bubble.textContent = line.text;
    }
    msg.appendChild(bubble);
    this.list.insertBefore(msg, this.typingBubble);

    // Instagram groups consecutive messages from the same side.
    const prev = this.bubbles.at(-1);
    if (prev && prev.classList.contains(line.side)) {
      prev.classList.remove('group-end');
    } else {
      msg.classList.add('group-start');
    }
    msg.classList.add('group-end');
    return msg;
  }

  private regroupTail() {
    const last = this.bubbles.at(-1);
    last?.classList.add('group-end');
  }

  private setTyped(text: string) {
    if (text === this.typed) return;
    this.typed = text;
    this.fieldText.textContent = text;
    this.field.classList.toggle('has-text', !!text);
    this.bar.classList.toggle('composing', !!text);
  }

  private scrollToBottom() {
    this.programmaticScrollUntil = performance.now() + 700;
    this.chat.scrollTo({ top: this.chat.scrollHeight, behavior: 'smooth' });
  }
}

/** The lines and word timings am-lyrics has loaded (also used by Standby mode). */
export function readLyricLines(host: HTMLElement | null): { status: Status; lines: DmLine[] } {
  const root = host?.shadowRoot;
  let status: Status = 'loading';
  let lines: DmLine[] = [];
  if (root) {
    // Skip instrumental gaps and am-lyrics' credits footer (source, songwriters, version).
    const els = [...root.querySelectorAll<HTMLElement>('.lyrics-line:not(.lyrics-gap):not(.lyrics-footer)')];
    if (els.length) {
      lines = els.map(readLine).filter((l): l is DmLine => !!l && !!l.text);
      const synced = lines.some((l) => l.start > 0);
      status = synced ? 'ready' : 'unsynced';
      if (synced) lines.sort((a, b) => a.start - b.start);
    } else if (root.querySelector('.no-lyrics')) {
      status = 'none';
    }
  }
  return { status, lines };
}

function readLine(el: HTMLElement): DmLine | null {
  const start = Number(el.dataset.startTime);
  const end = Number(el.dataset.endTime);
  const main = el.querySelector<HTMLElement>('.main-vocal-container') ?? el;
  const words: DmWord[] = [];
  for (const w of main.querySelectorAll<HTMLElement>('.lyrics-word')) {
    const text = w.textContent ?? '';
    if (!text) continue;
    words.push({ text, start: Number(w.dataset.virtualWordStart) || start || 0 });
  }
  // Keep the spacing between words (am-lyrics puts it inside the syllables).
  const text = (words.length ? words.map((w) => w.text).join('') : (main.textContent ?? ''))
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  if (words.length) {
    words[words.length - 1].text = words[words.length - 1].text.replace(/\s+$/, '');
    for (const w of words) w.text = w.text.replace(/\s+/g, ' ');
  }
  return {
    start: Number.isFinite(start) ? start : 0,
    end: Number.isFinite(end) ? end : 0,
    side: el.classList.contains('singer-right') ? 'recv' : 'sent',
    text,
    words,
  };
}
