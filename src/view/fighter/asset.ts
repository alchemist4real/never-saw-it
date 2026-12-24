/** Loads a baked sculpt and turns it into one draw call dressed for a given Look. */
import * as THREE from 'three';
import type { Look } from '../../contracts';
import maleBin from './assets/fighter-m.bin?url';
import maleTex from './assets/fighter-m.webp?url';
import femaleBin from './assets/fighter-f.bin?url';
import femaleTex from './assets/fighter-f.webp?url';

type Range = [offset: number, count: number];
interface PartDef {
  name: string; mat: number;
  p: Range; n: Range; g: Range; u: Range; i: Range; si: Range; sw: Range;
  m?: Record<string, { s: number; d: Range }>;
}
interface Header {
  bones: string[];
  joints: Record<string, [number, number, number]>;
  lo: number[]; size: number[];
  parts: PartDef[]; hair: PartDef[];
}
export interface Sculpt { head: Header; data: ArrayBuffer; base: number; maps: [THREE.DataTexture, THREE.DataTexture] }

export const BONES = {
  hips: 0, spine: 1, chest: 2, neck: 3, head: 4, jaw: 5, lidL: 6, lidR: 7,
} as const;
/** Per side, L then R, after the eight central bones. */
export const S = { clav: 0, shHalf: 1, uarm0: 2, uarm: 3, elHalf: 4, farm0: 5, farm: 6, hand: 7, hipHalf: 8, thigh: 9, knHalf: 10, shin: 11, foot: 12, toe: 13 } as const;
export const side = (s: 0 | 1, b: number) => 8 + s * 14 + b;
export const BONE_COUNT = 36;

const cache = new Map<string, Promise<Sculpt>>();

async function unpackMaps(url: string): Promise<[THREE.DataTexture, THREE.DataTexture]> {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const n = bmp.width / 2, h = n / 2;
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, 1) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: 1 });
  cv.width = bmp.width; cv.height = 256;
  const cx = cv.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  const a = new Uint8Array(n * n * 4), b = new Uint8Array(h * h * 4);
  // The atlas is one grey image: four full-size planes, then a strip of four half-size ones. Read in slices to keep memory low.
  for (let y0 = 0; y0 < bmp.height; y0 += 256) {
    const rows = Math.min(256, bmp.height - y0);
    cx.drawImage(bmp, 0, y0, bmp.width, rows, 0, 0, bmp.width, rows);
    const px = cx.getImageData(0, 0, bmp.width, rows).data;
    for (let r = 0; r < rows; r++) {
      const y = y0 + r, row = r * bmp.width * 4;
      if (y < 2 * n) {
        const c = y < n ? 0 : 2, o = (y % n) * n * 4;
        for (let x = 0; x < n; x++) { a[o + x * 4 + c] = px[row + x * 4]; a[o + x * 4 + c + 1] = px[row + (x + n) * 4]; }
      } else {
        const o = (y - 2 * n) * h * 4;
        for (let x = 0; x < h; x++) for (let c = 0; c < 4; c++) b[o + x * 4 + c] = px[row + (x + c * h) * 4];
      }
    }
    if (y0 % 1024 === 768) await new Promise((r) => setTimeout(r)); // stay out of the way of the frame loop
  }
  bmp.close();
  const tex = (d: Uint8Array<ArrayBuffer>, s: number) => {
    const t = new THREE.DataTexture(d, s, s, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 2; t.needsUpdate = true;
    return t;
  };
  return [tex(a, n), tex(b, h)];
}

async function unzip(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`fighter asset ${res.status}`);
  const raw = new Uint8Array(await res.arrayBuffer());
  if (raw[0] !== 0x1f) return raw.buffer; // a server already inflated it
  return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export function loadSculpt(frame: 'm' | 'f'): Promise<Sculpt> {
  let p = cache.get(frame);
  if (!p) {
    p = (async () => {
      const [data, maps] = await Promise.all([unzip(frame === 'f' ? femaleBin : maleBin), unpackMaps(frame === 'f' ? femaleTex : maleTex)]);
      const len = new DataView(data).getUint32(4, true);
      const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 8, len))) as Header;
      return { head, data, base: 8 + len, maps };
    })();
    p.catch(() => cache.delete(frame));
    cache.set(frame, p);
  }
  return p;
}

export interface Dressed {
  geometry: THREE.BufferGeometry;
  /** Index range of arms + gloves only (first-person and phantom). */
  arms: { start: number; count: number };
  all: { start: number; count: number };
}

/** Material ids in the vertex stream. */
export const MAT = { skin: 0, glove: 1, trunks: 2, boot: 3, hair: 4, eyes: 5, guard: 6, top: 7 } as const;

/** One sculpt, many mothers: proportions that differ from face to face, seeded by the Look so they never change for a given man. */
function kin(look: Look): (q: Float32Array) => void {
  let h = 2166136261;
  for (const c of [look.skin, look.hairTone, look.nose, look.brow, look.height, look.mass, look.cut, look.beard, look.trunks.tone].map((x) => x.toFixed(3)).join() + look.hair) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const r = () => { h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909); return ((h >>> 0) / 4294967295) * 2 - 1; };
  r();
  const jaw = r() * 0.075 + look.mass * 0.02, long = r() * 0.085, mouth = r() * 0.10, nose = r() * 0.13, noseLen = r() * 0.0028, chin = r() * 0.0042, cheek = r() * 0.0026, crown = r() * 0.035, full = r() * 0.0014;
  const s = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const g = (x: number, w: number) => Math.exp(-(x / w) * (x / w));
  // Everything stays put at the eye line, where the lids have to meet the eyeballs.
  return (q) => {
    for (let i = 0; i < q.length; i += 3) {
      const y = q[i + 1] - 1.685; if (y < -0.135) continue;
      const x = q[i], z = q[i + 2], ax = Math.abs(x), sx = Math.sign(x);
      const neck = s(-0.135, -0.10, y), face = s(0.02, 0.06, z) * neck, low = s(-0.018, -0.06, y) * neck, up = s(0.022, 0.07, y);
      let dx = x * jaw * low * s(-0.03, 0.03, z), dy = (y + 0.018) * long * s(-0.018, -0.05, y) * s(-0.02, 0.04, z) * neck, dz = 0;
      const m = g(ax, 0.034) * g(y + 0.064, 0.016) * face; dx += x * mouth * m; dz += full * m;
      const n = g(ax, 0.022) * g(y + 0.034, 0.013) * s(0.075, 0.088, z); dx += x * nose * n; dy -= Math.max(0, noseLen) * n; dz += noseLen * n;
      dz += chin * g(ax, 0.026) * g(y + 0.097, 0.018) * face; dx += sx * cheek * g(ax - 0.060, 0.018) * g(y + 0.020, 0.016) * s(0, 0.03, z);
      dy += (y - 0.022) * crown * up; dx += x * crown * 0.4 * up;
      q[i] += dx; q[i + 1] += dy; q[i + 2] += dz;
    }
  };
}

/** Bakes the Look's shape into a private geometry: cheap (a few ms), so any Look works at runtime. */
export function dress(sc: Sculpt, look: Look): Dressed {
  const { head, data, base } = sc;
  const family = kin(look);
  const u16 = (r: Range) => new Uint16Array(data, base + r[0], r[1]);
  const i8 = (r: Range) => new Int8Array(data, base + r[0], r[1]);
  const u8 = (r: Range) => new Uint8Array(data, base + r[0], r[1]);
  const m = Math.max(-1, Math.min(1, look.mass));
  const shape: [string, number][] = [
    ['heavy', Math.max(0, m)], ['light', Math.max(0, -m)], ['soft', Math.max(0, Math.min(1, 1 - look.cut)) * 0.9],
    ['brow', look.brow * 2 - 1], ['nose', look.nose],
  ];
  const list: { d: PartDef; mirror: boolean }[] = [];
  for (const d of head.parts) {
    list.push({ d, mirror: false });
    if (d.name === 'glove' || d.name === 'boot') list.push({ d, mirror: true });
  }
  const hair = head.hair.find((h) => h.name === look.hair);
  if (hair) list.push({ d: hair, mirror: false });
  let nv = 0, ni = 0;
  for (const { d } of list) { nv += d.p[1] / 3; ni += d.i[1]; }
  const pos = new Float32Array(nv * 3), nor = new Int8Array(nv * 4), tan = new Int8Array(nv * 4), uv = new Uint16Array(nv * 2);
  const si = new Uint8Array(nv * 4), sw = new Uint8Array(nv * 4), mat = new Uint8Array(nv * 4);
  const wince = new Int8Array(nv * 4), swell = new Int8Array(nv * 4), idx = new Uint16Array(ni);
  const swap = (b: number) => (b < 6 ? b : b < 8 ? 13 - b : b < 22 ? b + 14 : b - 14);
  let vo = 0, io = 0, armStart = -1;
  const armTris: number[] = [];
  for (const { d, mirror } of list) {
    const p = u16(d.p), n = i8(d.n), g = i8(d.g), u = u16(d.u), ix = u16(d.i), a = u8(d.si), w = u8(d.sw), c = p.length / 3;
    const q = new Float32Array(c * 3);
    for (let i = 0; i < c * 3; i++) q[i] = head.lo[i % 3] + (p[i] / 65535) * head.size[i % 3];
    let n0 = n;
    const active = d.m ? shape.filter(([k, v]) => v !== 0 && d.m![k]) : [];
    if (active.length) {
      const before = facetNormals(q, ix);
      for (const [k, v] of active) {
        const t = d.m![k], dl = i8(t.d), s = (t.s / 127) * v;
        for (let i = 0; i < q.length; i++) q[i] += dl[i] * s;
      }
      // Keep the sculpted normals, turn them by however much the facets turned.
      const after = facetNormals(q, ix);
      n0 = new Int8Array(n.length);
      for (let i = 0; i < c; i++) {
        const x = n[i * 3] / 127 + after[i * 3] - before[i * 3], y = n[i * 3 + 1] / 127 + after[i * 3 + 1] - before[i * 3 + 1], z = n[i * 3 + 2] / 127 + after[i * 3 + 2] - before[i * 3 + 2];
        const l = 127 / (Math.hypot(x, y, z) || 1);
        n0[i * 3] = x * l; n0[i * 3 + 1] = y * l; n0[i * 3 + 2] = z * l;
      }
    }
    if (!mirror && d.name !== 'trunks' && d.name !== 'glove' && d.name !== 'boot') family(q);
    const sx = mirror ? -1 : 1;
    const wi = d.m?.wince ? i8(d.m.wince.d) : null, we = d.m?.swell ? i8(d.m.swell.d) : null;
    for (let i = 0; i < c; i++) {
      const o = vo + i;
      pos[o * 3] = q[i * 3] * sx; pos[o * 3 + 1] = q[i * 3 + 1]; pos[o * 3 + 2] = q[i * 3 + 2];
      nor[o * 4] = n0[i * 3] * sx; nor[o * 4 + 1] = n0[i * 3 + 1]; nor[o * 4 + 2] = n0[i * 3 + 2];
      tan[o * 4] = g[i * 4] * sx; tan[o * 4 + 1] = g[i * 4 + 1]; tan[o * 4 + 2] = g[i * 4 + 2]; tan[o * 4 + 3] = g[i * 4 + 3] * sx;
      uv[o * 2] = u[i * 2]; uv[o * 2 + 1] = u[i * 2 + 1];
      for (let k = 0; k < 4; k++) { si[o * 4 + k] = mirror ? swap(a[i * 4 + k]) : a[i * 4 + k]; sw[o * 4 + k] = w[i * 4 + k]; }
      mat[o * 4] = d.mat; mat[o * 4 + 1] = mirror ? 255 : 0;
      if (wi) for (let k = 0; k < 3; k++) wince[o * 4 + k] = wi[i * 3 + k];
      if (we) for (let k = 0; k < 3; k++) swell[o * 4 + k] = we[i * 3 + k];
    }
    const flip = mirror ? 1 : 0;
    for (let i = 0; i < ix.length; i += 3) {
      idx[io + i] = vo + ix[i]; idx[io + i + 1] = vo + ix[i + 1 + flip]; idx[io + i + 2] = vo + ix[i + 2 - flip];
      const v0 = ix[i];
      // Arms: anything mostly hung on arm bones.
      let arm = 0;
      for (let k = 0; k < 4; k++) { const b = a[v0 * 4 + k]; if (b >= 8) { const l = (b - 8) % 14; if (l >= S.uarm0 && l <= S.hand) arm += w[v0 * 4 + k]; } }
      if (arm > 150) armTris.push(idx[io + i], idx[io + i + 1], idx[io + i + 2]);
    }
    vo += c; io += ix.length;
  }
  armStart = ni;
  const index = new Uint16Array(ni + armTris.length);
  index.set(idx); index.set(armTris, ni);
  const geo = new THREE.BufferGeometry();
  const at = (name: string, arr: THREE.TypedArray, size: number, norm: boolean) => geo.setAttribute(name, new THREE.BufferAttribute(arr, size, norm));
  at('position', pos, 3, false); at('normal', nor, 4, true); at('tangent', tan, 4, true); at('uv', uv, 2, true);
  at('skinIndex', si, 4, false); at('skinWeight', sw, 4, true); at('aMat', mat, 4, false);
  at('aWince', wince, 4, true); at('aSwell', swell, 4, true);
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.setDrawRange(0, ni);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2.4);
  const skin = head.parts[0].m!;
  geo.userData.wince = skin.wince?.s ?? 0; geo.userData.swell = skin.swell?.s ?? 0;
  return { geometry: geo, arms: { start: armStart, count: armTris.length }, all: { start: 0, count: ni } };
}

function facetNormals(q: Float32Array, ix: Uint16Array): Float32Array {
  const out = new Float32Array(q.length), key = new Map<number, number>(), rep = new Uint16Array(q.length / 3);
  // Vertices split along UV seams share a position: weld them so seams do not show.
  for (let i = 0; i < rep.length; i++) {
    const k = (Math.round((q[i * 3] + 0.8) * 20000) * 48000 + Math.round((q[i * 3 + 1] + 0.1) * 20000)) * 24000 + Math.round((q[i * 3 + 2] + 0.5) * 20000);
    const r = key.get(k);
    if (r === undefined) { key.set(k, i); rep[i] = i; } else rep[i] = r;
  }
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    const ux = q[b] - q[a], uy = q[b + 1] - q[a + 1], uz = q[b + 2] - q[a + 2], vx = q[c] - q[a], vy = q[c + 1] - q[a + 1], vz = q[c + 2] - q[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (let k = 0; k < 3; k++) { const r = rep[ix[t + k]] * 3; out[r] += x; out[r + 1] += y; out[r + 2] += z; }
  }
  for (let i = 0; i < rep.length; i++) {
    const r = rep[i] * 3;
    if (rep[i] === i) { const l = 1 / (Math.hypot(out[r], out[r + 1], out[r + 2]) || 1); out[r] *= l; out[r + 1] *= l; out[r + 2] *= l; }
    else { out[i * 3] = out[r]; out[i * 3 + 1] = out[r + 1]; out[i * 3 + 2] = out[r + 2]; }
  }
  return out;
}
