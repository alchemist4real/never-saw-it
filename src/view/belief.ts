/**
 * The only colour in the world. For each man: the arm the OTHER man is sure he is about to throw,
 * drawn in the other man's ink. When the real punch and the belief agree the two arms coincide.
 * When they do not, the belief burns.
 */
import { Vector3, type Object3D } from 'three';
import { Act, Phase, beliefAbout, topOf, type FighterState, type Punch, type Side, type SimEvent, type SimState } from '../sim';
import type { FighterRig, Phantom } from './fighter';
import { BLUE, RED, type Effects } from './effects';

export const INK: [number, number] = [0xff2b1c, 0x1f5bff];
const LOOP = 1.2;
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const sm = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Probability to ink. Nothing under a quarter, plain at a half, close to solid at .8. */
export const inkOf = (p: number): number => (p < 0.22 ? 0 : 0.62 * sm(0.22, 0.52, p) + 0.38 * sm(0.5, 0.85, p));

interface Track {
  main: Phantom; echo: Phantom[];
  punch: Punch; p: number; str: number; loop: number;
  mode: 'loop' | 'live' | 'tear' | 'lock' | 'rest'; t: number; phase: number;
}

export class Belief {
  private readonly tr: [Track, Track];
  private readonly out = [0, 0, 0, 0, 0];
  private readonly at = new Vector3();
  private readonly dir = new Vector3();
  private tick = -1;
  /** What each track believes right now, for the replay buffer. */
  readonly top: [Punch, Punch] = [0, 0];
  readonly topP: [number, number] = [0, 0];
  /** Burn progress of the red and blue ink plates. */
  tear: [number, number] = [0, 0];

  constructor(private readonly rigs: [FighterRig, FighterRig], make: (rig: FighterRig, color: number) => Phantom, echoes: number, private readonly fx: Effects) {
    const mk = (a: Side): Track => {
      const p = () => { const x = make(rigs[a], INK[a === 0 ? 1 : 0]); this.order(x.object); rigs[a].object.add(x.object); return x; };
      return { main: p(), echo: Array.from({ length: echoes }, p), punch: 0, p: 0, str: 0, loop: 0, mode: 'loop', t: 0, phase: 0 };
    };
    this.tr = [mk(0), mk(1)];
  }
  private order(o: Object3D): void { o.traverse((c) => { c.renderOrder = 7; c.castShadow = false; c.receiveShadow = false; }); }

  reset(): void { this.tick = -1; this.tear[0] = this.tear[1] = 0; for (const t of this.tr) { t.str = 0; t.mode = 'loop'; t.loop = 0; t.p = 0; } }

  onEvent(e: SimEvent): void {
    if (e.k !== 'hit' && e.k !== 'miss' && e.k !== 'feint') return;
    const T = this.tr[e.side], ink = e.side === 0 ? 1 : 0;
    if (e.k === 'hit') {
      if (e.top !== e.punch && e.topP >= 0.36 && e.result !== 'block') this.break(e.side, e.top, e.topP);
      else if (e.top === e.punch && e.topP >= 0.36) { T.mode = 'lock'; T.t = 0; T.phase = 1; T.punch = e.punch; T.str = Math.max(T.str, inkOf(e.topP)); }
      else { T.mode = 'rest'; T.t = 0; }
    } else if (e.k === 'miss' && e.how === 'read') { T.mode = 'lock'; T.t = 0; T.phase = 1; T.punch = e.punch; T.str = 1; }
    else if (e.k === 'miss') { T.mode = 'rest'; T.t = 0; }
    void ink;
  }

  /** The belief of `side`'s opponent was wrong and it cost him. */
  break(side: Side, top: Punch, p: number): void {
    const T = this.tr[side], ink = side === 0 ? 1 : 0;
    T.mode = 'tear'; T.t = 0; T.punch = top; T.phase = Math.max(0.82, T.phase); T.str = Math.max(0.75, inkOf(p)); T.p = p;
    this.rigs[side === 0 ? 1 : 0].headWorld(this.at); this.rigs[side].object.getWorldPosition(this.dir);
    const dx = this.at.x - this.dir.x, dz = this.at.z - this.dir.z, l = Math.hypot(dx, dz) || 1;
    this.at.x -= (dx / l) * 0.16; this.at.z -= (dz / l) * 0.16; if (top === 4) this.at.y -= 0.42;
    this.fx.shards(this.at, dx / l, 0, dz / l, ink === 0 ? RED : BLUE, clamp(p));
  }

  /**
   * gain[a]: how loudly to print the belief about fighter a (0 hides).
   */
  update(s: SimState, alpha: number, dt: number, gain: [number, number]): void {
    const fresh = s.tick !== this.tick; this.tick = s.tick;
    this.tear[0] = this.tear[1] = 0;
    for (const a of [0, 1] as const) {
      const T = this.tr[a], f = s.f[a], r = s.f[a === 0 ? 1 : 0];
      if (fresh) { beliefAbout(r, f, this.out); this.top[a] = topOf(this.out); this.topP[a] = this.out[this.top[a]]; }
      this.track(T, a, s, f, r, alpha, dt, this.top[a], this.topP[a]);
      this.draw(T, gain[a], a);
    }
  }

  private track(T: Track, a: Side, s: SimState, f: FighterState, r: FighterState, alpha: number, dt: number, top: Punch, p: number): void {
    T.t += dt;
    const ink = a === 0 ? 1 : 0;
    if (T.mode === 'tear') {
      const D = 0.46; this.tear[ink] = clamp(0.06 + (T.t / D) * 1.25, 0.001, 1.4); T.phase = Math.min(1, T.phase + dt * 1.5);
      if (T.t > D) { T.mode = 'rest'; T.t = 0; T.str = 0; this.tear[ink] = 0; }
      return;
    }
    if (T.mode === 'lock') { T.phase = 1; T.str *= Math.exp(-dt * (T.t < 0.1 ? 0 : 9)); if (T.t > 0.34) { T.mode = 'rest'; T.t = 0; } return; }
    if (s.phase !== Phase.FIGHT) { T.str *= Math.exp(-dt * 12); T.mode = 'loop'; T.loop = 0; return; }
    if (f.act === Act.WINDUP) {
      // The belief moves with the real arm. Same clock: if he is right, they are one arm.
      if (T.mode !== 'live') { T.mode = 'live'; T.t = 0; }
      if (T.punch !== f.punchTop) { T.punch = f.punchTop; T.str *= 0.4; }
      T.p = f.punchTopP; T.phase = clamp((f.t + (s.freeze ? 0 : alpha)) / f.dur);
      T.str += (inkOf(f.punchTopP) * 1.1 - T.str) * Math.min(1, dt * 26);
      return;
    }
    if (T.mode === 'live') { T.mode = 'rest'; T.t = 0; }
    if (T.mode === 'rest') { T.str *= Math.exp(-dt * 16); if (T.t > 0.12) { T.mode = 'loop'; T.loop = 0; } return; }
    // Idle: he is rehearsing what he thinks he knows.
    T.loop += dt / LOOP;
    const swap = top !== T.punch;
    if (swap) { T.str *= Math.exp(-dt * 20); if (T.str < 0.03) { T.punch = top; T.loop = 0; } }
    if (T.loop >= 1) T.loop -= 1;
    const l = T.loop, reach = clamp(l / 0.56), fade = sm(0, 0.1, l) * (1 - sm(0.76, 0.97, l));
    T.phase = reach;
    // While he is hurt or busy he cannot act on what he knows. The ink says so.
    const blind = r.act === Act.STUN || r.act === Act.WINDUP || r.act === Act.RECOVER ? 0.5 : 1;
    if (!swap) { T.p = p; T.str += (inkOf(p) * fade * blind - T.str) * Math.min(1, dt * 18); }
  }

  /** Drive a track by hand (the replay). */
  pose(a: Side, punch: Punch, phase: number, str: number, gain = 1): void { const T = this.tr[a]; T.punch = punch; T.phase = phase; T.str = str; this.draw(T, gain, a); }
  burn(ink: 0 | 1, k: number): void { this.tear[ink] = k; }

  private draw(T: Track, gain: number, _a: Side): void {
    const s = clamp(T.str * gain);
    T.main.set(T.punch, T.phase, s);
    // Certainty shows as persistence: the surer he is, the longer the arm hangs in his mind's eye.
    const sure = sm(0.45, 0.85, T.p);
    for (let i = 0; i < T.echo.length; i++) { const ph = T.phase - 0.17 * (i + 1); T.echo[i].set(T.punch, Math.max(0, ph), ph > 0.02 ? s * sure * (0.42 - i * 0.15) : 0); }
  }
  hide(): void { for (const T of this.tr) { T.main.set(T.punch, 0, 0); for (const e of T.echo) e.set(T.punch, 0, 0); } }

  dispose(): void { for (const T of this.tr) { T.main.object.removeFromParent(); T.main.dispose(); for (const e of T.echo) { e.object.removeFromParent(); e.dispose(); } } }
}
