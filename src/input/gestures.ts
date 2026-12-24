import { IN, type InputMask } from '../sim';

/**
 * Thumbs to punches. Pure: time comes in as an argument, results go out through callbacks,
 * so every sloppy human trace can be replayed in a unit test.
 *
 * A touch is cut into strokes. A stroke ends where the thumb turns sharply or rests.
 * Each stroke may fire once, the moment its direction is certain, never on release.
 */

export type Role = 'punch' | 'guard';
export type Dir = 0 | 1 | 2 | 3; // right, up, left, down

export const G = {
  /** px from the turning point: enough at any speed / with a fast flick / for a follow-up without lifting. */
  far: 16, near: 10, again: 18,
  /** If the angle is close to a diagonal, wait for this much. */
  sure: 26,
  /** px per ms that counts as a flick. */
  flick: 0.55,
  /** Real taps lift within 60-100 ms and fire on the lift. This is for the ones who press: a dead still thumb is a jab after
   *  this long, one that is starting to creep gets longer. Any shorter and "press, think, swipe" becomes a jab nobody wanted. */
  jabHold: 100, jabDrift: 130, jabCreep: 180, dead: 2.6, still: 5,
  /** Straight after a punch, a guard touch might be the start of a slip. Wait this long before calling it a feint. */
  feintWait: 42, feintAsk: 380,
  /** A thumb that rests this long starts a fresh stroke. */
  rest: 95, restPx: 6,
  /** How far past the starting point a reverse stroke must go to be a punch and not just the thumb coming home. */
  overshoot: 12,
  /** Holding a phone sideways, the thumb reaches in from the edge: "up" drifts out towards that edge, "in" drifts up. Degrees. */
  bias: -12,
} as const;

const PUNCH_OF: Record<Dir, InputMask> = { 0: IN.HOOK, 1: IN.UPPER, 2: IN.CROSS, 3: IN.BODY };
const EVADE_OF: Record<Dir, InputMask> = { 0: IN.SLIP_R, 1: IN.PULL, 2: IN.SLIP_L, 3: IN.DUCK };
const UX = [1, 0, -1, 0], UY = [0, -1, 0, 1];
const opposite = (d: number) => (d + 2) & 3;

/** Nearest direction, and how many degrees inside its sector we are (0 = on the diagonal, 45 = dead centre). */
export function sector(dx: number, dy: number, bias: number): { dir: Dir; margin: number } {
  let a = (Math.atan2(-dy, dx) * 180) / Math.PI - bias;
  a = ((a % 360) + 360) % 360;
  const dir = (Math.round(a / 90) & 3) as Dir;
  const off = Math.abs(((a - dir * 90 + 540) % 360) - 180);
  return { dir, margin: 45 - off };
}

interface Track {
  role: Role; bias: number;
  x: number; y: number; t: number;
  t0: number;
  /** Start of the current stroke. */
  px: number; py: number; pt: number;
  /** Has this stroke already fired? */
  spent: boolean;
  /** Last fired direction and where that stroke began. -1 = nothing to come home from. */
  dir: -1 | Dir; ox: number; oy: number;
  /** A reverse stroke we are holding back because it may only be the thumb coming home. */
  homing: -1 | Dir;
  /** Rest detector. */
  rx: number; ry: number; rt: number;
  /** Recent path, newest last, nodes at least 4 px apart. */
  nx: number[]; ny: number[]; nt: number[];
  fired: boolean;
  guarding: boolean;
  far: number;
}

export interface GestureSink {
  /** An edge happened. (x0,y0)->(x,y) is the stroke that caused it, for the ink under the thumb. */
  fire(bit: InputMask, role: Role, x0: number, y0: number, x: number, y: number): void;
  guard(on: boolean): void;
}

export class Gestures {
  private tracks = new Map<number, Track>();
  private lastPunch = -1e9;
  private guarding = false;
  constructor(private sink: GestureSink) {}

  /** `thumb`: +1 right hand, -1 left hand, 0 mouse. */
  down(id: number, role: Role, x: number, y: number, t: number, thumb: -1 | 0 | 1): void {
    const k: Track = {
      role, bias: thumb * G.bias, x, y, t, t0: t, px: x, py: y, pt: t, spent: false, dir: -1, ox: x, oy: y, homing: -1,
      rx: x, ry: y, rt: t, nx: [x], ny: [y], nt: [t], fired: false, guarding: false, far: 0,
    };
    this.tracks.set(id, k);
    // Guard goes up on contact: a block must never be late. Except in the moment after a punch,
    // when the same touch could be a slip, and guessing wrong would pull the punch.
    if (role === 'guard' && t - this.lastPunch > G.feintAsk) { k.guarding = true; this.syncGuard(); }
  }

  move(id: number, x: number, y: number, t: number): void {
    const k = this.tracks.get(id);
    if (!k || (x === k.x && y === k.y)) return;
    this.rest(k, t);
    k.x = x; k.y = y; k.t = t;
    k.far = Math.max(k.far, Math.hypot(x - k.px, y - k.py));
    if (Math.hypot(x - k.rx, y - k.ry) >= G.restPx) { k.rx = x; k.ry = y; k.rt = t; }

    let speed = 0;
    if (Math.hypot(x - k.nx[k.nx.length - 1], y - k.ny[k.ny.length - 1]) >= 4) {
      this.turn(k, x, y);
      const m = k.nx.length - 1;
      speed = Math.hypot(x - k.nx[m], y - k.ny[m]) / Math.max(1, t - k.nt[m]);
      k.nx.push(x); k.ny.push(y); k.nt.push(t);
      if (k.nx.length > 6) { k.nx.shift(); k.ny.shift(); k.nt.shift(); }
    }
    if (k.spent) return;

    const dx = x - k.px, dy = y - k.py, len = Math.hypot(dx, dy);
    if (len < G.near) return;
    const { dir, margin } = sector(dx, dy, k.bias);
    const need = k.dir === -1 ? G.far : G.again;
    const certain = (len >= need && margin >= 8) || len >= G.sure || (k.dir === -1 && speed >= G.flick && margin >= 20);
    if (!certain) return;
    if (k.dir !== -1 && dir === opposite(k.dir)) {
      // Coming home, or the other punch? It is a punch once it goes past where the last one started.
      k.homing = dir;
      if ((x - k.ox) * UX[dir] + (y - k.oy) * UY[dir] < G.overshoot) return;
    }
    this.fire(k, dir);
  }

  up(id: number, x: number, y: number, t: number): void {
    const k = this.tracks.get(id);
    if (!k) return;
    this.move(id, x, y, t);
    this.tracks.delete(id);
    if (!k.spent) {
      const dx = k.x - k.px, dy = k.y - k.py, len = Math.hypot(dx, dy), v = len / Math.max(1, t - k.pt);
      if (k.homing !== -1) {
        // Nobody brings the thumb home and then lifts it at speed. That was a punch.
        if (len >= G.again && v >= 0.3) this.fire(k, k.homing);
      } else if (!k.fired) {
        if (len >= G.near && v >= 0.1) this.fire(k, sector(dx, dy, k.bias).dir);
        else if (k.role === 'punch') this.jab(k);
        // A quick tap on the guard side is one tick of guard, which is all a feint needs.
        else if (!k.guarding) { this.guarding = true; this.sink.guard(true); }
      }
    }
    this.syncGuard();
  }

  /** The system took the touch away (back gesture, notification shade). Nothing happened. */
  cancel(id: number): void {
    if (this.tracks.delete(id)) this.syncGuard();
  }

  /** Time passes even when thumbs do not move. */
  tick(t: number): void {
    for (const k of this.tracks.values()) {
      this.rest(k, t);
      const age = t - k.t0;
      if (k.role === 'punch') {
        if (!k.fired && ((age >= G.jabHold && k.far < G.dead) || (age >= G.jabDrift && k.far < G.still) || (age >= G.jabCreep && k.far < G.near))) this.jab(k);
      } else if (!k.guarding) {
        const settled = k.fired ? k.dir === -1 : (age >= G.feintWait && k.far < G.still) || age >= G.jabCreep;
        if (settled) { k.guarding = true; this.syncGuard(); }
      }
    }
  }

  clear(): void {
    this.tracks.clear();
    this.lastPunch = -1e9;
    this.syncGuard();
  }

  get active(): number { return this.tracks.size; }

  private jab(k: Track): void {
    k.fired = true;
    this.lastPunch = k.t;
    this.sink.fire(IN.JAB, 'punch', k.x, k.y, k.x, k.y);
  }

  private fire(k: Track, dir: Dir): void {
    k.spent = true; k.fired = true; k.homing = -1;
    k.dir = dir; k.ox = k.px; k.oy = k.py;
    if (k.role === 'guard') { k.guarding = false; this.syncGuard(); } else this.lastPunch = k.t;
    this.sink.fire((k.role === 'punch' ? PUNCH_OF : EVADE_OF)[dir], k.role, k.px, k.py, k.x, k.y);
  }

  /** A sharp change of heading starts a new stroke at the corner. A gentle arc does not. */
  private turn(k: Track, x: number, y: number): void {
    const { nx, ny, nt } = k, n = nx.length;
    if (n < 2) return;
    const hx = x - nx[n - 1], hy = y - ny[n - 1], h = Math.hypot(hx, hy);
    for (let b = n - 1; b >= Math.max(1, n - 3); b--) {
      const gx = nx[b] - nx[b - 1], gy = ny[b] - ny[b - 1], g = Math.hypot(gx, gy);
      if ((hx * gx + hy * gy) / (h * g) < 0.45) {
        k.px = nx[n - 1]; k.py = ny[n - 1]; k.pt = nt[n - 1];
        k.spent = false; k.homing = -1;
        k.nx = [k.px]; k.ny = [k.py]; k.nt = [k.pt];
        return;
      }
    }
  }

  private rest(k: Track, t: number): void {
    if (t - k.rt < G.rest) return;
    if (!k.spent && k.dir === -1 && !k.fired && !k.guarding) return; // still deciding what this touch is
    k.px = k.x; k.py = k.y; k.pt = t; k.rx = k.x; k.ry = k.y; k.rt = t;
    k.nx = [k.x]; k.ny = [k.y]; k.nt = [t];
    k.spent = false; k.dir = -1; k.homing = -1;
  }

  private syncGuard(): void {
    let on = false;
    for (const k of this.tracks.values()) if (k.guarding) on = true;
    if (on !== this.guarding) { this.guarding = on; this.sink.guard(on); }
  }
}
