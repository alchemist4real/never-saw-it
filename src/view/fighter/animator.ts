/** SimState in, pose out. Curves are exact functions of sim time; what is left over from the last state decays as a spring. */
import { Vector3 } from 'three';
import { Act, Phase, Verdict, DEFENCE, isTired, type FighterState, type Punch, type SimState } from '../../sim';
import {
  BEATEN, BLOCK, BROKEN, DUCK_LOW, EASY, FALLS, FOURS, HURT, KNEE, PROP, PULL_BACK, READ, ROPES, SHELL, SLIP_LEFT, SLIP_RIGHT, STANCE, STOOL, THROW, VICTORY,
  mix, sample, type Key,
} from './poses';
import { DIM, F, H, P, type Pose } from './solver';

const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const sm = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const LEAD_HAND = (p: Punch) => p === 0 || p === 2 || p === 4;

/** Centre-line numbers that change sign in a mirror. */
const LATERAL = [P.x, P.yaw, P.roll, P.cyaw, P.croll, P.hyaw, P.hroll, P.headX];
function reflect(a: Pose): Pose {
  const o = a.slice();
  for (const i of LATERAL) o[i] = -a[i];
  for (let i = 0; i < 12; i++) { o[P.L + i] = a[P.R + i]; o[P.R + i] = a[P.L + i]; }
  for (let i = 0; i < 7; i++) { o[P.LF + i] = a[P.RF + i]; o[P.RF + i] = a[P.LF + i]; }
  o[P.L + H.wx] = -a[P.R + H.wx]; o[P.R + H.wx] = -a[P.L + H.wx];
  return o;
}
const FALLS_R: Key[][] = FALLS.map((ks) => ks.map((k) => ({ ...k, p: reflect(k.p) })));

export interface Target { chin: Vector3; home: Vector3; ribs: Vector3 }

/** Where the middle of the glove should be when `p` lands. Everything in the thrower's orthodox space. */
export function markFor(p: Punch, chin: Vector3, ribs: Vector3, out: Vector3): Vector3 {
  if (p <= 1) return out.set(chin.x, chin.y + 0.012, chin.z - 0.062);
  if (p === 2) return out.set(chin.x + 0.078, chin.y + 0.018, chin.z - 0.030);
  if (p === 3) return out.set(chin.x - 0.012, chin.y - 0.072, chin.z - 0.034);
  return out.set(Math.max(0.09, Math.abs(ribs.x)) + 0.055, ribs.y, ribs.z - 0.045);
}

/** The bare throw, u in 0..1. Shared with the phantom so belief and fact are the same arm. */
export function throwPose(out: Pose, p: Punch, u: number, mark: Vector3): Pose {
  sample(out, THROW[p], u);
  const o = LEAD_HAND(p) ? P.L : P.R, m = LEAD_HAND(p) ? 1 : -1, w = out[o + H.w];
  // The mark is approached on an arc, not a wire.
  const arc = Math.sin(Math.PI * w);
  out[o + H.wx] = mark.x + (p === 2 ? 0.085 * arc : p === 4 ? 0.07 * arc : 0.012 * m * arc);
  out[o + H.wy] = mark.y + (p === 3 ? -0.07 * arc : p === 4 ? -0.015 * arc : 0);
  out[o + H.wz] = mark.z;
  return out;
}

export class Animator {
  readonly out: Pose = STANCE.slice();
  private readonly tgt: Pose = STANCE.slice(); private readonly tmp: Pose = STANCE.slice();
  private readonly off: Pose = new Float32Array(DIM); private readonly ov: Pose = new Float32Array(DIM);
  private readonly last: Pose = STANCE.slice(); private readonly vel: Pose = new Float32Array(DIM);
  private key = -1; private lam = 12; private fresh = true;
  readonly mark = new Vector3(); private readonly want = new Vector3(); private readonly push = new Vector3();
  /** Is the glove meant to be on something this frame, and which hand. */
  reaching: 0 | 1 | -1 = -1; reachK = 0;
  private t: number; private prog = 0; private blinkT: number; private blink = 0;
  damage = 0; wet = 0.35; effort = 0;
  private ph = 0; private vx = 0; private vz = 0;
  private wasDown = false; private fallKind = 0; private fallFlip = false;

  constructor(private readonly sgn: 1 | -1, seed: number) { this.t = seed * 7.31; this.blinkT = 1 + seed; }

  /** Ground speed in the fighter's own orthodox frame: feet shuffle to match. */
  walk(vx: number, vz: number, dt: number): void { const k = Math.min(1, dt * 10); this.vx += (vx - this.vx) * k; this.vz += (vz - this.vz) * k; }

  update(f: FighterState, opp: FighterState, s: SimState, alpha: number, dt: number, tg: Target): void {
    const p = this.tgt, a = s.freeze > 0 ? 0 : alpha, t = f.t + a;
    const mine = s.f[0] === f || s.f[1] === opp ? 0 : 1;
    this.t += dt; this.reaching = -1; this.reachK = 0;
    let key = f.act * 100 + s.phase * 10000, lam = 11, life = 1, guardy = 1;
    const oppHand = LEAD_HAND(opp.punch) ? 1 : -1; // his left is +x to him, so it travels toward my left
    const dir = oppHand * (opp.body.southpaw ? -1 : 1) * this.sgn;

    if (s.phase === Phase.CORNER) { p.set(STOOL); lam = 4.5; life = 2.4; guardy = 0; key += 1; }
    else if (f.act === Act.DOWN || (s.phase === Phase.COUNT && s.count?.side === mine)) { this.down(p, s, a, dt, dir, opp); lam = 13; life = 0.6; guardy = 0; key = 77; }
    else if (s.phase === Phase.INTRO) {
      const w = sm(78, 128, s.pt + a); mix(p, EASY, STANCE, w); guardy = w; lam = 7; key = 5;
      if (w < 1) { const r = Math.sin(this.t * 3.1); p[P.hroll] += 0.10 * r * (1 - w); p[P.L + H.up] += 0.10 * (1 - w) * Math.max(0, r); p[P.R + H.up] += 0.10 * (1 - w) * Math.max(0, -r); }
    } else if (f.act === Act.CINEMATIC) {
      guardy = 0;
      if (s.phase === Phase.OVER) {
        const won = s.winner === mine; p.set(won ? VICTORY : BEATEN); lam = won ? 5.5 : 4; key += won ? 2 : 3; life = won ? 1.8 : 1.6;
        if (won) { const b = Math.sin(this.t * 2.3); p[P.L + H.y] += 0.05 * b; p[P.R + H.y] -= 0.04 * b; p[P.hyaw] = 0.35 * Math.sin(this.t * 0.8); p[P.y] += 0.012 * Math.abs(Math.sin(this.t * 4.6)); }
      } else if (s.phase === Phase.COUNT) { p.set(ROPES); lam = 3.4; key += 4; life = 1.9; p[P.hyaw] = 0.12 * Math.sin(this.t * 0.6); }
      else if (f.invuln > 0) { // rising from the count
        const u = clamp(t / 55); mix(p, KNEE, STANCE, sm(0.05, 0.92, u)); const w = Math.sin(u * Math.PI);
        p[P.x] += 0.05 * Math.sin(u * 9) * w; p[P.croll] += 0.10 * Math.sin(u * 9 + 0.5) * w; p[P.hpitch] += 0.18 * w; p[P.pitch] += 0.18 * w; p[P.lid] += 0.4 * w; lam = 9; key += 5;
      } else { mix(p, ROPES, STANCE, sm(10, 50, t)); guardy = 0.5; lam = 5; key += 6; }
    } else switch (f.act) {
      case Act.WINDUP: case Act.RECOVER: case Act.FEINT: { this.punch(p, f, opp, t, dt, tg); lam = f.act === Act.WINDUP ? Math.max(26, 420 / f.dur) : f.act === Act.FEINT ? 17 : 16; key += f.nThrown * 1000003 + (f.act === Act.FEINT ? 1 : 0); if (f.act === Act.RECOVER) key -= (Act.RECOVER - Act.WINDUP) * 100; life = 0.35; guardy = 0.35; break; }
      case Act.EVADE: {
        // `evade` left is his left. In orthodox space a southpaw's left is the other way.
        const e = f.evade, q = e === 2 ? DUCK_LOW : e === 3 ? PULL_BACK : (e === 0) === (this.sgn > 0) ? SLIP_LEFT : SLIP_RIGHT;
        const w = 1 - sm(15, 25, t); mix(p, STANCE, q, w * (0.35 + 0.65 * sm(-2, 4, t)) * 1.04); lam = 25; key += e + 1; life = 0.3; guardy = 0.3; break;
      }
      case Act.REFLEX: {
        const q = (f.verdict === Verdict.READ ? READ : BLOCK)[f.reflexPunch], hit = f.dur - 6;
        // He knows before it lands: moves in the second half, unhurried, and is home again as the arm goes back.
        const w = sm(hit * 0.18, hit * 0.86, t) * (1 - 0.8 * sm(hit + 1, hit + 14, t)); mix(p, STANCE, q, w); lam = 15; key += 1 + f.reflexPunch + f.verdict * 5; life = 0.4; guardy = 0.3; break;
      }
      case Act.STUN: this.stun(p, f, opp, t, dir); lam = 46; key += 1 + opp.nThrown * 7; life = 0.3; guardy = 0; break;
      case Act.GUARD: p.set(SHELL); lam = 21; life = 0.5; guardy = 0; break;
      default: p.set(STANCE); lam = f.sinceHit < 30 ? 9 : 12;
    }
    // A blow on the arms still has to go somewhere.
    if (f.sinceHit < 14 && (f.act === Act.GUARD || f.act === Act.REFLEX || f.act === Act.IDLE) && s.phase === Phase.FIGHT) {
      const j = Math.exp(-(f.sinceHit + a) * 0.26) * (opp.punch === 0 ? 0.5 : 1);
      p[P.z] -= 0.055 * j; p[P.cpitch] -= 0.10 * j; p[P.x] += 0.03 * j * dir * (opp.punch === 2 ? 1.6 : 0.5); p[P.croll] -= 0.10 * j * dir * (opp.punch === 2 ? 1 : 0.2); p[P.hpitch] += 0.10 * j; p[P.wince] += 0.6 * j; p[P.L + H.z] -= 0.05 * j; p[P.R + H.z] -= 0.04 * j;
    }
    this.condition(p, f, s, life, guardy, dt);
    this.settle(key, lam, dt);
    this.wasDown = f.act === Act.DOWN;
  }

  /* ------------------------------------------------ */
  private punch(p: Pose, f: FighterState, opp: FighterState, t: number, dt: number, tg: Target): void {
    const n = f.punch, dodged = (opp.act === Act.EVADE && DEFENCE[opp.evade][n] === 'E') || (opp.act === Act.REFLEX && opp.verdict === Verdict.READ && !f.wrongWay) || opp.act === Act.DOWN;
    const onArms = opp.act === Act.GUARD || (opp.act === Act.REFLEX && opp.verdict === Verdict.HALF && !f.wrongWay);
    const chin = dodged || onArms ? tg.home : tg.chin;
    const h = LEAD_HAND(n) ? P.L : P.R, hi: 0 | 1 = LEAD_HAND(n) ? 0 : 1;
    if (f.act === Act.WINDUP) {
      markFor(n, chin, tg.ribs, this.want);
      if (onArms) { this.want.z -= n === 2 ? 0.02 : 0.075; if (n === 2) this.want.x += 0.075; if (n === 4) this.want.x += 0.03; }
      const u = clamp(t / f.dur);
      if (t < 1.5 && f.t <= 1) this.mark.copy(this.want); else this.mark.lerp(this.want, 1 - Math.exp(-dt * (10 + 40 * u * u)));
      throwPose(p, n, u, this.mark);
      this.reaching = hi; this.reachK = sm(0.55, 1, u);
      this.effort = 0.35 + 0.5 * u;
      return;
    }
    if (f.act === Act.FEINT) {
      // The start of the punch, then the shoulder twitches and takes it back.
      const u = clamp(t / f.dur), lie = (n > 1 ? 0.44 : 0.52) * (1 - sm(0.15, 1, u));
      throwPose(p, n, lie, this.mark); p[h + H.fwd] += 0.26 * Math.sin(Math.PI * Math.min(1, u * 1.15)); p[h + H.up] += 0.10 * (1 - u); p[P.hpitch] -= 0.05 * (1 - u);
      return;
    }
    // RECOVER: through the target, then home.
    const landed = opp.sinceHit <= f.t + 1, v = clamp(t / f.dur), through = landed ? 0.055 : 0.13;
    const go = 1 - (1 - clamp(t / (landed ? 3 : 4.5))) ** 2, back = sm(landed ? 0.14 : 0.24, 0.94, v);
    throwPose(p, n, 1, this.mark);
    const m = LEAD_HAND(n) ? 1 : -1;
    if (n <= 1) this.push.set(-0.10 * m, landed ? -0.02 : -0.05, 1); else if (n === 2) this.push.set(-2.2, -0.12, 0.25); else if (n === 3) this.push.set(0.15, 2.2, 0.15); else this.push.set(-1.3, 0.3, 0.7);
    p[h + H.wx] += this.push.x * through * go; p[h + H.wy] += this.push.y * through * go; p[h + H.wz] += this.push.z * through * go;
    if (n === 2) { p[P.yaw] -= 0.16 * go; p[P.cyaw] -= 0.10 * go; } else if (n === 1) { p[P.cyaw] += 0.10 * go; } else if (n === 3) { p[P.cpitch] -= 0.08 * go; p[P.y] += 0.02 * go; }
    if (!landed) { p[P.z] += 0.05 * go; p[P.pitch] += 0.08 * go; p[P.hpitch] -= 0.10 * go; }
    this.reaching = hi; this.reachK = 1 - sm(0, 0.35, back);
    this.effort = 0.8 * (1 - v);
    if (back > 0) { this.tmp.set(p); mix(p, this.tmp, STANCE, back); }
  }

  private stun(p: Pose, f: FighterState, opp: FighterState, t: number, dir: number): void {
    if (f.dur >= 44) { const w = 1 - sm(24, 44, t); mix(p, STANCE, BROKEN, w); return; }
    const q = HURT[opp.punch], amp = clamp(0.42 + (f.dur - 9) / 24, 0.42, 1.12);
    // Already half gone at the instant of contact: that is the frame the flashbulb gets.
    const e = (0.5 + 0.5 * (1 - (1 - clamp(t / 3)) ** 2)) * (1 - sm(0.32, 1, t / f.dur)) * amp;
    for (let i = 0; i < DIM; i++) p[i] = STANCE[i] + (q[i] - STANCE[i]) * e;
    if (dir < 0) for (const i of LATERAL) p[i] = STANCE[i] - (q[i] - STANCE[i]) * e;
    const ring = Math.sin(t * 0.85) * Math.exp(-t * 0.12) * amp;
    p[P.hroll] += 0.10 * ring * dir; p[P.hpitch] += 0.08 * ring;
  }

  private down(p: Pose, s: SimState, a: number, dt: number, dir: number, opp: FighterState): void {
    const kd = s.lastKd, sec = kd ? Math.max(0, (s.tick + (s.phase === Phase.OVER || s.phase === Phase.COUNT ? a : 0) - kd.tick - 14) / 60) : 9;
    if (!this.wasDown) {
      const n = kd?.punch ?? opp.punch, odd = ((kd?.tick ?? 0) >> 1) % 3;
      this.fallKind = n === 4 ? 3 : n === 2 ? (odd === 0 ? 1 : 2) : n === 3 ? (odd === 0 ? 0 : 1) : odd === 2 ? 1 : 0;
      this.fallFlip = dir < 0; this.prog = 0;
    }
    const keys = (this.fallFlip ? FALLS_R : FALLS)[this.fallKind];
    sample(p, keys, sec);
    const c = s.count;
    let g = 0;
    if (c && s.phase === Phase.COUNT) {
      g = c.seq.length ? c.pos / c.seq.length : 0;
      if (sec > 1.6) g = Math.max(g, 0.10 + 0.05 * Math.sin(this.t * 1.7)); // he is trying
    }
    this.prog += (g - this.prog) * (1 - Math.exp(-dt * (g > this.prog ? 4.2 : 1.6)));
    const q = this.prog;
    if (q > 0.002) {
      const over = this.fallKind >= 2 ? FOURS : PROP, tm = this.tmp; tm.set(p);
      if (q < 0.5) mix(p, tm, over, sm(0, 1, q / 0.5)); else mix(p, over, KNEE, sm(0, 1, (q - 0.5) / 0.5));
      const w = Math.sin(this.t * 5.2) * q; p[P.croll] += 0.05 * w; p[P.x] += 0.012 * w; p[P.hroll] += 0.08 * Math.sin(this.t * 1.9);
    }
  }

  /** Breath, bounce, fatigue, legs, face: what makes a held pose a man. */
  private condition(p: Pose, f: FighterState, s: SimState, life: number, guardy: number, dt: number): void {
    const t = this.t, tired = clamp(1 - f.gas / 45), hurt = clamp((38 - f.chin) / 34) * (s.phase === Phase.FIGHT ? 1 : 0), spent = isTired(f) ? 1 : 0;
    const br = Math.sin(t * (2.2 + 2.6 * tired)) * (0.45 + 1.1 * tired) * Math.min(1.8, life + 0.35);
    p[P.cpitch] -= 0.022 * br; p[P.L + H.up] += 0.030 * br; p[P.R + H.up] += 0.030 * br; p[P.y] += 0.003 * br;
    const g = guardy * life;
    if (g > 0) {
      const b = t * 5.1, bounce = (1 - 0.75 * tired) * (1 - 0.6 * hurt) * g;
      p[P.y] += 0.011 * Math.sin(b) * bounce; p[P.x] += 0.016 * Math.sin(t * 1.27) * g; p[P.z] += 0.012 * Math.sin(b * 0.5 + 1) * bounce;
      p[P.RF + F.pitch] += 0.10 * Math.sin(b) * bounce; p[P.croll] += 0.03 * Math.sin(t * 1.27 + 0.6) * g; p[P.hroll] -= 0.02 * Math.sin(t * 1.27) * g; p[P.hyaw] += 0.03 * Math.sin(t * 0.9) * g;
      p[P.L + H.y] += (0.012 * Math.sin(b + 0.9) + 0.012 * Math.sin(t * 2.3)) * g; p[P.L + H.z] += 0.018 * Math.sin(t * 2.9) * g; p[P.L + H.x] += 0.010 * Math.sin(t * 1.9) * g; p[P.R + H.y] += 0.009 * Math.sin(b + 1.6) * g;
      // Tired hands come down; that is how you know.
      const d = Math.max(tired * 0.75, spent) * guardy;
      p[P.L + H.y] -= 0.10 * d; p[P.L + H.z] -= 0.05 * d; p[P.R + H.y] -= 0.065 * d; p[P.cpitch] += 0.10 * d; p[P.y] -= 0.02 * d; p[P.hpitch] -= 0.05 * d; p[P.RF + F.pitch] -= 0.25 * d;
    }
    if (hurt > 0 && f.act !== Act.DOWN) {
      const w = hurt * (0.5 + 0.5 * life), a = Math.sin(t * 3.3), b = Math.sin(t * 5.7 + 1);
      p[P.x] += 0.035 * a * w; p[P.y] -= (0.025 + 0.03 * Math.max(0, b)) * w; p[P.LF + F.knee] -= 0.40 * Math.max(0, b) * w; p[P.RF + F.knee] += 0.35 * Math.max(0, -b) * w; p[P.croll] -= 0.07 * a * w; p[P.hroll] += 0.08 * Math.sin(t * 2.1) * w; p[P.lid] += 0.25 * w;
    }
    // Feet follow the floor.
    const sp = Math.hypot(this.vx, this.vz);
    if (sp > 0.03 && f.act !== Act.DOWN) {
      const k = Math.min(1, sp / 0.35); this.ph += dt * (1.6 + 2.6 * sp);
      const c = Math.sin(this.ph * 6.283), sX = (this.vx / sp) * 0.055 * k, sZ = (this.vz / sp) * 0.055 * k;
      p[P.LF + F.lift] += 0.028 * k * Math.max(0, c); p[P.RF + F.lift] += 0.028 * k * Math.max(0, -c);
      const q = Math.cos(this.ph * 6.283); p[P.LF + F.x] -= sX * q; p[P.LF + F.z] -= sZ * q; p[P.RF + F.x] -= sX * q; p[P.RF + F.z] += sZ * q;
    }
    // Face
    this.blinkT -= dt; if (this.blinkT < 0) { this.blinkT = 1.4 + 3.2 * Math.abs(Math.sin(t * 12.9898)); this.blink = 1; }
    this.blink = Math.max(0, this.blink - dt * 7.5);
    p[P.jaw] += 0.035 + 0.10 * tired + 0.05 * Math.max(0, br) * tired; p[P.wince] += this.effort * 0.35; this.effort *= Math.exp(-dt * 8);
    p[P.lid] = Math.max(p[P.lid] + 0.26 + 0.10 * tired, Math.sin(this.blink * Math.PI) * 1.05);
    p[P.gx] = 0.05 * Math.sin(t * 0.7) - 0.25 * p[P.hyaw] * guardy; p[P.gy] = -0.18 * Math.min(0.6, Math.max(-0.4, p[P.hpitch])) * -1.4;
    const dmg = clamp((100 - f.chinCap) / 62 + f.kds * 0.16); this.damage += (dmg - this.damage) * Math.min(1, dt * 1.2);
    const wet = clamp(0.36 + 0.16 * (s.round - 1) + 0.24 * (1 - s.clock / (s.roundTicks || 1)) + 0.25 * tired); this.wet += (wet - this.wet) * Math.min(1, dt * 0.6);
  }

  private settle(key: number, lam: number, dt: number): void {
    const { tgt, off, ov, out, last, vel } = this;
    if (this.fresh) { this.fresh = false; this.key = key; this.lam = lam; out.set(tgt); last.set(tgt); return; }
    if (key !== this.key) {
      this.key = key; this.lam = lam;
      for (let i = 0; i < DIM; i++) { off[i] = out[i] - tgt[i]; ov[i] = clamp(vel[i], -9, 9) * 0.55; }
    } else this.lam += (lam - this.lam) * Math.min(1, dt * 12);
    const L = this.lam, e = Math.exp(-L * dt), inv = dt > 1e-4 ? 1 / dt : 0;
    for (let i = 0; i < DIM; i++) {
      const c = ov[i] + L * off[i];
      off[i] = (off[i] + c * dt) * e; ov[i] = (ov[i] - L * c * dt) * e;
      out[i] = tgt[i] + off[i];
      if (inv > 0) vel[i] += ((out[i] - last[i]) * inv - vel[i]) * 0.5;
      last[i] = out[i];
    }
  }
  /** After a long cut there is nothing to blend from. */
  cut(): void { this.fresh = true; }
}
