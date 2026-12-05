/**
 * Standby mode's particle field: specks of light drifting towards the viewer, seen through the
 * same camera as the words (same perspective and vanishing point), so they come out of the same
 * distance and fly past together. Each time a word rushes past, the field speeds up for a moment.
 */

interface Particle {
  x: number; // sideways, relative to the vanishing point, in px at the front plane (z = 0)
  y: number;
  z: number; // depth: negative is further away
  size: number;
  bright: number;
}

const FAR_Z = -4200; // where particles are born
const BASE_SPEED = 240; // depth units per second while playing
const PAUSED_SPEED = 50;
const BURST_SPEED = 2600; // extra speed right after a word passes
const BURST_DECAY_S = 0.45; // how quickly the burst settles (time constant)
const SPEED_EASE_S = 0.6; // playing/paused speed changes glide over about this long

export class Particles {
  private ctx: CanvasRenderingContext2D;
  private list: Particle[] = [];
  private w = 0;
  private h = 0;
  private dpr = 1;
  private last = 0;
  private speed = 0;
  private burst = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    /** Camera depth (CSS `perspective`) and vanishing point (px within the canvas). */
    private camera: () => { perspective: number; vx: number; vy: number },
  ) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  /** A word just flew past: rush forward with it. */
  kick() {
    this.burst = BURST_SPEED;
  }

  /** Call every animation frame while Standby mode is on. */
  frame(playing: boolean) {
    const now = performance.now();
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    if (!this.w || !this.h) return;

    const target = playing ? BASE_SPEED : PAUSED_SPEED;
    this.speed += (target - this.speed) * Math.min(1, dt / SPEED_EASE_S);
    this.burst *= Math.exp(-dt / BURST_DECAY_S);
    const v = this.speed + this.burst;

    const { perspective: P, vx, vy } = this.camera();
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.lineCap = 'round';

    // Streak length follows speed, like motion blur: dots at rest, lines in a rush.
    const streak = Math.min(900, v * 0.09);
    for (const p of this.list) {
      p.z += v * dt;
      const s = P / (P - p.z);
      const x = vx + p.x * s;
      const y = vy + p.y * s;
      if (p.z > P * 0.8 || x < -60 || x > this.w + 60 || y < -60 || y > this.h + 60) {
        this.spawn(p, false);
        continue;
      }
      const s0 = P / (P - (p.z - streak));
      const x0 = vx + p.x * s0;
      const y0 = vy + p.y * s0;

      // Fade in out of the distance; brightest as they pass.
      const fadeIn = Math.min(1, (p.z - FAR_Z) / 500);
      const alpha = p.bright * fadeIn * Math.min(1, 0.5 + s * 0.6);
      if (alpha <= 0.01) continue;
      ctx.strokeStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(0.9, p.size * s);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x + 0.01, y);
      ctx.stroke();
    }
  }

  private resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
    // About 200 specks on a laptop screen; fewer on a phone.
    const count = Math.round(Math.max(70, Math.min(260, (r.width * r.height) / 5000)));
    while (this.list.length < count) {
      const p = {} as Particle;
      this.spawn(p, true);
      this.list.push(p);
    }
    this.list.length = count;
  }

  /** `scatter`: anywhere along the way (first fill), else far away. */
  private spawn(p: Particle, scatter: boolean) {
    // Spread around the line of travel, a bit wider than the screen, with a clear lane in the
    // middle so specks don't fly straight through the words.
    let x = 0;
    let y = 0;
    do {
      x = (Math.random() * 2 - 1) * this.w * 1.1;
      y = (Math.random() * 2 - 1) * this.h * 1.1;
    } while (Math.abs(x) < this.w * 0.08 && Math.abs(y) < this.h * 0.08);
    p.x = x;
    p.y = y;
    p.z = scatter ? FAR_Z + Math.random() * -FAR_Z : FAR_Z;
    p.size = 1.2 + Math.random() * 2;
    p.bright = 0.4 + Math.random() * 0.55;
  }
}
