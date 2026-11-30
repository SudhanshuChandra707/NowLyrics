/**
 * Runs inside music sites, in the page's own JavaScript world (manifest "world": "MAIN"),
 * so it can see what the site publishes for the browser's media controls
 * (navigator.mediaSession.metadata) and the real <audio>/<video> element for the exact position.
 *
 * It reports to content.ts with window.postMessage and executes commands from it
 * (seek / play-pause / next / previous). It never reads anything else on the page.
 */
import type { NowPlaying } from '../../web/src/bridge/types';

const TAG = '__nowlyrics';

// Every media element that has played, including ones never attached to the DOM
// (some players use `new Audio()`).
const media = new Set<HTMLMediaElement>();
const origPlay = HTMLMediaElement.prototype.play;
HTMLMediaElement.prototype.play = function (this: HTMLMediaElement, ...args: []) {
  track(this);
  return origPlay.apply(this, args);
};

const EVENTS = ['play', 'pause', 'seeked', 'ratechange', 'durationchange', 'loadedmetadata', 'ended'];
function track(el: HTMLMediaElement) {
  if (media.has(el)) return;
  media.add(el);
  for (const ev of EVENTS) el.addEventListener(ev, () => report(true));
}

function scanDom() {
  document.querySelectorAll<HTMLMediaElement>('video, audio').forEach(track);
}

/** The element actually making sound: playing first, then the longest, most advanced one. */
function currentElement(): HTMLMediaElement | null {
  let best: HTMLMediaElement | null = null;
  let bestScore = -1;
  for (const el of media) {
    if (!el.isConnected && el.paused && !el.currentTime) continue;
    const duration = Number.isFinite(el.duration) ? el.duration : 0;
    const score = (el.paused ? 0 : 1e9) + (el.currentTime > 0 ? 1e6 : 0) + duration;
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

function bestArtwork(md: MediaMetadata): string | undefined {
  const art = [...(md.artwork ?? [])];
  if (!art.length) return undefined;
  const size = (a: MediaImage) => parseInt((a.sizes ?? '').split('x')[0], 10) || 0;
  art.sort((a, b) => size(b) - size(a));
  try {
    return new URL(art[0].src, location.href).href;
  } catch {
    return undefined;
  }
}

function snapshot(): NowPlaying | null {
  const md = navigator.mediaSession?.metadata;
  const el = currentElement();
  if (!md?.title || !el) return null;
  const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration * 1000 : undefined;
  return {
    trackKey: `${location.hostname}|${md.title}|${md.artist}`,
    appName: location.hostname.replace(/^www\./, ''),
    title: md.title,
    artist: md.artist || '',
    album: md.album || undefined,
    // Live streams report Infinity: treat as no duration.
    durationMs: duration && duration < 24 * 3600 * 1000 ? duration : undefined,
    positionMs: el.currentTime * 1000,
    positionAtEpochMs: Date.now(),
    rate: el.playbackRate || 1,
    isPlaying: !el.paused && !el.ended,
    artwork: bestArtwork(md),
  };
}

let lastSent = '';
let lastSentAt = 0;
/** Send when something changed, and re-anchor the position every 2 s while playing. */
function report(force = false) {
  const np = snapshot();
  const key = np ? `${np.trackKey}|${np.isPlaying}|${np.rate}|${np.durationMs}|${np.artwork}` : 'none';
  const now = Date.now();
  if (!force && key === lastSent && !(np?.isPlaying && now - lastSentAt > 2000)) return;
  lastSent = key;
  lastSentAt = now;
  window.postMessage({ [TAG]: 'np', np }, location.origin);
}

// Media Session metadata has no change event: poll it (cheap).
setInterval(() => {
  scanDom();
  report();
}, 1000);
document.addEventListener('DOMContentLoaded', scanDom);

// ---------- Commands from the extension ----------

/** Site buttons, so the site's own player state stays right (selectors as of late 2026). */
const SITE_BUTTONS: Record<string, { play?: string; next?: string; previous?: string }> = {
  'music.youtube.com': {
    play: '#play-pause-button',
    next: '.next-button',
    previous: '.previous-button',
  },
  'www.youtube.com': { play: '.ytp-play-button', next: '.ytp-next-button', previous: '.ytp-prev-button' },
  'open.spotify.com': {
    play: '[data-testid="control-button-playpause"]',
    next: '[data-testid="control-button-skip-forward"]',
    previous: '[data-testid="control-button-skip-back"]',
  },
  'soundcloud.com': {
    play: '.playControl',
    next: '.skipControl__next',
    previous: '.skipControl__previous',
  },
};

function clickSite(kind: 'play' | 'next' | 'previous'): boolean {
  const sel = SITE_BUTTONS[location.hostname]?.[kind];
  const btn = sel ? document.querySelector<HTMLElement>(sel) : null;
  if (!btn || (btn as HTMLButtonElement).disabled) return false;
  btn.click();
  return true;
}

window.addEventListener('message', (e) => {
  if (e.source !== window || e.data?.[TAG] !== 'cmd') return;
  const cmd = e.data.cmd as { type: string; ms?: number };
  const el = currentElement();
  switch (cmd.type) {
    case 'seek':
      if (el && typeof cmd.ms === 'number') el.currentTime = Math.max(0, cmd.ms / 1000);
      break;
    case 'togglePlay':
      if (!clickSite('play') && el) {
        if (el.paused) void el.play();
        else el.pause();
      }
      break;
    case 'next':
      clickSite('next');
      break;
    case 'previous':
      if (!clickSite('previous') && el) el.currentTime = 0;
      break;
    case 'refresh':
      report(true);
      return;
  }
  setTimeout(() => report(true), 250);
});
