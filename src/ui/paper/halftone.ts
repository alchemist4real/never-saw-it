export type Picture = CanvasImageSource & { width: number; height: number };

export interface HalftoneOptions {
  /** Distance between dots in output pixels. */
  pitch?: number;
  /** Screen angle in degrees. Newspapers use 45 for black. */
  angle?: number;
  ink?: [number, number, number];
  paper?: [number, number, number];
  /** Where the interesting part is, 0..1. Left out, the crop finds the people by itself. */
  focusX?: number;
  focusY?: number;
}

/** Crop to fill, push the levels the way a process camera would, and screen it into dots. Returns a canvas of w x h. */
export function halftone(src: Picture, w: number, h: number, o: HalftoneOptions = {}): HTMLCanvasElement {
  const { pitch = 6, angle = 45, ink = [11, 11, 12], paper = [233, 230, 223], focusX, focusY } = o;
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  const k = Math.max(w / src.width, h / src.height), sw = w / k, sh = h / k;
  x.imageSmoothingQuality = 'high';
  const f = findPeople(src, sw, sh);
  x.drawImage(src, (src.width - sw) * (focusX ?? f[0]), (src.height - sh) * (focusY ?? f[1]), sw, sh, 0, 0, w, h);
  const im = x.getImageData(0, 0, w, h), d = im.data, n = w * h;

  const lum = new Float32Array(n), hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const v = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
    lum[i] = v; hist[v | 0]++;
  }
  const at = (q: number) => { let s = 0; for (let i = 0; i < 256; i++) { s += hist[i]; if (s >= n * q) return i; } return 255; };
  const lo = at(0.02), hi = Math.max(lo + 24, at(0.985)), mid = Math.min(0.9, Math.max(0.04, (at(0.6) - lo) / (hi - lo)));
  // Ringside pictures are mostly black. Lift the middle until bodies separate from the void, but keep the void.
  const gamma = Math.min(1, Math.max(0.55, Math.log(0.34) / Math.log(mid)));
  for (let i = 0; i < n; i++) lum[i] = Math.pow(Math.min(1, Math.max(0, (lum[i] - lo) / (hi - lo))), gamma);

  // Unsharp at the scale of a dot, otherwise the screen eats every edge.
  const r = Math.max(1, Math.round(pitch * 0.8)), soft = blur(lum, w, h, r);
  const a = (angle * Math.PI) / 180, ca = (Math.cos(a) * Math.PI * 2) / pitch, sa = (Math.sin(a) * Math.PI * 2) / pitch;
  const edge = Math.max(1.6, pitch * 0.42);
  for (let y = 0, i = 0; y < h; y++) for (let q = 0; q < w; q++, i++) {
    const v = Math.min(0.985, Math.max(0.035, lum[i] + (lum[i] - soft[i]) * 0.9));
    const s = (Math.cos(q * ca + y * sa) + Math.cos(q * sa - y * ca)) * 0.25 + 0.5;
    const t = Math.min(1, Math.max(0, (v - s) * edge + 0.5)), p = i * 4;
    d[p] = ink[0] + (paper[0] - ink[0]) * t; d[p + 1] = ink[1] + (paper[1] - ink[1]) * t; d[p + 2] = ink[2] + (paper[2] - ink[2]) * t; d[p + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  return c;
}

/** Bodies are lit and busy, the void is neither. Slide the crop to where most of the detail is. */
function findPeople(src: Picture, sw: number, sh: number): [number, number] {
  const m = 64 / Math.max(src.width, src.height), w = Math.max(2, Math.round(m * src.width)), h = Math.max(2, Math.round(m * src.height));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(src, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, L = (i: number, j: number) => d[(j * w + Math.min(w - 1, i)) * 4 + 1];
  const cols = new Float64Array(w), rows = new Float64Array(h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    // Sideways change only: ropes and the edge of the ring run level, people do not.
    const e = Math.abs(L(i + 1, j) - L(i, j));
    cols[i] += e; rows[j] += e;
  }
  const slide = (a: Float64Array, win: number) => {
    const free = a.length - win;
    if (free <= 0) return 0.5;
    let best = -1, from = 0, to = 0;
    for (let s = 0; s <= free; s++) {
      let v = 0;
      for (let i = 0; i < win; i++) v += a[s + i];
      if (v > best * 1.002) { best = v; from = to = s; } else if (v > best * 0.985) to = s;
    }
    return (from + to) / 2 / free;
  };
  const win = Math.round((h * sh) / src.height), free = h - win;
  // When the strip cannot hold a whole body it keeps the heads. A picture editor loses the feet.
  const all = rows.reduce((a, b) => a + b, 0);
  let head = 0;
  for (let s = 0; head < h && s + rows[head] < all * 0.03; head++) s += rows[head];
  const top = Math.min(slide(rows, win) * free, Math.max(0, head - win * 0.09));
  return [slide(cols, Math.round((w * sw) / src.width)), free > 0 ? Math.min(1, top / free) : 0.5];
}

/** Separable box blur with running sums. */
function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const a = new Float32Array(src.length), b = new Float32Array(src.length), m = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += src[y * w + Math.min(w - 1, Math.max(0, i))];
    for (let x = 0; x < w; x++) { a[y * w + x] = s * m; s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]; }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += a[Math.min(h - 1, Math.max(0, i)) * w + x];
    for (let y = 0; y < h; y++) { b[y * w + x] = s * m; s += a[Math.min(h - 1, y + r + 1) * w + x] - a[Math.max(0, y - r) * w + x]; }
  }
  return b;
}

/** What runs when there is no picture: the ring, empty, half a second too late. */
export function emptyRing(w = 900, h = 560): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d')!;
  x.fillStyle = '#050505'; x.fillRect(0, 0, w, h);
  // Pool of light on the canvas floor.
  const g = x.createRadialGradient(w * 0.5, h * 0.98, 10, w * 0.5, h * 0.98, w * 0.62);
  g.addColorStop(0, '#d8d8d8'); g.addColorStop(0.45, '#7a7a7a'); g.addColorStop(1, '#0a0a0a');
  x.fillStyle = g;
  x.beginPath(); x.moveTo(w * 0.12, h * 0.66); x.lineTo(w * 0.88, h * 0.66); x.lineTo(w * 1.2, h); x.lineTo(-w * 0.2, h); x.fill();
  // Two lamps, two cones.
  for (const u of [0.3, 0.7]) {
    const k = x.createLinearGradient(0, 0, 0, h * 0.7);
    k.addColorStop(0, 'rgba(255,255,255,.5)'); k.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = k;
    x.beginPath(); x.moveTo(w * u - 26, 0); x.lineTo(w * u + 26, 0); x.lineTo(w * u + w * 0.24, h * 0.7); x.lineTo(w * u - w * 0.24, h * 0.7); x.fill();
  }
  // Ropes and the far posts.
  x.lineCap = 'round';
  for (const [i, y] of [0.36, 0.46, 0.56].entries()) {
    x.strokeStyle = ['#f0f0f0', '#c9c9c9', '#a4a4a4'][i]; x.lineWidth = h * 0.012;
    x.beginPath(); x.moveTo(-10, h * (y - 0.13)); x.quadraticCurveTo(w * 0.08, h * y, w * 0.13, h * y);
    x.quadraticCurveTo(w * 0.5, h * (y + 0.02), w * 0.87, h * y); x.quadraticCurveTo(w * 0.92, h * y, w + 10, h * (y - 0.13)); x.stroke();
  }
  x.fillStyle = '#9b9b9b';
  for (const u of [0.13, 0.87]) x.fillRect(w * u - w * 0.011, h * 0.31, w * 0.022, h * 0.38);
  return c;
}

/** The photograph as something drawable. Null and undecodable blobs both end as the empty ring. */
export async function develop(photo: Blob | null): Promise<{ picture: Picture; missing: boolean }> {
  if (photo) { try { return { picture: await createImageBitmap(photo), missing: false }; } catch { /* fall through */ } }
  return { picture: emptyRing(), missing: true };
}
