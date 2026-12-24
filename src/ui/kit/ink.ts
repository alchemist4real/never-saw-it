/**
 * Paper grain and worn ink, drawn once at runtime (cheaper than shipping textures, and an SVG filter
 * would be re-rasterised by every Android WebView). Published as CSS variables --grain and --worn.
 */
let done = false;

/** Small deterministic generator: the same sheet of paper every time. Cosmetic only, never the sim. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable value noise. */
function noise(n: number, cell: number, r: () => number): Float32Array {
  const g = n / cell, lat = Float32Array.from({ length: g * g }, r), out = new Float32Array(n * n);
  const s = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell), fx = s((x % cell) / cell), fy = s((y % cell) / cell);
    const a = lat[gy * g + gx], b = lat[gy * g + ((gx + 1) % g)], c = lat[((gy + 1) % g) * g + gx], d = lat[((gy + 1) % g) * g + ((gx + 1) % g)];
    out[y * n + x] = a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }
  return out;
}

function tile(n: number, px: (i: number, d: Uint8ClampedArray) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d')!, im = x.createImageData(n, n);
  for (let i = 0; i < n * n; i++) px(i, im.data);
  x.putImageData(im, 0, 0);
  return c;
}

/** Fibres and foxing, as black and white at low alpha over the flat paper tone. */
export function grainTile(): HTMLCanvasElement {
  const n = 256, r = rng(7), big = noise(n, 64, r), mid = noise(n, 8, r);
  return tile(n, (i, d) => {
    const v = (big[i] - 0.5) * 0.05 + (mid[i] - 0.5) * 0.05 + (r() - 0.5) * 0.075;
    const o = i * 4;
    d[o] = d[o + 1] = d[o + 2] = v < 0 ? 20 : 255;
    d[o + 3] = Math.abs(v) * 255;
  });
}

/** Alpha mask: mostly solid, with the pinholes and dry patches of a big wooden letter printed fast. */
export function wornTile(): HTMLCanvasElement {
  const n = 512, r = rng(23), big = noise(n, 128, r), mid = noise(n, 16, r), fine = noise(n, 4, r);
  return tile(n, (i, d) => {
    const dry = big[i] * 0.55 + mid[i] * 0.45;
    const hole = dry > 0.66 ? fine[i] + r() * 0.5 > 1.3 - (dry - 0.66) * 3 : r() > 0.9985;
    d[i * 4 + 3] = hole ? 90 : 255;
  });
}

export function installInk(): void {
  if (done || typeof document === 'undefined') return;
  done = true;
  const set = (name: string, c: HTMLCanvasElement) =>
    c.toBlob((b) => { if (b) document.documentElement.style.setProperty(name, `url(${URL.createObjectURL(b)})`); });
  const run = () => { set('--grain', grainTile()); set('--worn', wornTile()); };
  // Texture is a garnish. It never holds up a first paint.
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 600 }); else setTimeout(run, 60);
}
