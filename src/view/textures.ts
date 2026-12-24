/** Everything the stage is made of is painted here at load time. No image files. */
import { STUDIO } from '../app/brand';
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, SRGBColorSpace, UnsignedByteType } from 'three';

/** Small seeded generator: the same ring every night. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ctx2d(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c.getContext('2d')!;
}
const g = (l: number, a = 1) => { const v = Math.round(l * 255); return `rgba(${v},${v},${v},${a})`; };

/** R,G: white noise. B: tileable cloud. A: tileable cloud, other seed and finer. */
export function noiseTexture(size = 256): DataTexture {
  const r = rng(77), data = new Uint8Array(size * size * 4);
  const cloud = (seed: number, base: number, oct: number) => {
    const out = new Float32Array(size * size);
    let amp = 1, tot = 0;
    for (let o = 0; o < oct; o++) {
      const n = base << o, q = rng(seed + o), lat = new Float32Array(n * n);
      for (let i = 0; i < lat.length; i++) lat[i] = q();
      for (let y = 0; y < size; y++) {
        const fy = (y / size) * n, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty), y1 = (y0 + 1) % n;
        for (let x = 0; x < size; x++) {
          const fx = (x / size) * n, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % n;
          const a = lat[y0 * n + x0] + (lat[y0 * n + x1] - lat[y0 * n + x0]) * sx;
          const b = lat[y1 * n + x0] + (lat[y1 * n + x1] - lat[y1 * n + x0]) * sx;
          out[y * size + x] += (a + (b - a) * sy) * amp;
        }
      }
      tot += amp; amp *= 0.55;
    }
    for (let i = 0; i < out.length; i++) out[i] /= tot;
    return out;
  };
  const b = cloud(11, 4, 5), a = cloud(311, 8, 5);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = r() * 255; data[i * 4 + 1] = r() * 255;
    data[i * 4 + 2] = b[i] * 255; data[i * 4 + 3] = a[i] * 255;
  }
  const t = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearFilter; t.needsUpdate = true;
  return t;
}

/** The canvas: ten years of rosin, water, blood and shoe leather. */
export function canvasTexture(size: number): CanvasTexture {
  const c = ctx2d(size, size), r = rng(1949), S = size;
  c.fillStyle = g(0.66); c.fillRect(0, 0, S, S);
  // Uneven bleaching.
  for (let i = 0; i < 90; i++) {
    const x = r() * S, y = r() * S, rad = S * (0.05 + r() * 0.2);
    const gr = c.createRadialGradient(x, y, 0, x, y, rad), l = r() < 0.55 ? 0.42 : 0.86;
    gr.addColorStop(0, g(l, 0.13)); gr.addColorStop(1, g(l, 0));
    c.fillStyle = gr; c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // The middle is where the work is done.
  const wear = c.createRadialGradient(S / 2, S / 2, S * 0.05, S / 2, S / 2, S * 0.46);
  wear.addColorStop(0, g(0.3, 0.34)); wear.addColorStop(0.6, g(0.35, 0.16)); wear.addColorStop(1, g(0.4, 0));
  c.fillStyle = wear; c.fillRect(0, 0, S, S);
  // Stains: soft body, dark tide line.
  const blob = (x: number, y: number, rad: number, l: number, a: number, ring: number) => {
    const n = 14, pts: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2, q = rad * (0.7 + r() * 0.55);
      pts.push([x + Math.cos(th) * q, y + Math.sin(th) * q]);
    }
    c.beginPath();
    for (let i = 0; i <= n; i++) {
      const p = pts[i % n], q = pts[(i + 1) % n], mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
      if (i === 0) c.moveTo(mx, my); else c.quadraticCurveTo(p[0], p[1], mx, my);
    }
    c.fillStyle = g(l, a); c.fill();
    if (ring) { c.strokeStyle = g(l * 0.7, ring); c.lineWidth = Math.max(0.7, S / 900); c.stroke(); }
  };
  for (let i = 0; i < 26; i++) blob(r() * S, r() * S, S * (0.012 + r() * 0.05), 0.34, 0.1 + r() * 0.1, 0.16);
  for (let i = 0; i < 70; i++) {
    // Old blood photographs black on this film stock.
    const x = S * (0.2 + r() * 0.6), y = S * (0.2 + r() * 0.6), n = 2 + ((r() * 7) | 0), th = r() * 6.28;
    for (let k = 0; k < n; k++) blob(x + Math.cos(th) * k * S * 0.007 * (1 + r()), y + Math.sin(th) * k * S * 0.007 * (1 + r()), S * (0.0012 + r() * 0.0042), 0.12, 0.55, 0);
  }
  // Scuffs: arcs from pivoting boots.
  c.lineCap = 'round';
  for (let i = 0; i < 900; i++) {
    const q = Math.sqrt(r()) * 0.46, th = r() * 6.283, x = S * (0.5 + Math.cos(th) * q), y = S * (0.5 + Math.sin(th) * q);
    const a0 = r() * 6.28, rad = S * (0.006 + r() * 0.035);
    c.strokeStyle = g(r() < 0.72 ? 0.14 : 0.95, 0.05 + r() * 0.16); c.lineWidth = S * (0.0006 + r() * 0.003);
    c.beginPath(); c.arc(x, y, rad, a0, a0 + 0.25 + r() * 1.2); c.stroke();
  }
  // Seams: widths of duck, double stitched.
  for (const u of [0.265, 0.5, 0.742]) {
    const x = S * u, gr = c.createLinearGradient(x - S * 0.012, 0, x + S * 0.012, 0);
    gr.addColorStop(0, g(0.2, 0)); gr.addColorStop(0.42, g(0.15, 0.42)); gr.addColorStop(0.5, g(0.1, 0.6)); gr.addColorStop(0.56, g(0.95, 0.4)); gr.addColorStop(1, g(0.9, 0));
    c.fillStyle = gr; c.fillRect(x - S * 0.012, 0, S * 0.024, S);
    c.setLineDash([S * 0.005, S * 0.004]); c.lineWidth = Math.max(1, S * 0.0011); c.strokeStyle = g(0.1, 0.55);
    for (const o of [-0.006, 0.0065]) { c.beginPath(); c.moveTo(x + o * S, 0); c.lineTo(x + o * S, S); c.stroke(); }
    c.setLineDash([]);
  }
  // Long tension creases running to the corners.
  for (let i = 0; i < 46; i++) {
    const cx = r() < 0.5 ? 0 : S, cy = r() < 0.5 ? 0 : S, th = Math.atan2(S / 2 - cy, S / 2 - cx) + (r() - 0.5) * 1.3, l = S * (0.1 + r() * 0.34);
    const x0 = cx + Math.cos(th) * S * 0.03, y0 = cy + Math.sin(th) * S * 0.03, x1 = x0 + Math.cos(th) * l, y1 = y0 + Math.sin(th) * l;
    c.lineWidth = S * (0.002 + r() * 0.003);
    c.strokeStyle = g(0.2, 0.09); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    c.strokeStyle = g(1, 0.09); c.beginPath(); c.moveTo(x0 + S * 0.003, y0); c.lineTo(x1 + S * 0.003, y1); c.stroke();
  }
  // Tooth of the weave.
  for (let i = 0; i < S * 26; i++) { c.fillStyle = g(r() < 0.5 ? 0.1 : 1, 0.09); c.fillRect(r() * S, r() * S, 1.4, 1.4); }
  const t = new CanvasTexture(c.canvas);
  t.colorSpace = SRGBColorSpace; t.anisotropy = 8; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true;
  return t;
}

/** Skirt of the ring, hanging in pleats, with the club's name in wood type. */
export function skirtTexture(): CanvasTexture {
  const W = 1024, H = 160, c = ctx2d(W, H), r = rng(5);
  c.fillStyle = g(0.2); c.fillRect(0, 0, W, H);
  for (let x = 0; x < W;) {
    const w = 10 + r() * 22, gr = c.createLinearGradient(x, 0, x + w, 0);
    gr.addColorStop(0, g(0.02, 0.6)); gr.addColorStop(0.35, g(0.5, 0.25)); gr.addColorStop(1, g(0.02, 0.5));
    c.fillStyle = gr; c.fillRect(x, 0, w, H); x += w;
  }
  c.fillStyle = g(0.8, 0.8); c.font = '400 104px "League Gothic", "Oswald", Impact, "Arial Narrow", sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(STUDIO, W / 2, H * 0.54);
  c.globalCompositeOperation = 'multiply';
  for (let x = 0; x < W;) { const w = 8 + r() * 26; c.fillStyle = g(0.45 + r() * 0.55); c.fillRect(x, 0, w * 0.4, H); x += w; }
  c.globalCompositeOperation = 'source-over';
  const gr = c.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, g(0, 0)); gr.addColorStop(1, g(0, 0.85));
  c.fillStyle = gr; c.fillRect(0, 0, W, H);
  const t = new CanvasTexture(c.canvas); t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export const CROWD_COLS = 8, CROWD_ROWS = 3;
/**
 * The house. Rows 0,1: seated, front-lit by the ring. Row 2: the same people on their feet.
 * Forties audience: hats, collars, cigarettes. Painted soft because the lens is not focused on them.
 */
export function crowdTexture(cell = 128): CanvasTexture {
  const c = ctx2d(cell * CROWD_COLS, cell * CROWD_ROWS), r = rng(1941);
  for (let row = 0; row < CROWD_ROWS; row++) for (let col = 0; col < CROWD_COLS; col++) {
    c.save();
    c.beginPath(); c.rect(col * cell, row * cell, cell, cell); c.clip();
    c.translate(col * cell + cell / 2, row * cell); c.scale(cell / 128, cell / 128);
    person(c, r, row === 2);
    c.restore();
  }
  const o = ctx2d(c.canvas.width, c.canvas.height);
  o.filter = `blur(${(cell / 128) * 3.4}px)`; o.drawImage(c.canvas, 0, 0);
  const t = new CanvasTexture(o.canvas);
  t.colorSpace = SRGBColorSpace; t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter;
  return t;
}

function person(c: CanvasRenderingContext2D, r: () => number, up: boolean): void {
  const suit = 0.07 + r() * r() * 0.36, skin = 0.42 + r() * 0.4, lean = (r() - 0.5) * 8, hy = 40 + r() * 6;
  const lady = r() < 0.18, hat = !lady && r() < 0.55;
  const shade = (y0: number, y1: number, a: number, b: number) => {
    const q = c.createLinearGradient(0, y0, 0, y1); q.addColorStop(0, g(Math.min(1, a))); q.addColorStop(1, g(b)); return q;
  };
  if (up) {
    // Arms thrown up, sleeves down to the elbow.
    c.lineCap = 'round';
    for (const s of r() < 0.6 ? [-1, 1] : [r() < 0.5 ? -1 : 1]) {
      const ex = s * (42 + r() * 6), ey = 56 - r() * 14, hx = s * (30 + r() * 18), hyy = 8 + r() * 14;
      c.strokeStyle = g(suit * 1.7 + 0.05); c.lineWidth = 15; c.beginPath(); c.moveTo(s * 26, 88); c.lineTo(ex, ey); c.lineTo(hx, hyy + 14); c.stroke();
      c.fillStyle = g(skin * 0.95); c.beginPath(); c.ellipse(hx, hyy + 5, 6.5, 8, 0, 0, 7); c.fill();
      c.fillStyle = g(0.8); c.fillRect(hx - 7, hyy + 12, 14, 3);
    }
  }
  c.fillStyle = shade(64, 128, suit * 2.1 + 0.05, suit * 0.35);
  const sw = lady ? 31 : 38 + r() * 6;
  c.beginPath(); c.moveTo(-sw - 4, 128); c.quadraticCurveTo(-sw, 80, -sw * 0.6, 73); c.quadraticCurveTo(-10, 66, 0, 66); c.quadraticCurveTo(10, 66, sw * 0.6, 73); c.quadraticCurveTo(sw, 80, sw + 4, 128); c.fill();
  if (!lady) {
    c.fillStyle = g(0.86); c.beginPath(); c.moveTo(-10, 66); c.lineTo(10, 66); c.lineTo(1, 104); c.fill();
    c.fillStyle = g(r() * 0.4); c.beginPath(); c.moveTo(-3, 70); c.lineTo(3, 70); c.lineTo(4, 96); c.lineTo(0, 103); c.lineTo(-3, 96); c.fill();
  } else { c.fillStyle = g(skin * 0.8); c.beginPath(); c.ellipse(0, 68, 11, 10, 0, 0, 7); c.fill(); }
  c.fillStyle = g(skin * 0.42); c.fillRect(-7 + lean * 0.3, 56, 14, 13);
  // Head: light from above and from the ring.
  c.translate(lean, 0);
  if (lady || !hat) {
    c.fillStyle = g(0.05 + r() * r() * 0.5);
    c.beginPath(); c.ellipse(0, hy - 3, lady ? 19 : 15.5, lady ? 21 : 19, 0, 0, 7); c.fill();
  }
  c.fillStyle = shade(hy - 16, hy + 20, skin * 1.12, skin * 0.5);
  c.beginPath(); c.ellipse(0, hy + 2, 13, 17, 0, 0, 7); c.fill();
  c.fillStyle = g(0.03, 0.62);
  c.beginPath(); c.ellipse(-5.4, hy - 1, 4, 2.7, 0, 0, 7); c.ellipse(5.4, hy - 1, 4, 2.7, 0, 0, 7); c.fill();
  c.fillStyle = g(0.04, 0.4); c.beginPath(); c.ellipse(0, hy + 7.5, 3.8, 1.7, 0, 0, 7); c.fill();
  c.fillStyle = g(0.03, up || r() < 0.2 ? 0.85 : 0.5); c.beginPath(); c.ellipse(0, hy + 12, 4.6, up ? 4.2 : 1.3, 0, 0, 7); c.fill();
  c.fillStyle = g(1, 0.3); c.beginPath(); c.ellipse(0, hy + 3, 1.8, 5, 0, 0, 7); c.fill();
  if (hat) {
    const h = 0.12 + r() * 0.42;
    c.fillStyle = g(0.02, 0.6); c.fillRect(-13, hy - 9, 26, 8);
    c.fillStyle = shade(hy - 30, hy - 8, h * 1.5, h * 0.6);
    c.beginPath(); c.moveTo(-14, hy - 9); c.quadraticCurveTo(-15, hy - 29, -6, hy - 29); c.quadraticCurveTo(0, hy - 24, 6, hy - 29); c.quadraticCurveTo(15, hy - 29, 14, hy - 9); c.fill();
    c.fillStyle = g(0.03); c.fillRect(-14, hy - 14, 28, 5);
    c.fillStyle = g(h * 1.7); c.beginPath(); c.ellipse(0, hy - 8.5, 23, 4.2, 0, 0, 7); c.fill();
  }
  if (!up && r() < 0.22) { c.fillStyle = g(0.9); c.fillRect(2, hy + 11, 9, 1.6); c.fillStyle = g(1); c.beginPath(); c.arc(11.5, hy + 11.8, 1.8, 0, 7); c.fill(); }
}

/** Two pressmen, chin on the apron behind a Speed Graphic. */
export function pressTexture(): CanvasTexture {
  const c = ctx2d(512, 256), r = rng(36);
  for (let k = 0; k < 2; k++) {
    c.save(); c.translate(k * 256 + 128, 0);
    c.save(); c.translate(-24, 34); c.scale(1.75, 1.75); person(c, r, false); c.restore();
    const y = k ? 128 : 142;
    c.fillStyle = g(0.09); c.fillRect(-22, y - 34, 78, 74);
    c.strokeStyle = g(0.25); c.lineWidth = 2; c.strokeRect(-22, y - 34, 78, 74);
    c.fillStyle = g(0.04); c.beginPath(); c.arc(17, y + 2, 25, 0, 7); c.fill();
    c.strokeStyle = g(0.4); c.lineWidth = 2; c.beginPath(); c.arc(17, y + 2, 21, 0, 7); c.stroke();
    c.fillStyle = g(0.75); c.beginPath(); c.arc(10, y - 6, 5, 0, 7); c.fill();
    // Flash gun: battery tube and polished pan.
    c.fillStyle = g(0.5); c.fillRect(62, y - 60, 12, 104);
    const p = c.createRadialGradient(64, y - 78, 2, 68, y - 74, 34);
    p.addColorStop(0, g(1)); p.addColorStop(0.35, g(0.62)); p.addColorStop(0.85, g(0.2)); p.addColorStop(1, g(0.34));
    c.fillStyle = p; c.beginPath(); c.arc(68, y - 74, 33, 0, 7); c.fill();
    c.fillStyle = g(0.6); c.beginPath(); c.ellipse(-24, y + 10, 11, 16, 0.2, 0, 7); c.ellipse(66, y + 14, 12, 15, 0, 0, 7); c.fill();
    c.restore();
  }
  const o = ctx2d(256, 128); o.filter = 'blur(1.2px)'; o.drawImage(c.canvas, 0, 0, 256, 128);
  const t = new CanvasTexture(o.canvas); t.colorSpace = SRGBColorSpace; t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter;
  return t;
}
