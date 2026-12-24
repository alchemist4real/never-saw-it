/**
 * The third man. White shirt, black bow, one arm. Grown from a distance field at load,
 * because a figure made of cylinders looks like one even against the light.
 */
import { BufferAttribute, BufferGeometry, Group, Mesh, MeshLambertMaterial, type Scene } from 'three';

type V = readonly [number, number, number];
const SHIRT = 0.8, TROUSER = 0.045, SKIN = 0.4, HAIR = 0.07, SHOE = 0.03, BLACK = 0.02;
const smin = (a: number, b: number, k: number) => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - h * h * k * 0.25; };

/** Capsule with two radii, squashed in z by sq. */
function cone(p: V, a: V, b: V, r0: number, r1: number, sq = 1): number {
  const px = p[0] - a[0], py = p[1] - a[1], pz = (p[2] - a[2]) / sq, dx = b[0] - a[0], dy = b[1] - a[1], dz = (b[2] - a[2]) / sq;
  const t = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz || 1)));
  return (Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - (r0 + (r1 - r0) * t)) * Math.min(1, sq);
}
function egg(p: V, c: V, r: V): number {
  const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2], k0 = Math.hypot(x, y, z), k1 = Math.hypot(x / r[0], y / r[1], z / r[2]);
  return k1 < 1e-6 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
}

/** out[0] = distance, out[1] = tone. */
type Field = (p: V, out: [number, number]) => void;
const best = (o: [number, number], d: number, tone: number) => { if (d < o[0]) { o[0] = d; o[1] = tone; } };

/** Naive surface nets: one vertex per crossed cell, normals from the field itself. */
function grow(field: Field, lo: V, hi: V, h: number): BufferGeometry {
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1;
  const D = new Float32Array(nx * ny * nz), o: [number, number] = [0, 0], id = (x: number, y: number, z: number) => x + nx * (y + ny * z);
  const at = (x: number, y: number, z: number): V => [lo[0] + x * h, lo[1] + y * h, lo[2] + z * h];
  const f = (p: V) => { o[0] = 1e9; field(p, o); return o[0]; };
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) {
    let skip = 0;
    for (let x = 0; x < nx; x++) {
      // Far from the body the field says how many cells can be passed over.
      if (skip > 0) { skip--; D[id(x, y, z)] = 1; continue; }
      const d = f(at(x, y, z)); D[id(x, y, z)] = d; if (d > h * 4) skip = Math.floor((d / h) * 0.5) - 1;
    }
  }
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [], cell = new Int32Array(nx * ny * nz).fill(-1);
  const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], E = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]];
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    let m = 0; for (let i = 0; i < 8; i++) if (D[id(x + C[i][0], y + C[i][1], z + C[i][2])] < 0) m |= 1 << i;
    if (m === 0 || m === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of E) {
      if (((m >> a) & 1) === ((m >> b) & 1)) continue;
      const A = C[a], B = C[b], da = D[id(x + A[0], y + A[1], z + A[2])], db = D[id(x + B[0], y + B[1], z + B[2])], t = da / (da - db);
      sx += A[0] + (B[0] - A[0]) * t; sy += A[1] + (B[1] - A[1]) * t; sz += A[2] + (B[2] - A[2]) * t; n++;
    }
    let p = at(x + sx / n, y + sy / n, z + sz / n);
    const e = h * 0.3, d0 = f(p); let gx = f([p[0] + e, p[1], p[2]]) - d0, gy = f([p[0], p[1] + e, p[2]]) - d0, gz = f([p[0], p[1], p[2] + e]) - d0; const l = Math.hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l;
    p = [p[0] - gx * d0, p[1] - gy * d0, p[2] - gz * d0]; f(p);
    cell[id(x, y, z)] = pos.length / 3; pos.push(...p); nor.push(gx, gy, gz); col.push(o[1], o[1], o[1]);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const s = D[id(x, y, z)] < 0;
    if (s !== D[id(x + 1, y, z)] < 0) quad(cell[id(x, y - 1, z - 1)], cell[id(x, y, z - 1)], cell[id(x, y, z)], cell[id(x, y - 1, z)], !s);
    if (s !== D[id(x, y + 1, z)] < 0) quad(cell[id(x - 1, y, z - 1)], cell[id(x - 1, y, z)], cell[id(x, y, z)], cell[id(x, y, z - 1)], !s);
    if (s !== D[id(x, y, z + 1)] < 0) quad(cell[id(x - 1, y - 1, z)], cell[id(x, y - 1, z)], cell[id(x, y, z)], cell[id(x - 1, y, z)], !s);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3)); g.setIndex(idx);
  return g;
}

/** Bent from the hips over the man on the floor. */
const LEAN = 0.4, HIP = 0.95, cL = Math.cos(LEAN), sL = Math.sin(LEAN);
const lean = (x: number, y: number, z: number): V => [x, HIP + y * cL - z * sL, y * sL + z * cL];
const SHOULDER = lean(0.185, 0.455, -0.01);

const body: Field = (p, o) => {
  // Cloth hangs in folds: a little noise in the field is enough.
  const fold = 0.0019 * Math.sin(p[1] * 46 + p[0] * 31 + Math.sin(p[2] * 21) * 1.6) + 0.0015 * Math.sin(p[0] * 71 - p[1] * 29);
  let leg = smin(cone(p, [0.085, 0.93, -0.01], [0.115, 0.5, 0.13], 0.098, 0.07), cone(p, [0.115, 0.5, 0.13], [0.13, 0.1, 0.03], 0.07, 0.062), 0.05);
  leg = smin(leg, smin(cone(p, [-0.085, 0.93, -0.02], [-0.115, 0.5, -0.05], 0.098, 0.07), cone(p, [-0.115, 0.5, -0.05], [-0.135, 0.1, -0.24], 0.07, 0.062), 0.05), 0.03);
  leg = smin(leg, egg(p, [0, 0.94, -0.03], [0.158, 0.115, 0.125]), 0.06);
  best(o, leg + fold * 1.5, TROUSER);
  best(o, Math.min(cone(p, [0.13, 0.05, 0.0], [0.145, 0.035, 0.17], 0.046, 0.036), cone(p, [-0.135, 0.05, -0.27], [-0.155, 0.035, -0.11], 0.046, 0.036)), SHOE);
  if (p[1] < 0.8) return;
  const y0 = p[1] - HIP, q: V = [p[0], y0 * cL + p[2] * sL, -y0 * sL + p[2] * cL];
  let t = smin(egg(q, [0, 0.09, 0.012], [0.146, 0.19, 0.112]), egg(q, [0, 0.33, 0], [0.172, 0.2, 0.116]), 0.1);
  t = smin(t, cone(q, [-0.155, 0.45, -0.015], [0.155, 0.45, -0.015], 0.062, 0.062), 0.09);
  t = smin(t, cone(q, [0, 0.46, -0.02], [0, 0.55, 0], 0.075, 0.055), 0.07);
  // The hand that is not counting rests on the thigh.
  t = smin(t, cone(q, [-0.185, 0.45, -0.01], [-0.3, 0.2, 0.0], 0.06, 0.05), 0.045);
  best(o, t + fold, SHIRT);
  best(o, Math.abs(egg(q, [0, 0.0, 0.0], [0.152, 0.12, 0.122])) + Math.max(0, Math.abs(q[1] + 0.012) - 0.017), BLACK);
  let arm = cone(q, [-0.3, 0.2, 0.0], [-0.185, 0.045, 0.2], 0.043, 0.029);
  arm = smin(arm, egg(q, [-0.155, 0.01, 0.235], [0.036, 0.048, 0.03]), 0.03);
  best(o, arm, SKIN); best(o, cone(q, [-0.292, 0.186, 0.012], [-0.284, 0.17, 0.03], 0.052, 0.052), SHIRT * 1.1);
  // Collar, bow.
  best(o, Math.max(cone(q, [0, 0.535, 0.0], [0, 0.565, 0.004], 0.062, 0.06), -cone(q, [0, 0.5, 0.004], [0, 0.7, 0.01], 0.05, 0.05)), 0.95);
  best(o, Math.min(cone(q, [0, 0.545, 0.068], [0.045, 0.55, 0.058], 0.008, 0.02), cone(q, [0, 0.545, 0.068], [-0.045, 0.55, 0.058], 0.008, 0.02)), BLACK);
  // Head, looking down at him. Sixty years old and has seen this before.
  const hy = q[1] - 0.6, hz = q[2] - 0.01, ch = Math.cos(0.16), sh = Math.sin(0.16), h: V = [Math.abs(q[0]), hy * ch + hz * sh, -hy * sh + hz * ch];
  let hd = smin(cone(h, [0, -0.08, -0.01], [0, 0.05, 0.0], 0.05, 0.05), egg(h, [0, 0.135, 0.0], [0.074, 0.092, 0.094]), 0.04);
  hd = smin(hd, egg(h, [0, 0.065, 0.034], [0.05, 0.062, 0.056]), 0.035); hd = smin(hd, egg(h, [0, 0.022, 0.066], [0.022, 0.018, 0.02]), 0.025);
  hd = smin(hd, cone(h, [0, 0.112, 0.092], [0, 0.07, 0.11], 0.008, 0.015), 0.018); hd = smin(hd, cone(h, [0.012, 0.127, 0.084], [0.045, 0.124, 0.068], 0.011, 0.01), 0.014);
  hd = smin(hd, egg(h, [0.044, 0.078, 0.052], [0.02, 0.02, 0.02]), 0.02); hd = Math.max(hd, -egg(h, [0.03, 0.102, 0.094], [0.018, 0.012, 0.014])); hd = Math.max(hd, -cone(h, [0, 0.04, 0.094], [0.02, 0.037, 0.088], 0.0035, 0.002));
  hd = smin(hd, egg(h, [0.078, 0.095, -0.004], [0.01, 0.03, 0.02]), 0.01);
  best(o, hd, SKIN);
  best(o, Math.max(egg(h, [0, 0.142, -0.01], [0.079, 0.095, 0.098]), h[2] * 0.75 - (h[1] - 0.142) * 0.62 - 0.012), HAIR);
};
const upper: Field = (p, o) => {
  const fold = 0.0018 * Math.sin(p[1] * 52 + p[0] * 30);
  best(o, smin(cone(p, [0, 0, 0], [0, 0.27, 0], 0.061, 0.049), egg(p, [0, 0, 0], [0.068, 0.075, 0.068]), 0.03) + fold, SHIRT);
};
const fore: Field = (p, o) => {
  best(o, cone(p, [0, 0.0, 0], [0, 0.035, 0], 0.05, 0.048), SHIRT * 1.1);
  let a = smin(cone(p, [0, 0.02, 0], [0, 0.11, 0.002], 0.04, 0.043), cone(p, [0, 0.11, 0.002], [0, 0.255, 0], 0.043, 0.026), 0.03);
  a = smin(a, egg(p, [0, 0.302, 0], [0.041, 0.05, 0.021]), 0.025);
  a = smin(a, cone(p, [0.018, 0.335, 0.002], [0.02, 0.43, -0.004], 0.0115, 0.0085), 0.012);               // the finger
  for (let i = 0; i < 3; i++) a = smin(a, cone(p, [-0.002 - i * 0.0165, 0.338 - i * 0.005, 0.004], [-0.002 - i * 0.0165, 0.322 - i * 0.005, 0.034], 0.0115, 0.0105), 0.008);
  a = smin(a, cone(p, [0.036, 0.285, 0.008], [0.012, 0.325, 0.04], 0.0125, 0.0105), 0.012);
  best(o, a, SKIN);
};

export class Referee {
  readonly object = new Group();
  private readonly arm = new Group();
  private readonly fore = new Group();
  private readonly mat = new MeshLambertMaterial({ vertexColors: true });
  private readonly geo: BufferGeometry[] = [];
  private n = 0; private swing = 0; private show = 0;

  constructor(scene: Scene) {
    const add = (f: Field, lo: V, hi: V, h: number, to: Group) => { const g = grow(f, lo, hi, h); this.geo.push(g); const m = new Mesh(g, this.mat); m.castShadow = true; to.add(m); };
    add(body, [-0.4, -0.03, -0.36], [0.3, 1.8, 0.6], 0.019, this.object);
    this.arm.position.set(...SHOULDER); this.object.add(this.arm);
    add(upper, [-0.09, -0.1, -0.09], [0.09, 0.35, 0.09], 0.016, this.arm);
    this.fore.position.set(0, 0.275, 0); this.arm.add(this.fore);
    add(fore, [-0.08, -0.07, -0.07], [0.08, 0.46, 0.08], 0.0095, this.fore);
    this.object.visible = false; scene.add(this.object);
  }

  /** Stand at x,z facing tx,tz and count over him. */
  update(on: boolean, dt: number, count: number, x: number, z: number, tx: number, tz: number): void {
    this.show = on ? Math.min(1, this.show + dt * 1.6) : 0;
    this.object.visible = on;
    if (!on) { this.n = 0; return; }
    if (count !== this.n) { this.n = count; this.swing = 1; }
    this.swing = Math.max(0, this.swing - dt * 2.1);
    const dx = tx - x, dz = tz - z, l = Math.hypot(dx, dz) || 1, e = 1 - this.show, q = e * e * 1.1;
    this.object.position.set(x - (dx / l) * q, 0, z - (dz / l) * q); this.object.rotation.y = Math.atan2(dx, dz);
    // Down on the beat, up between beats.
    const beat = 1 - this.swing, chop = beat < 0.3 ? 1 - (beat / 0.3) ** 2 : (beat - 0.3) / 0.7, up = chop * chop * (3 - 2 * chop);
    this.object.rotation.x = (1 - up) * 0.05;
    this.arm.rotation.set(1.95 - up * 1.75, 0, -0.3 - up * 0.2); this.fore.rotation.set(0.12 + up * 0.34, 0, 0.1 + up * 0.3);
  }
  dispose(): void { for (const g of this.geo) g.dispose(); this.mat.dispose(); this.object.removeFromParent(); }
}
