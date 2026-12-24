/** The last few seconds of the fight, kept without allocating while it runs. */
import { cloneState, type Punch, type SimState } from '../sim';
import type { Floor } from './floor';

export interface Frame {
  tick: number; s: SimState;
  x0: number; z0: number; x1: number; z1: number; yaw: number; dist: number;
  top0: Punch; p0: number; top1: Punch; p1: number;
}

export function copyInto(d: SimState, s: SimState): void {
  const f = d.f; Object.assign(d, s); d.f = f;
  // Shallow on purpose: the replay never reads minds or histories, and those are the big arrays.
  Object.assign(f[0], s.f[0]); Object.assign(f[1], s.f[1]);
}

export class Tape {
  private readonly buf: (Frame | null)[];
  private head = 0; n = 0;
  constructor(private readonly cap: number) { this.buf = new Array<Frame | null>(cap).fill(null); }
  clear(): void { this.head = this.n = 0; }
  push(s: SimState, fl: Floor, top: [Punch, Punch], p: [number, number]): void {
    if (this.n && this.at(this.n - 1).tick === s.tick) return;
    let e = this.buf[this.head];
    if (!e) e = this.buf[this.head] = { tick: 0, s: cloneState(s), x0: 0, z0: 0, x1: 0, z1: 0, yaw: 0, dist: 0, top0: 0, p0: 0, top1: 0, p1: 0 };
    copyInto(e.s, s);
    e.tick = s.tick; e.x0 = fl.spot[0].x; e.z0 = fl.spot[0].z; e.x1 = fl.spot[1].x; e.z1 = fl.spot[1].z; e.yaw = fl.theta; e.dist = fl.dist;
    e.top0 = top[0]; e.p0 = p[0]; e.top1 = top[1]; e.p1 = p[1];
    this.head = (this.head + 1) % this.cap; this.n = Math.min(this.cap, this.n + 1);
  }
  /** 0 = oldest. */
  at(i: number): Frame { return this.buf[(this.head - this.n + i + this.cap * 2) % this.cap]!; }
  /** Index of the last frame at or before tick. */
  find(tick: number): number { let i = this.n - 1; while (i > 0 && this.at(i).tick > tick) i--; return Math.max(0, i); }
}
