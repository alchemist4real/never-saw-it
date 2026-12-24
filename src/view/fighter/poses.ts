/** The library of shapes. Numbers are metres and radians in orthodox space; see solver.ts for the layout. */
import { DIM, F, H, P, type Pose } from './solver';

type Hand = Partial<Record<keyof typeof H, number>>;
type Foot = Partial<Record<keyof typeof F, number>>;
type Scalar = Exclude<keyof typeof P, 'L' | 'R' | 'LF' | 'RF'>;
export type Sketch = Partial<Record<Scalar, number>> & { L?: Hand; R?: Hand; LF?: Foot; RF?: Foot };

export function make(s: Sketch, from?: Pose): Pose {
  const o = from ? from.slice() : new Float32Array(DIM);
  for (const k in s) {
    if (k === 'L' || k === 'R') { const h = s[k]!; for (const j in h) o[P[k] + H[j as keyof typeof H]] = h[j as keyof typeof H]!; }
    else if (k === 'LF' || k === 'RF') { const h = s[k]!; for (const j in h) o[P[k] + F[j as keyof typeof F]] = h[j as keyof typeof F]!; }
    else o[P[k as Scalar]] = s[k as Scalar]!;
  }
  return o;
}

/** Home: bladed, chin behind the lead shoulder, rear glove on the cheek, weight between the feet. */
export const STANCE = make({
  x: -0.01, y: -0.085, z: -0.035, yaw: -0.62, pitch: 0.10, roll: 0.0, cyaw: 0.02, cpitch: 0.15, croll: 0.03,
  hyaw: -0.04, hpitch: 0.24, hroll: -0.04,
  L: { x: 0.135, y: 0.085, z: 0.335, el: 0.42, roll: 0.55, up: 0.17, fwd: 0.16 },
  R: { x: 0.098, y: 0.075, z: 0.190, el: 0.30, roll: 0.35, up: 0.14, fwd: 0.14 },
  LF: { x: 0.075, z: 0.265, yaw: -0.42, knee: 0.05 },
  RF: { x: 0.165, z: -0.175, yaw: 0.72, pitch: 0.42, knee: 0.35 },
});
const st = (s: Sketch) => make(s, STANCE);

export interface Key { t: number; p: Pose; e: 'in' | 'out' | 'io' | 'lin' | 'snap' }
const k = (t: number, p: Pose, e: Key['e'] = 'io'): Key => ({ t, p, e });
const ease = (e: Key['e'], x: number) =>
  e === 'in' ? x * x : e === 'out' ? 1 - (1 - x) * (1 - x) : e === 'snap' ? 1 - (1 - x) ** 4 : e === 'lin' ? x : x * x * (3 - 2 * x);

export function sample(out: Pose, keys: Key[], t: number): Pose {
  let i = 0;
  while (i < keys.length - 2 && t >= keys[i + 1].t) i++;
  const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)];
  const x = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 1, w = ease(b.e, x);
  for (let j = 0; j < DIM; j++) out[j] = a.p[j] + (b.p[j] - a.p[j]) * w;
  return out;
}
export function mix(out: Pose, a: Pose, b: Pose, w: number): Pose { for (let j = 0; j < DIM; j++) out[j] = a[j] + (b[j] - a[j]) * w; return out; }

/* ---------------------------------------------------------------- punches */
// w = 1 means the glove is on the mark (written into wx/wy/wz every frame). Contact is always key time 1.
export const THROW: Key[][] = [
  // JAB: no wind-up to speak of. Shoulder comes to the chin, lead foot slides, everything on a string.
  [k(0, STANCE), k(0.22, st({ z: -0.02, cyaw: 0.0, L: { x: 0.10, y: 0.11, z: 0.36, el: 0.34, fwd: 0.24, up: 0.2 } }), 'in'),
    k(1, st({ z: 0.10, y: -0.105, yaw: -0.80, cyaw: -0.24, pitch: 0.14, cpitch: 0.14, hyaw: 0.02, hroll: -0.12, hpitch: 0.28,
      L: { x: 0.03, y: 0.13, z: 0.72, w: 1, el: 0.72, roll: 1.45, up: 0.40, fwd: 0.42 }, R: { x: 0.065, y: 0.125, z: 0.16, el: 0.22 }, LF: { z: 0.40, yaw: -0.25 }, RF: { pitch: 0.62, z: -0.15 } }), 'in')],
  // CROSS: sits on the back leg, then heel, hip, shoulder.
  [k(0, STANCE), k(0.38, st({ x: -0.055, z: -0.075, y: -0.125, yaw: -0.92, cyaw: -0.26, croll: 0.08, hroll: 0.06,
    L: { x: 0.12, y: 0.13, z: 0.31 }, R: { x: 0.185, y: 0.035, z: 0.075, el: 0.72, roll: 0.6, fwd: -0.20, up: 0.06 }, RF: { pitch: 0.22, knee: 0.5 } }), 'out'),
    k(1, st({ x: 0.05, z: 0.13, y: -0.13, yaw: 0.34, cyaw: 0.44, pitch: 0.20, cpitch: 0.20, croll: -0.05, hyaw: 0.0, hpitch: 0.28, hroll: 0.13,
      R: { x: 0.0, y: 0.13, z: 0.74, w: 1, el: 0.78, roll: 1.45, up: 0.36, fwd: 0.46 }, L: { x: 0.10, y: 0.12, z: 0.15, el: 0.22, up: 0.10, fwd: 0.0 },
      LF: { z: 0.30, yaw: -0.10, knee: 0.1 }, RF: { yaw: 0.02, pitch: 0.98, knee: -0.05, x: 0.13, z: -0.15 } }), 'in')],
  // HOOK: loads the lead hip, elbow climbs level with the fist, then the whole left side turns as one piece.
  [k(0, STANCE), k(0.42, st({ x: 0.055, y: -0.12, z: 0.0, yaw: -0.18, cyaw: 0.22, croll: 0.08, hyaw: -0.08, hroll: 0.06,
    L: { x: 0.215, y: 0.055, z: 0.225, el: 0.85, roll: 0.65, up: 0.10, fwd: -0.10 }, R: { x: 0.065, y: 0.125, z: 0.15, el: 0.20 }, LF: { z: 0.36, yaw: -0.20 }, RF: { pitch: 0.55 } }), 'io'),
    k(0.74, st({ x: 0.035, y: -0.125, z: 0.21, yaw: -0.52, cyaw: -0.05, croll: 0.05, hyaw: 0.0,
      L: { x: 0.33, y: 0.105, z: 0.36, w: 0.30, el: 1.42, roll: 0.95, up: 0.24, fwd: 0.10 }, R: { x: 0.060, y: 0.13, z: 0.14, el: 0.18 }, LF: { z: 0.47, yaw: -0.55, pitch: 0.25 }, RF: { pitch: 0.55, z: -0.08 } }), 'lin'),
    k(1, st({ x: 0.02, y: -0.115, z: 0.36, yaw: -1.02, cyaw: -0.42, croll: -0.02, pitch: 0.08, hyaw: 0.10, hroll: -0.08, hpitch: 0.26,
      L: { x: 0.03, y: 0.12, z: 0.52, w: 1, el: 1.58, roll: 1.10, up: 0.36, fwd: 0.44 }, R: { x: 0.055, y: 0.13, z: 0.13, el: 0.18 }, LF: { z: 0.50, yaw: -1.10, pitch: 0.75, knee: -0.25 }, RF: { pitch: 0.35, yaw: 0.9, z: 0.02 } }), 'lin')],
  // UPPER: drops the rear side out of sight, then stands up through it.
  [k(0, STANCE), k(0.46, st({ x: -0.07, y: -0.225, z: 0.0, yaw: -0.72, cyaw: -0.22, croll: -0.16, pitch: 0.20, cpitch: 0.20, hpitch: 0.18, hroll: -0.08,
    L: { x: 0.10, y: 0.12, z: 0.29 }, R: { x: 0.12, y: -0.24, z: 0.15, el: 0.10, roll: -0.35, up: -0.08, fwd: -0.10 }, RF: { pitch: 0.20 } }), 'io'),
    k(0.76, st({ x: -0.01, y: -0.19, z: 0.27, yaw: -0.05, cyaw: 0.16, croll: -0.05, pitch: 0.10, cpitch: 0.10, hpitch: 0.16,
      R: { x: 0.05, y: -0.25, z: 0.28, w: 0.38, el: 0.04, roll: -0.9, up: 0.02, fwd: 0.20 }, L: { x: 0.10, y: 0.12, z: 0.18, el: 0.25 }, LF: { z: 0.52 }, RF: { pitch: 0.75, yaw: 0.3, z: -0.06 } }), 'lin'),
    k(1, st({ x: 0.035, y: -0.035, z: 0.51, yaw: 0.32, cyaw: 0.36, croll: 0.10, pitch: -0.05, cpitch: -0.04, hpitch: 0.10, hroll: 0.10,
      R: { x: 0.0, y: 0.1, z: 0.42, w: 1, el: 0.02, roll: -1.35, up: 0.36, fwd: 0.35 }, L: { x: 0.10, y: 0.11, z: 0.14, el: 0.25 }, LF: { z: 0.55, yaw: -0.1 }, RF: { yaw: 0.05, pitch: 1.0, knee: 0.0, z: 0.03 } }), 'out')],
  // BODY: changes level, head off the line, lead hand digs under the elbow.
  [k(0, STANCE), k(0.44, st({ x: 0.13, y: -0.27, z: 0.05, yaw: -0.22, cyaw: 0.20, croll: -0.14, pitch: 0.30, cpitch: 0.26, hpitch: 0.02, hyaw: -0.14, hroll: -0.10,
    L: { x: 0.24, y: -0.19, z: 0.17, el: 0.62, roll: 0.35, up: -0.04, fwd: -0.10 }, R: { x: 0.065, y: 0.135, z: 0.17, el: 0.2 }, LF: { z: 0.34, x: 0.13, yaw: -0.15, knee: 0.25 }, RF: { pitch: 0.65 } }), 'io'),
    k(0.76, st({ x: 0.13, y: -0.30, z: 0.23, yaw: -0.52, cyaw: -0.02, croll: -0.10, pitch: 0.30, cpitch: 0.24, hpitch: 0.0,
      L: { x: 0.25, y: -0.22, z: 0.31, w: 0.34, el: 0.80, roll: 0.5, up: 0.04, fwd: 0.15 }, R: { x: 0.060, y: 0.14, z: 0.16, el: 0.18 }, LF: { z: 0.48, x: 0.13, yaw: -0.4, knee: 0.2 }, RF: { pitch: 0.8, z: -0.08 } }), 'lin'),
    k(1, st({ x: 0.10, y: -0.28, z: 0.37, yaw: -0.98, cyaw: -0.38, croll: -0.06, pitch: 0.24, cpitch: 0.20, hpitch: 0.0, hyaw: 0.06, hroll: -0.14,
      L: { x: 0.0, y: -0.2, z: 0.5, w: 1, el: 0.85, roll: 0.55, up: 0.14, fwd: 0.44 }, R: { x: 0.060, y: 0.14, z: 0.15, el: 0.18 }, LF: { z: 0.51, x: 0.13, yaw: -0.85, pitch: 0.5, knee: 0.1 }, RF: { pitch: 0.75, z: 0.0 } }), 'lin')],
];

/* ---------------------------------------------------------------- defence */
export const SLIP_LEFT = st({ x: 0.10, y: -0.17, z: -0.01, yaw: -0.18, cyaw: 0.20, roll: -0.12, croll: -0.36, pitch: 0.16, cpitch: 0.24, hyaw: -0.06, hroll: -0.34, hpitch: 0.18,
  L: { x: 0.12, y: 0.10, z: 0.27 }, R: { x: 0.05, y: 0.13, z: 0.20 }, LF: { knee: 0.3 }, RF: { pitch: 0.75 } });
export const SLIP_RIGHT = st({ x: -0.11, y: -0.16, z: -0.03, yaw: -0.84, cyaw: -0.24, roll: 0.10, croll: 0.36, pitch: 0.14, cpitch: 0.22, hyaw: 0.05, hroll: 0.32, hpitch: 0.20,
  L: { x: 0.09, y: 0.13, z: 0.29, up: 0.32, fwd: 0.3 }, R: { x: 0.09, y: 0.12, z: 0.16 }, RF: { pitch: 0.12, knee: 0.55 } });
export const DUCK_LOW = st({ y: -0.36, z: 0.02, yaw: -0.52, pitch: 0.34, cpitch: 0.36, hpitch: 0.06, L: { x: 0.10, y: 0.15, z: 0.24, el: 0.3 }, R: { x: 0.08, y: 0.15, z: 0.18, el: 0.25 }, LF: { knee: 0.28 }, RF: { pitch: 0.85, knee: 0.45 } });
export const PULL_BACK = st({ x: -0.04, z: -0.17, y: -0.12, yaw: -0.74, pitch: -0.14, cpitch: -0.20, hpitch: 0.05, headZ: -0.01, L: { x: 0.11, y: 0.03, z: 0.36, el: 0.35 }, R: { x: 0.07, y: 0.10, z: 0.22 }, LF: { pitch: 0, toe: 0 }, RF: { pitch: 0.05, knee: 0.55 } });
export const SHELL = st({ y: -0.125, yaw: -0.42, cyaw: 0.10, pitch: 0.12, cpitch: 0.24, hpitch: 0.36, hyaw: 0,
  L: { x: 0.080, y: 0.180, z: 0.220, el: 0.10, roll: 0.15, up: 0.30, fwd: 0.34 }, R: { x: 0.080, y: 0.175, z: 0.200, el: 0.08, roll: 0.12, up: 0.30, fwd: 0.34 }, RF: { pitch: 0.35 } });

/** Read it: gone before it lands. Indexed by the punch he believed in. */
export const READ = [
  st({ x: -0.10, y: -0.12, z: 0.01, yaw: -0.80, cyaw: -0.20, croll: 0.30, roll: 0.08, cpitch: 0.18, hroll: 0.28, hyaw: 0.04, hpitch: 0.18, L: { x: 0.09, y: 0.12, z: 0.30, up: 0.3 }, R: { x: 0.02, y: 0.17, z: 0.24 }, RF: { pitch: 0.15, knee: 0.5 } }),
  st({ x: 0.11, y: -0.15, z: 0.03, yaw: -0.20, cyaw: 0.18, croll: -0.34, roll: -0.10, cpitch: 0.24, hroll: -0.30, hyaw: -0.05, hpitch: 0.16, LF: { knee: 0.3 }, RF: { pitch: 0.75 } }),
  st({ x: 0.02, y: -0.33, z: 0.0, pitch: 0.30, cpitch: 0.36, croll: -0.12, hpitch: 0.08, hroll: -0.1, L: { y: 0.15, z: 0.25 }, R: { y: 0.16, z: 0.18 }, LF: { knee: 0.25 }, RF: { pitch: 0.8, knee: 0.4 } }),
  st({ x: -0.03, z: -0.16, y: -0.10, pitch: -0.16, cpitch: -0.22, croll: 0.08, hpitch: 0.0, hyaw: 0.0, L: { y: 0.02, z: 0.34 }, R: { y: 0.05, z: 0.26 }, RF: { pitch: 0.05, knee: 0.5 } }),
  st({ x: 0.03, z: -0.15, y: -0.15, yaw: -0.30, cyaw: 0.10, pitch: 0.26, cpitch: 0.30, hpitch: 0.10, L: { x: 0.10, y: 0.03, z: 0.28 }, R: { x: 0.12, y: -0.02, z: 0.22, el: 0.2 }, RF: { pitch: 0.2 } }),
];
/** Half knew: gets something in the way. */
export const BLOCK = [
  st({ z: -0.05, hpitch: 0.30, R: { x: -0.03, y: 0.175, z: 0.235, el: 0.45, roll: 0.9, fwd: 0.3 }, L: { x: 0.11, y: 0.10, z: 0.28 } }),
  st({ x: -0.03, z: -0.05, yaw: -0.90, cyaw: -0.22, hpitch: 0.38, hroll: 0.10, hyaw: 0.15, L: { x: 0.03, y: 0.11, z: 0.29, el: 0.35, up: 0.48, fwd: 0.45 }, R: { x: 0.03, y: 0.175, z: 0.21, el: 0.3, roll: 0.7 } }),
  st({ x: 0.02, y: -0.12, yaw: -0.40, croll: -0.10, hroll: -0.12, hpitch: 0.32, R: { x: 0.125, y: 0.215, z: 0.10, el: 0.35, roll: 0.0, up: 0.3 }, L: { x: 0.09, y: 0.15, z: 0.24 } }),
  st({ z: -0.06, y: -0.10, cpitch: 0.20, hpitch: 0.12, L: { x: 0.04, y: 0.035, z: 0.235, el: 0.65, roll: 1.4 }, R: { x: 0.02, y: 0.0, z: 0.215, el: 0.75, roll: 1.4 } }),
  st({ x: -0.03, y: -0.16, yaw: -0.36, cyaw: 0.12, croll: 0.24, cpitch: 0.28, hroll: -0.16, hpitch: 0.18, R: { x: 0.11, y: 0.035, z: 0.17, el: 0.0, roll: 0.3, up: -0.08 }, L: { x: 0.10, y: 0.12, z: 0.27 } }),
];

/* ---------------------------------------------------------------- being hit. Authored as if the glove travels toward his left (+x). */
const loose: Sketch = { L: { x: 0.15, y: 0.02, z: 0.30, el: 0.5, up: 0.05, fwd: 0.05 }, R: { x: 0.12, y: 0.0, z: 0.22, el: 0.45, up: 0.05, fwd: 0.0 } };
export const HURT = [
  st({ ...loose, z: -0.10, y: -0.09, pitch: 0.02, cpitch: -0.10, hpitch: -0.42, headZ: -0.045, headY: 0.005, wince: 0.7, jaw: 0.10, lid: 0.6, RF: { pitch: 0.15 } }),
  st({ ...loose, x: 0.03, z: -0.14, y: -0.10, yaw: -0.42, cyaw: 0.20, pitch: -0.04, cpitch: -0.18, croll: -0.08, hpitch: -0.46, hyaw: 0.50, hroll: -0.20, headZ: -0.045, wince: 0.9, jaw: 0.22, lid: 0.9, RF: { pitch: 0.05, z: -0.24 } }),
  st({ ...loose, x: 0.09, z: -0.07, y: -0.13, yaw: -0.25, cyaw: 0.34, croll: -0.20, cpitch: 0.06, hpitch: -0.02, hyaw: 1.05, hroll: -0.38, headX: 0.045, wince: 0.9, jaw: 0.26, lid: 1.0, LF: { knee: 0.3 }, RF: { pitch: 0.6 } }),
  st({ ...loose, z: -0.12, y: -0.035, pitch: -0.10, cpitch: -0.30, hpitch: -0.92, hyaw: 0.12, headY: 0.012, headZ: -0.03, wince: 0.8, jaw: 0.02, lid: 1.0, LF: { pitch: 0.2 }, RF: { pitch: 0.5 }, L: { x: 0.2, y: -0.08, z: 0.28, el: 0.6 }, R: { x: 0.18, y: -0.1, z: 0.2, el: 0.6 } }),
  st({ x: 0.04, z: -0.12, y: -0.21, pitch: 0.42, cpitch: 0.52, croll: 0.26, hpitch: 0.62, hroll: 0.18, wince: 1, jaw: 0.42, lid: 0.8, L: { x: 0.10, y: -0.06, z: 0.23, el: 0.1, up: 0.2, fwd: 0.3 }, R: { x: 0.10, y: -0.20, z: 0.15, el: 0.0, up: 0.0, fwd: 0.2 }, RF: { pitch: 0.4 } }),
];
export const BROKEN = st({ z: -0.14, y: -0.08, cpitch: -0.16, hpitch: -0.10, wince: 0.5, jaw: 0.2, lid: 0.5, L: { x: 0.34, y: -0.10, z: 0.28, el: 0.8, fwd: -0.15 }, R: { x: 0.34, y: -0.13, z: 0.15, el: 0.8, fwd: -0.2 }, RF: { pitch: 0.05 } });

/* ---------------------------------------------------------------- going down (seconds after the freeze) */
const ring = (x: number, y: number, z: number, el: number, more: Hand = {}): Hand => ({ wx: x, wy: y, wz: z, w: 1, el, ...more });
const OUT: Sketch = { lid: 1.0, jaw: 0.24, wince: 0.0 };
/** Flat on his back, one knee up, arms thrown wide. */
export const SUPINE = make({ ...OUT, x: 0.02, y: -0.842, z: -0.62, yaw: 0.10, pitch: -1.53, roll: 0.03, cpitch: -0.03, cyaw: 0.05, hpitch: -1.64, hyaw: 0.36, hroll: 0.45, headY: -0.02,
  L: ring(0.63, 0.085, -1.02, 1.5, { roll: 1.2 }), R: ring(-0.50, 0.085, -1.44, 1.5, { roll: 1.4 }),
  LF: { x: 0.24, z: 0.235, lift: 0.155, yaw: 0.60, pitch: -1.25, toe: -1.25, knee: 0.35 }, RF: { x: 0.24, z: -0.14, lift: 0.0, yaw: 0.28, pitch: 0.0, knee: 0.30 } });
/** Folded where he stood: legs under and to one side, upper body gone over backwards. */
export const HEAP = make({ ...OUT, x: 0.03, y: -0.835, z: -0.40, yaw: 0.35, pitch: -1.50, roll: 0.12, cyaw: 0.16, cpitch: -0.04, hpitch: -1.62, hyaw: -0.42, hroll: -0.50, headY: -0.02,
  L: ring(0.42, 0.085, -0.50, 1.5, { roll: 0.9 }), R: ring(-0.52, 0.085, -0.86, 1.4, { roll: 1.5 }),
  LF: { x: 0.36, z: 0.02, lift: 0.045, yaw: 1.0, pitch: 0.35, toe: 0.2, knee: 0.95 }, RF: { x: 0.02, z: 0.10, lift: 0.06, yaw: -0.8, pitch: 0.4, toe: 0.2, knee: -0.9 } });
/** Spun round and face first. */
export const PRONE = make({ ...OUT, x: 0.12, y: -0.842, z: -0.32, yaw: 2.55, pitch: 1.50, roll: 0.0, cpitch: -0.06, cyaw: 0.10, hyaw: 1.75, hpitch: 1.15, hroll: -0.30,
  L: ring(0.02, 0.085, -1.16, 1.4, { roll: 1.4 }), R: ring(-0.28, 0.085, -0.52, 1.4, { roll: 0.2 }),
  LF: { x: -0.33, z: 0.44, lift: 0.02, yaw: 2.4, pitch: 1.45, toe: 1.45, knee: 0.35 }, RF: { x: 0.02, z: 0.52, lift: 0.02, yaw: -2.75, pitch: 1.45, toe: 1.45, knee: 0.2 } });
/** The liver shot: knees, elbows, forehead on the canvas. */
export const FETAL = make({ lid: 1, wince: 1, jaw: 0.34, x: 0.0, y: -0.60, z: -0.26, yaw: -0.25, pitch: 1.02, roll: 0.10, cpitch: 0.62, croll: 0.05, hpitch: 2.0, hyaw: 0.1, hroll: 0.25,
  L: ring(0.20, 0.085, 0.24, 0.7, { roll: 0.6 }), R: ring(-0.02, 0.20, -0.06, 0.6, { roll: 0.4 }),
  LF: { x: 0.12, z: -0.62, lift: 0.02, yaw: 0.2, pitch: 1.5, toe: 1.35, knee: 0.15 }, RF: { x: 0.22, z: -0.58, lift: 0.02, yaw: 0.2, pitch: 1.5, toe: 1.35, knee: 0.35 } });

const mid = (s: Sketch, from = STANCE) => make(s, from);
export const FALLS: Key[][] = [
  // 0: straight back, stiff, like a door
  [k(0, HURT[1]), k(0.16, mid({ y: -0.04, z: -0.16, pitch: -0.22, cpitch: -0.16, hpitch: -0.75, lid: 1, jaw: 0.2, L: { x: 0.26, y: -0.05, z: 0.32, el: 0.7 }, R: { x: 0.26, y: -0.1, z: 0.25, el: 0.7 }, LF: { z: 0.2 }, RF: { pitch: 0, z: -0.2 } }, HURT[1]), 'io'),
    k(0.46, make({ ...OUT, x: 0.0, y: -0.36, z: -0.52, pitch: -0.82, yaw: -0.2, cpitch: -0.10, hpitch: -1.0, hyaw: 0.2,
      L: ring(0.46, 1.05, -0.42, 1.2), R: ring(-0.42, 0.95, -0.62, 1.2), LF: { x: 0.12, z: 0.24, lift: 0.10, yaw: 0.1, pitch: -0.45, toe: -0.45 }, RF: { x: 0.2, z: -0.12, yaw: 0.45, pitch: 0.0, knee: 0.3 } }), 'in'),
    k(0.66, make({ y: -0.845, z: -0.60, pitch: -1.46, hpitch: -1.10, hyaw: 0.25, hroll: 0.2, L: ring(0.60, 0.42, -0.98, 1.4), R: ring(-0.50, 0.50, -1.30, 1.4), LF: { z: 0.26, lift: 0.34, pitch: -1.1, toe: -1.1 }, RF: { lift: 0.05 } }, SUPINE), 'in'),
    k(0.80, make({ y: -0.815, pitch: -1.44, hpitch: -1.18, L: ring(0.63, 0.13, -1.02, 1.5), R: ring(-0.50, 0.17, -1.42, 1.5), LF: { lift: 0.24 } }, SUPINE), 'out'), k(1.02, SUPINE, 'in')],
  // 1: the legs go first
  [k(0, HURT[3]), k(0.24, mid({ y: -0.22, z: -0.10, pitch: 0.10, cpitch: 0.10, hpitch: 0.35, hroll: 0.2, lid: 1, jaw: 0.2, L: { x: 0.2, y: -0.30, z: 0.22, el: 0.3 }, R: { x: 0.2, y: -0.34, z: 0.15, el: 0.3 }, LF: { knee: 0.7 }, RF: { knee: 0.8, pitch: 0.6 } }, HURT[3]), 'io'),
    k(0.52, make({ ...OUT, x: 0.03, y: -0.66, z: -0.24, yaw: 0.0, pitch: 0.02, roll: 0.06, cpitch: 0.30, hpitch: 0.62, hroll: 0.3, L: ring(0.36, 0.42, -0.02, 0.4), R: ring(-0.32, 0.36, -0.20, 0.4),
      LF: { x: 0.26, z: 0.16, yaw: 0.7, pitch: 0.2, knee: 0.9 }, RF: { x: 0.10, z: 0.0, yaw: -0.4, pitch: 0.8, toe: 0.2, knee: -0.6 } }), 'in'),
    k(0.70, make({ y: -0.80, z: -0.32, pitch: -0.30, cpitch: 0.24, hpitch: 0.25, hyaw: -0.2, L: ring(0.42, 0.20, -0.30, 1.0), R: ring(-0.44, 0.24, -0.55, 1.0) }, HEAP), 'lin'),
    k(0.98, make({ hpitch: -0.95, L: ring(0.42, 0.13, -0.48, 1.4), R: ring(-0.52, 0.15, -0.84, 1.4) }, HEAP), 'in'), k(1.10, make({ pitch: -1.34, hpitch: -1.12 }, HEAP), 'out'), k(1.26, HEAP, 'in')],
  // 2: spun by the hook
  [k(0, HURT[2]), k(0.22, mid({ x: 0.12, y: -0.14, yaw: 0.65, cyaw: 0.45, croll: -0.28, hyaw: 1.6, hroll: -0.4, lid: 1, L: { x: 0.30, y: -0.05, z: 0.18, el: 0.8 }, R: { x: 0.05, y: -0.05, z: 0.40, el: 0.7 }, LF: { yaw: 0.3, pitch: 0.3 }, RF: { yaw: -0.4, pitch: 0.8 } }, HURT[2]), 'out'),
    k(0.52, make({ ...OUT, x: 0.16, y: -0.40, z: -0.14, yaw: 1.85, pitch: 0.62, cpitch: 0.22, hyaw: 1.9, hpitch: 0.7, hroll: -0.25, L: ring(0.40, 0.62, -0.62, 0.8), R: ring(-0.02, 0.60, -0.50, 0.8),
      LF: { x: -0.06, z: 0.24, yaw: 1.5, pitch: 0.7, toe: 0.2, knee: 0.3 }, RF: { x: 0.0, z: 0.22, yaw: -2.0, pitch: 0.9, toe: 0.3, knee: 0.2 } }), 'in'),
    k(0.74, make({ y: -0.78, pitch: 1.28, hpitch: 0.80, L: ring(0.06, 0.09, -1.06, 1.3), R: ring(-0.28, 0.09, -0.62, 1.2), LF: { lift: 0.14 }, RF: { lift: 0.10 } }, PRONE), 'in'),
    k(0.88, make({ y: -0.825, hpitch: 0.98 }, PRONE), 'out'), k(1.06, PRONE, 'in')],
  // 3: body. Holds it for a beat, then the legs refuse.
  [k(0, HURT[4]), k(0.42, mid({ y: -0.30, z: -0.10, pitch: 0.50, cpitch: 0.66, hpitch: 0.85, L: { x: 0.08, y: -0.22, z: 0.18 }, R: { x: 0.03, y: -0.30, z: 0.14 } }, HURT[4]), 'out'),
    k(0.78, make({ lid: 1, wince: 1, jaw: 0.4, x: 0, y: -0.49, z: -0.20, yaw: -0.3, pitch: 0.42, cpitch: 0.58, hpitch: 1.0, L: ring(0.12, 0.55, 0.12, 0.3), R: ring(-0.06, 0.52, 0.06, 0.3),
      LF: { x: 0.12, z: -0.56, lift: 0.01, yaw: 0.1, pitch: 1.35, toe: 0.7, knee: 0.1 }, RF: { x: 0.20, z: -0.52, lift: 0.01, yaw: 0.2, pitch: 1.4, toe: 0.7, knee: 0.3 } }), 'in'),
    k(1.12, make({ y: -0.585, pitch: 0.94, hpitch: 1.8, L: ring(0.20, 0.10, 0.22, 0.7) }, FETAL), 'in'), k(1.30, FETAL, 'out')],
];

/* ---------------------------------------------------------------- the count */
/** From his back: up on his hands. */
export const PROP = make({ x: 0.0, y: -0.825, z: -0.42, yaw: 0.05, pitch: -0.62, cpitch: 0.46, hpitch: 0.30, hroll: 0.16, jaw: 0.24, lid: 0.55, wince: 0.3,
  L: ring(0.34, 0.085, -0.62, 0.9, { roll: 1.2, up: 0.25 }), R: ring(-0.36, 0.085, -0.66, 0.9, { roll: 1.2, up: 0.25 }),
  LF: { x: 0.19, z: 0.10, yaw: 0.25, knee: 0.2 }, RF: { x: 0.22, z: -0.02, yaw: 0.3, knee: 0.3 } });
export const FOURS = make({ x: 0.0, y: -0.475, z: -0.36, yaw: 0.05, pitch: 1.12, cpitch: 0.24, hpitch: 1.25, hroll: 0.14, jaw: 0.28, lid: 0.55, wince: 0.25,
  L: ring(0.19, 0.085, 0.24, 0.35, { roll: 0.6, up: 0.1 }), R: ring(-0.21, 0.085, 0.14, 0.35, { roll: 0.6, up: 0.1 }),
  LF: { x: 0.12, z: -0.76, lift: 0.02, yaw: 0.05, pitch: 1.5, toe: 1.3, knee: 0.05 }, RF: { x: 0.15, z: -0.80, lift: 0.02, yaw: 0.05, pitch: 1.5, toe: 1.3, knee: 0.05 } });
export const KNEE = make({ x: -0.02, y: -0.435, z: -0.16, yaw: -0.12, pitch: 0.26, cpitch: 0.30, hpitch: 0.10, hyaw: 0.05, jaw: 0.20, lid: 0.35, wince: 0.15,
  L: { x: 0.13, y: -0.42, z: 0.30, el: 0.55, roll: 0.9 }, R: ring(-0.27, 0.10, 0.10, 0.4, { roll: 0.7 }),
  LF: { x: 0.12, z: 0.33, yaw: 0.0, knee: 0.08 }, RF: { x: 0.14, z: -0.52, lift: 0.0, yaw: 0.05, pitch: 1.15, toe: 0.15, knee: 0.10 } });

/* ---------------------------------------------------------------- everything around the fighting */
/** Hands low, watching. The man in the neutral corner, or before the bell. */
export const EASY = make({ x: 0, y: -0.022, z: -0.01, yaw: -0.12, pitch: 0.02, cpitch: 0.06, hpitch: 0.10, hyaw: 0.0,
  L: { x: 0.235, y: -0.515, z: 0.17, el: 0.42, roll: 0.4, up: 0.0 }, R: { x: 0.235, y: -0.52, z: 0.15, el: 0.42, roll: 0.4 },
  LF: { x: 0.135, z: 0.17, yaw: 0.10, knee: 0.1 }, RF: { x: 0.155, z: 0.04, yaw: 0.30, knee: 0.2 } });
export const ROPES = make({ z: -0.06, pitch: -0.06, cpitch: -0.02, hpitch: 0.02, L: { x: 0.70, y: -0.23, z: -0.24, el: 0.35, roll: 1.2 }, R: { x: 0.70, y: -0.25, z: -0.26, el: 0.35, roll: 1.2 } }, EASY);
export const VICTORY = make({ y: -0.005, pitch: -0.04, cpitch: -0.14, hpitch: -0.20, jaw: 0.26, wince: 0.15, L: { x: 0.30, y: 0.62, z: 0.06, el: 1.75, roll: 0.9, up: 0.62 }, R: { x: 0.30, y: 0.62, z: 0.05, el: 1.75, roll: 0.9, up: 0.62 } }, EASY);
export const BEATEN = make({ y: -0.035, pitch: 0.06, cpitch: 0.20, hpitch: 0.52, hroll: 0.08, lid: 0.45, L: { x: 0.18, y: -0.46, z: 0.12 }, R: { x: 0.18, y: -0.47, z: 0.10 } }, EASY);
/** On the stool. Seat height 0.46 m, stool centre 0.12 m behind the origin. */
export const STOOL = make({ x: 0, y: -0.392, z: -0.14, yaw: 0, pitch: -0.18, cpitch: 0.24, hpitch: 0.06, jaw: 0.20, lid: 0.25,
  L: { x: 0.215, y: -0.42, z: 0.34, el: 0.75, roll: 0.9 }, R: { x: 0.215, y: -0.42, z: 0.34, el: 0.75, roll: 0.9 },
  LF: { x: 0.235, z: 0.44, yaw: 0.22, knee: 0.35 }, RF: { x: 0.235, z: 0.42, yaw: 0.22, knee: 0.35 } });
