/** QR code, byte mode, error correction L, versions 1 to 25. Small because it does one thing. */

// Per version: error correction codewords per block, and number of blocks (level L).
const ECC = [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26];
const BLOCKS = [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12];

const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function remainder(data: number[], n: number): number[] {
  let g = [1];
  for (let i = 0; i < n; i++) { const q = new Array<number>(g.length + 1).fill(0); g.forEach((c, j) => { q[j] ^= c; q[j + 1] ^= mul(c, EXP[i]); }); g = q; }
  const r = new Array<number>(n).fill(0);
  for (const b of data) { const f = b ^ r.shift()!; r.push(0); for (let i = 0; i < n; i++) r[i] ^= mul(g[i + 1], f); }
  return r;
}
const alignments = (v: number): number[] => {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2, last = v * 4 + 10, step = Math.floor((v * 8 + n * 3 + 5) / (n * 4 - 4)) * 2;
  return [6, ...Array.from({ length: n - 1 }, (_, i) => last - (n - 2 - i) * step)];
};
const rawBits = (v: number) => { let r = (16 * v + 128) * v + 64; if (v > 1) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v > 6) r -= 36; } return r; };

/** Rows of booleans, true = dark. Null if the text is too long to scan off a screen anyway. */
export function qr(text: string): boolean[][] | null {
  const bytes = [...new TextEncoder().encode(text)];
  let v = 0, cap = 0;
  do { v++; if (v > 25) return null; cap = (rawBits(v) >> 3) - ECC[v - 1] * BLOCKS[v - 1]; } while (bytes.length + (v < 10 ? 2 : 3) > cap);

  const bits: number[] = [], put = (x: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((x >> i) & 1); };
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, cap * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data: number[] = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let p = 0xec; data.length < cap; p ^= 0xec ^ 0x11) data.push(p);

  const nb = BLOCKS[v - 1], ne = ECC[v - 1], total = rawBits(v) >> 3, short = nb - (total % nb), len = Math.floor(total / nb) - ne;
  const blocks: number[][] = [], eccs: number[][] = [];
  for (let i = 0, k = 0; i < nb; i++) { const d = data.slice(k, k + len + (i < short ? 0 : 1)); k += d.length; blocks.push(d); eccs.push(remainder(d, ne)); }
  const all: number[] = [];
  for (let i = 0; i <= len; i++) for (const b of blocks) if (i < b.length) all.push(b[i]);
  for (let i = 0; i < ne; i++) for (const e of eccs) all.push(e[i]);

  const n = v * 4 + 17, m = Array.from({ length: n }, () => new Array<boolean>(n).fill(false)), fixed = m.map((r) => r.slice());
  const set = (x: number, y: number, d: boolean) => { if (x >= 0 && y >= 0 && x < n && y < n) { m[y][x] = d; fixed[y][x] = true; } };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const q = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, q !== 2 && q !== 4); }
  const al = alignments(v), z = al.length - 1;
  al.forEach((ax, i) => al.forEach((ay, j) => { if ((i === 0 && j === 0) || (i === 0 && j === z) || (i === z && j === 0)) return; for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(ax + x, ay + y, Math.max(Math.abs(x), Math.abs(y)) !== 1); }));
  if (v >= 7) { let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >> 11) * 0x1f25); const b = (v << 12) | r; for (let i = 0; i < 18; i++) { const d = !!((b >> i) & 1), a = n - 11 + (i % 3), q = Math.floor(i / 3); set(a, q, d); set(q, a, d); } }
  const format = (mask: number) => {
    const d = (1 << 3) | mask; let r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >> 9) * 0x537);
    const b = ((d << 10) | r) ^ 0x5412, g = (i: number) => !!((b >> i) & 1);
    for (let i = 0; i <= 5; i++) set(8, i, g(i)); set(8, 7, g(6)); set(8, 8, g(7)); set(7, 8, g(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, g(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, g(i)); for (let i = 8; i < 15; i++) set(8, n - 15 + i, g(i)); set(8, n - 8, true);
  };
  format(0);
  let k = 0;
  for (let right = n - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let q = 0; q < n; q++) for (let j = 0; j < 2; j++) { const x = right - j, y = ((right + 1) & 2) === 0 ? n - 1 - q : q; if (!fixed[y][x] && k < all.length * 8) { m[y][x] = !!((all[k >> 3] >> (7 - (k & 7))) & 1); k++; } } }

  // Mask choice only helps cheap scanners. Score by balance and long runs, which is most of the benefit.
  const masks = [(x: number, y: number) => (x + y) % 2, (_: number, y: number) => y % 2, (x: number) => x % 3, (x: number, y: number) => (x + y) % 3, (x: number, y: number) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3), (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2];
  const apply = (f: (x: number, y: number) => number) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && f(x, y) === 0) m[y][x] = !m[y][x]; };
  let best = 0, low = Infinity;
  masks.forEach((f, i) => {
    apply(f); format(i);
    let s = 0, dark = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (m[y][x]) dark++;
      if (x > 3 && [1, 2, 3, 4].every((d) => m[y][x - d] === m[y][x])) s++;
      if (y > 3 && [1, 2, 3, 4].every((d) => m[y - d][x] === m[y][x])) s++;
      if (x && y && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) s += 3;
    }
    s += Math.abs((dark * 20) / (n * n) - 10) * 10;
    if (s < low) { low = s; best = i; }
    apply(f);
  });
  apply(masks[best]); format(best);
  return m;
}
