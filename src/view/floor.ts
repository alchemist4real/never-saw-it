/** Where on the canvas the fight is. Turns the one-dimensional `ground` into two people moving round a ring. */
import { Act, Phase, onRopes, type Side, type SimState } from '../sim';
import { CORNER, ROPE } from './world';

export interface Spot { x: number; z: number; yaw: number }

export class Floor {
  theta = 0.6;
  private g = 0; private gv = 0;
  private w = 0; private kick = 0; private t = 0;
  dist: number;
  /** Separation being walked to. */
  private want: number;
  /** A man falling off the ropes comes forward: his body needs the room. */
  private inset = 0;
  readonly spot: [Spot, Spot] = [{ x: 0, z: 0, yaw: 0 }, { x: 0, z: 0, yaw: 0 }];
  /** Unit vector from red to blue. */
  dx = 0; dz = 1;

  constructor(private readonly D: number) { this.dist = this.want = D; this.place(0); }

  reset(theta = 0.6): void { this.theta = theta; this.g = this.gv = this.w = this.kick = this.inset = 0; this.dist = this.want = this.D; this.place(0); }
  /** A slip turns the pair. */
  turn(a: number): void { this.kick += a; }

  update(s: SimState, dt: number): void {
    this.t += dt;
    if (s.phase === Phase.CORNER) {
      // Each man to his own post, facing out. The camera cuts on the same frame.
      const q = CORNER, [a, b] = this.spot;
      a.x = a.z = -q; a.yaw = Math.PI / 4; b.x = b.z = q; b.yaw = (Math.PI * 5) / 4;
      this.g = this.gv = this.inset = 0; this.want = this.D; this.dist = q * 2 * Math.SQRT2; this.dx = this.dz = Math.SQRT1_2;
      return;
    }
    const pinned = onRopes(s, 0) || onRopes(s, 1);
    const still = s.phase !== Phase.FIGHT;
    // They circle, change their minds, circle back. On the ropes nobody circles.
    const drift = still || pinned ? 0 : 0.1 * Math.sin(this.t * 0.23) + 0.13 * Math.sin(this.t * 0.11 + 1.3) + 0.045;
    this.w += (drift - this.w) * Math.min(1, dt * 1.6);
    const k = this.kick * Math.min(1, dt * 3.2); this.kick -= k;
    this.theta += this.w * dt + k;
    // Critically damped, so a round reset is a walk and not a jump.
    const goal = Math.max(-1, Math.min(1, s.ground / 80)), om = still ? 1.6 : 5;
    const n = Math.max(1, Math.ceil(dt / 0.02)), h = dt / n;
    for (let i = 0; i < n; i++) { this.gv += (om * om * (goal - this.g) - 2 * om * this.gv) * h; this.g += this.gv * h; }
    // The man who scored the knockdown is sent back.
    const down = s.phase === Phase.COUNT || (s.phase === Phase.OVER && (s.f[0].act === Act.DOWN || s.f[1].act === Act.DOWN));
    const dGoal = down && s.pt > 30 ? 2.15 : this.D;
    const step = (down ? 0.75 : 1.5) * dt, d = dGoal - this.want;
    this.want += Math.abs(d) < step ? d : Math.sign(d) * step;
    this.inset += ((down ? 0.95 : 0) - this.inset) * Math.min(1, dt * (down ? 3.5 : 1.6));
    const loser: Side | -1 = down ? (s.f[0].act === Act.DOWN ? 0 : 1) : -1;
    this.place(loser === -1 ? 0 : loser === 0 ? 1 : -1);
  }

  /** bias: 1 keeps red where he is and moves blue back, -1 the reverse. */
  private place(bias: number): void {
    const dx = (this.dx = Math.sin(this.theta)), dz = (this.dz = Math.cos(this.theta));
    const L = Math.min(3.1, (ROPE - 0.3) / Math.max(Math.abs(dx), Math.abs(dz)));
    const c = this.g * (L - this.D / 2), a = this.D / 2, e = this.want - this.D, w = bias > 0 ? 0 : bias < 0 ? 1 : 0.5;
    let r = Math.max(c - a - e * w, -L + (bias > 0 ? this.inset : 0)), b = Math.min(c + a + e * (1 - w), L - (bias < 0 ? this.inset : 0));
    // Whoever has the ropes behind him stays; the other man makes the distance.
    if (b - r < this.want) { if (bias > 0 || (bias === 0 && c < 0)) b = Math.min(L, r + this.want); else r = Math.max(-L, b - this.want); }
    this.dist = b - r;
    const [p, q] = this.spot;
    p.x = dx * r; p.z = dz * r; p.yaw = this.theta; q.x = dx * b; q.z = dz * b; q.yaw = this.theta + Math.PI;
  }
}
