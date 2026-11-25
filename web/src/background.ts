/**
 * Full-screen backdrop: two cross-fading, heavily blurred copies of the cover art,
 * plus Monochrome-style radial gradients tinted with an accent colour sampled from the art.
 */
export class Backdrop {
  private layers: HTMLDivElement[];
  private front = 0;
  private current: string | undefined;

  constructor(host: HTMLElement) {
    this.layers = [0, 1].map(() => {
      const d = document.createElement('div');
      d.className = 'backdrop-art';
      host.appendChild(d);
      return d;
    });
  }

  async setArtwork(url: string | undefined) {
    if (url === this.current) return;
    this.current = url;

    const next = this.layers[1 - this.front];
    const prev = this.layers[this.front];
    if (url) next.style.backgroundImage = `url("${url}")`;
    next.classList.toggle('visible', !!url);
    prev.classList.remove('visible');
    this.front = 1 - this.front;

    const accent = url ? await sampleAccent(url).catch(() => null) : null;
    if (url !== this.current) return;
    document.documentElement.style.setProperty('--fs-accent-rgb', accent ?? '120 130 160');
  }
}

/** Most vivid reasonably-bright colour in the image, as "r g b". */
async function sampleAccent(url: string): Promise<string> {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();

  const size = 24;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, size, size);
  const px = g.getImageData(0, 0, size, size).data;

  // Bucket colours coarsely, then score each bucket by saturation, brightness and frequency.
  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], gg = px[i + 1], b = px[i + 2];
    const key = ((r >> 5) << 6) | ((gg >> 5) << 3) | (b >> 5);
    const e = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
    e.r += r; e.g += gg; e.b += b; e.n++;
    buckets.set(key, e);
  }

  let best = { score: -1, rgb: '120 130 160' };
  for (const e of buckets.values()) {
    const r = e.r / e.n, gg = e.g / e.n, b = e.b / e.n;
    const max = Math.max(r, gg, b), min = Math.min(r, gg, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    const light = max / 255;
    if (light < 0.18) continue;
    const score = sat * 2 + Math.min(light, 0.85) + Math.log(e.n) * 0.25;
    if (score > best.score) best = { score, rgb: `${Math.round(r)} ${Math.round(gg)} ${Math.round(b)}` };
  }
  return best.rgb;
}
