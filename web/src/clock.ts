import type { NowPlaying } from './bridge/types';

const OFFSET_KEY = 'nowlyrics.offset.';

/**
 * Turns the sparse position reports from the OS ("at time T the song was at P")
 * into a smooth per-frame position, plus a per-player latency offset the user can tune.
 */
export class PlaybackClock {
  private np: NowPlaying | null = null;
  offsetMs = 0;

  update(np: NowPlaying | null) {
    const appChanged = np?.appName !== this.np?.appName;
    this.np = np;
    if (appChanged) this.offsetMs = np ? loadOffset(np.appName) : 0;
  }

  /** Current song position in ms, including the user offset. */
  now(): number {
    const np = this.np;
    if (!np) return 0;
    let pos = np.positionMs;
    if (np.isPlaying) pos += (Date.now() - np.positionAtEpochMs) * (np.rate || 1);
    pos += this.offsetMs;
    if (np.durationMs) pos = Math.min(pos, np.durationMs);
    return Math.max(0, pos);
  }

  /** Where the player itself is (no lyric offset), for the seek bar. */
  playerNow(): number {
    return this.toPlayerTime(this.now());
  }

  get durationMs(): number {
    return this.np?.durationMs ?? 0;
  }

  /** Song position without the offset, for converting a lyric timestamp back into a seek. */
  toPlayerTime(lyricMs: number) {
    return Math.max(0, lyricMs - this.offsetMs);
  }

  nudge(deltaMs: number) {
    this.offsetMs = Math.round((this.offsetMs + deltaMs) / 50) * 50;
    if (this.np) saveOffset(this.np.appName, this.offsetMs);
    return this.offsetMs;
  }
}

function loadOffset(app: string): number {
  try {
    return Number(localStorage.getItem(OFFSET_KEY + app)) || 0;
  } catch {
    return 0;
  }
}

function saveOffset(app: string, ms: number) {
  try {
    localStorage.setItem(OFFSET_KEY + app, String(ms));
  } catch {
    /* storage unavailable: offset just won't persist */
  }
}
