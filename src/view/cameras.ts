/** Where the film is exposed from. */
import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { Pov } from '../contracts';
import { Act, Phase, type Punch, type Side, type SimEvent, type SimState } from '../sim';
import type { FighterRig } from './fighter';
import type { Floor } from './floor';

export type Shot = 'eyes' | 'canvas' | 'side' | 'three' | 'low' | 'high' | 'wide' | 'menu' | 'corner' | 'solo';
const LONG: Shot[] = ['side', 'three', 'low', 'side', 'high'];
const clamp = MathUtils.clamp;
/** Where the top of his head sits in my frame, from the top. */
const CROWN = 0.19;
const v1 = new Vector3(), v2 = new Vector3(), d = new Vector3(), q1 = new Quaternion(), Z = new Vector3(0, 0, 1);

export class Cameras {
  readonly cam = new PerspectiveCamera(50, 1, 0.05, 60);
  shot: Shot = 'side';
  private shotT = 0;
  private cut = true;
  private az = 0; private flip = 1;
  private readonly pos = new Vector3(); private readonly look = new Vector3();
  private readonly home = new Vector3(0, 1.68, 0.06);
  private readonly eye = new Vector3(); private readonly lookS = new Vector3();
  private roll = 0; private fov = 50; private crown = 1.78;
  /** Neck: pitch, yaw, roll, and their velocities. */
  private readonly n = new Float32Array(6);
  private shake = 0; private t = 0; private order = 0; private wantCut = false;
  /** Lens shift in NDC. */
  private sx = 0; private sy = 0;
  aspect = 1;
  readonly subject = new Vector3();

  reset(): void { this.cut = true; this.shotT = 0; this.n.fill(0); this.shake = 0; this.home.set(0, 1.68, 0.06); }

  /** My head was hit. */
  rock(p: Punch, amt: number, sign: number): void {
    const n = this.n, a = clamp(amt, 0.1, 1.25);
    if (p === 0) { n[3] += 2.0 * a; } else if (p === 1) { n[3] += 2.6 * a; n[4] += sign * 2.2 * a; }
    else if (p === 2) { n[4] -= sign * 4.2 * a; n[5] -= sign * 2.6 * a; } else if (p === 3) { n[3] += 4.4 * a; } else { n[3] -= 2.8 * a; }
    this.jolt(a * 0.9);
  }
  jolt(a: number): void { this.shake = Math.min(1.4, this.shake + a); }

  onEvent(e: SimEvent): void {
    if (e.k === 'hit' && e.result !== 'block' && e.dmg > 6 && this.shotT > 2.2) this.wantCut = true;
    if (e.k === 'bell' || e.k === 'up') this.wantCut = true;
  }

  private choose(pov: Pov, s: SimState, me: Side | null): Shot {
    if (pov === 'solo') return 'solo';
    if (pov === 'menu') return 'menu';
    if (pov === 'corner' || s.phase === Phase.CORNER) return 'corner';
    if (pov === 'broadcast' || me === null) {
      if (s.phase === Phase.COUNT) return 'wide';
      if (this.shot === 'eyes' || this.shot === 'canvas' || this.shot === 'menu' || this.shot === 'corner' || this.shot === 'solo' || this.shot === 'wide') return 'side';
      const quiet = s.f[0].act !== Act.WINDUP && s.f[1].act !== Act.WINDUP && s.freeze === 0;
      if ((this.wantCut && this.shotT > 2.2 && quiet) || (this.shotT > 7.5 && quiet)) { this.order = (this.order + 1) % LONG.length; return LONG[this.order]; }
      return this.shot;
    }
    if (s.phase === Phase.INTRO) return s.pt < 74 ? 'low' : 'eyes';
    const iAmDown = s.f[me].act === Act.DOWN;
    if (iAmDown) return s.lastKd && s.tick - s.lastKd.tick < 4 ? this.shot : 'canvas';
    if (s.phase === Phase.COUNT) return s.pt > 34 ? 'wide' : this.shot;
    if (s.phase === Phase.OVER) return s.pt > 34 ? 'wide' : this.shot;
    return 'eyes';
  }

  private fit(w: number, h: number, dist: number): number { const H = Math.max(h, w / this.aspect); return MathUtils.radToDeg(2 * Math.atan(H / 2 / dist)); }

  update(pov: Pov, s: SimState, me: Side | null, rigs: [FighterRig, FighterRig], floor: Floor, refAt: Vector3, dt: number): void {
    this.t += dt; this.shotT += dt;
    const next = this.choose(pov, s, me);
    if (next !== this.shot || (this.cut && this.shotT === dt)) {
      const soft = next === 'canvas' && this.shot === 'eyes';
      this.shot = next; this.shotT = 0; this.wantCut = false;
      if (!soft) this.cut = true;
      this.flip = Math.sin(floor.theta * 3.7 + this.order * 2.1) > 0 ? 1 : -1;
      this.az = floor.theta;
    }
    const A = floor.spot[0], B = floor.spot[1];
    this.subject.set((A.x + B.x) / 2, 1.25, (A.z + B.z) / 2);
    this.sx = this.sy = 0;
    if (this.shot === 'eyes') this.eyes(me ?? 0, rigs, floor, dt);
    else if (this.shot === 'canvas') this.fallen(me ?? 0, s, rigs, floor, refAt, dt);
    else if (this.shot === 'menu') this.menu(floor);
    else if (this.shot === 'corner') this.corner(me ?? 0, rigs, floor);
    else if (this.shot === 'solo') this.solo(floor);
    else if (this.shot === 'wide') this.wide(s, floor, refAt, dt);
    else this.ringside(s, floor.theta, dt);
    this.finish(dt);
  }

  /** Behind my own eyes. */
  eyes(me: Side, rigs: [FighterRig, FighterRig], floor: Floor, dt: number): void {
    const M = floor.spot[me], O = floor.spot[me === 0 ? 1 : 0];
    d.set(O.x - M.x, 0, O.z - M.z).normalize();
    const rx = -d.z, rz = d.x; // my right
    rigs[me].headWorld(v1);
    // Split into my own frame: right, up, forward.
    const ox = v1.x - M.x, oz = v1.z - M.z;
    const lr = ox * rx + oz * rz, fw = ox * d.x + oz * d.z, hy = v1.y;
    const k = 1 - Math.exp(-dt * 0.5);
    if (this.cut) this.home.set(clamp(lr, -0.1, 0.1), clamp(hy, 1.45, 1.85), clamp(fw, -0.05, 0.25));
    else if (Math.abs(lr - this.home.x) < 0.09 && Math.abs(hy - this.home.y) < 0.09) { this.home.x += (lr - this.home.x) * k; this.home.y += (hy - this.home.y) * k; this.home.z += (fw - this.home.z) * k; }
    const dl = clamp(lr - this.home.x, -0.4, 0.4), dh = clamp(hy - this.home.y, -0.6, 0.2), df = clamp(fw - this.home.z, -0.35, 0.35);
    const back = 0.27, side = 0.03;
    const px = this.home.x * 0.4 + dl * 0.92 + side, py = this.home.y + 0.075 + dh * 0.86, pf = this.home.z - back + df * 0.55;
    v2.set(M.x + rx * px + d.x * pf, py, M.z + rz * px + d.z * pf);
    const e = this.cut ? 1 : 1 - Math.exp(-dt * 24);
    this.eye.lerp(v2, e);
    // His head pulls my eyes, but only so far.
    rigs[me === 0 ? 1 : 0].headWorld(v1);
    const ol = clamp((v1.x - O.x) * rx + (v1.z - O.z) * rz, -0.3, 0.3), oh = clamp(v1.y - 1.62, -0.7, 0.15);
    // The clock hangs top centre, so the crown of a man standing in his stance stays under it whatever his height, range or lens.
    this.fov = clamp(this.fit(1.0, 1.1, 1.35), 40, 56);
    const crown = v1.y + 0.15;
    if (this.cut) this.crown = clamp(crown, 1.55, 2.0); else if (Math.abs(crown - this.crown) < 0.09) this.crown += (crown - this.crown) * k;
    const far = Math.max(0.8, (O.x - M.x) * d.x + (O.z - M.z) * d.z - this.home.z + back), ey = this.home.y + 0.075;
    const pitch = Math.atan2(this.crown - ey, far) - Math.atan((1 - 2 * CROWN) * Math.tan(MathUtils.degToRad(this.fov / 2)));
    v2.set(O.x + rx * (ol * 0.34 + dl * 0.25), ey + Math.tan(pitch) * far + oh * 0.3 + dh * 0.3, O.z + rz * (ol * 0.34 + dl * 0.25));
    this.lookS.lerp(v2, this.cut ? 1 : 1 - Math.exp(-dt * 11));
    this.pos.copy(this.eye); this.look.copy(this.lookS);
    this.roll = dl * -0.42 + this.n[2];
  }

  /** Flat on my back. Lamps, the referee's arm, the man who did it. */
  private fallen(me: Side, s: SimState, rigs: [FighterRig, FighterRig], floor: Floor, refAt: Vector3, dt: number): void {
    const M = floor.spot[me], O = floor.spot[me === 0 ? 1 : 0];
    d.set(O.x - M.x, 0, O.z - M.z).normalize();
    const u = clamp(this.shotT / 0.85, 0, 1), fall = u * u;
    rigs[me].headWorld(v1);
    const hx = M.x - d.x * 0.95, hz = M.z - d.z * 0.95;
    v2.set(hx, 0.17, hz);
    if (this.shotT === 0 || this.cut) this.pos.copy(this.cut ? v2 : this.eye);
    this.pos.lerpVectors(this.eye, v2, fall); this.pos.y = Math.max(0.15, this.pos.y + (u >= 1 ? Math.abs(Math.sin((this.shotT - 0.85) * 9)) * 0.05 * Math.exp(-(this.shotT - 0.85) * 5) : 0));
    // Somewhere between his face, the man standing, and the lights.
    const drift = Math.sin(this.t * 0.7) * 0.12;
    v1.set(refAt.x * 0.6 + O.x * 0.32, 1.82 + drift * 0.6, refAt.z * 0.6 + O.z * 0.32);
    this.lookS.lerp(v1, this.cut ? 1 : 1 - Math.exp(-dt * (1.2 + 3.5 * fall)));
    this.look.copy(this.lookS);
    this.roll = fall * (0.2 + 0.05 * Math.sin(this.t * 0.9)) + this.n[2];
    this.fov = MathUtils.lerp(46, 72, fall);
    void s;
  }

  /** The outside cameras sit high enough that the near rope passes under the frame. */
  private ringside(s: SimState, theta: number, dt: number): void {
    // Walk with them, or one ends up hiding the other.
    this.az += Math.atan2(Math.sin(theta - this.az), Math.cos(theta - this.az)) * (1 - Math.exp(-dt * 0.8));
    const S = this.subject, sh = this.shot;
    let az = this.az + (Math.PI / 2) * this.flip, h = 2.1, R = 4.75, w = 1.75, ht = 1.62, ly = 1.16;
    if (sh === 'three') { az = this.az + 0.98 * this.flip; w = 1.5; ht = 1.35; ly = 1.3; h = 2.15; }
    else if (sh === 'low') { az = this.az + 1.28 * this.flip; h = 0.2; R = 3.35; w = 1.9; ht = 2.1; ly = 1.14; }
    else if (sh === 'high') { az = this.az + 0.72 * this.flip; h = 3.5; R = 5.2; w = 2.1; ht = 2.05; ly = 0.95; }
    const push = Math.min(1, this.shotT / 8) * 0.05;
    const hx = Math.sin(this.t * 0.9) * 0.022 + Math.sin(this.t * 2.3 + 1) * 0.008, hy = Math.sin(this.t * 1.1 + 2) * 0.018 + Math.sin(this.t * 2.9) * 0.006;
    v1.set(Math.sin(az) * R + hx * 2, h + hy, Math.cos(az) * R);
    // Never ride the lens through the man: if he backs onto this rope, step out.
    v2.set(S.x, ly, S.z);
    if (this.cut) { this.pos.copy(v1); this.look.copy(v2); } else { this.pos.lerp(v1, 1 - Math.exp(-dt * 3)); this.look.lerp(v2, 1 - Math.exp(-dt * 3.4)); }
    const dist = Math.max(1.4, this.pos.distanceTo(this.look));
    const f = this.fit(w, ht, dist) * (1 - push);
    this.fov = this.cut ? f : MathUtils.lerp(this.fov, f, 1 - Math.exp(-dt * 2.5));
    this.roll = hx * 0.35; void s;
  }

  private wx = 0; private wz = 0; private wideOk = false;
  /** From the canvas, on the clear side of the body: him, the third man, and the one who did it, small in the corner. */
  private wide(s: SimState, floor: Floor, refAt: Vector3, dt: number): void {
    const down: Side = s.f[0].act === Act.DOWN ? 0 : 1, M = floor.spot[down], O = floor.spot[down === 0 ? 1 : 0];
    d.set(O.x - M.x, 0, O.z - M.z).normalize();
    const lx = M.x - d.x * 0.75, lz = M.z - d.z * 0.75, L = 2.72;
    if (this.cut || !this.wideOk) {
      // Walk round the body and take the clearest view that is still inside the ropes.
      let best = -1e9; this.wideOk = true;
      const rl = Math.hypot(refAt.x - lx, refAt.z - lz) || 1;
      for (let i = 0; i < 32; i++) {
        const th = (i / 32) * Math.PI * 2, ux = Math.sin(th), uz = Math.cos(th);
        const x = clamp(lx + ux * 2.75, -L, L), z = clamp(lz + uz * 2.75, -L, L), dist = Math.hypot(x - lx, z - lz);
        const cx = (x - lx) / dist, cz = (z - lz) / dist, along = cx * d.x + cz * d.z, ref = (cx * (refAt.x - lx) + cz * (refAt.z - lz)) / rl;
        const sc = Math.min(dist, 2.75) * 1.1 - Math.abs(along - 0.22) * 1.3 - Math.max(0, ref + 0.2) * 2.4 - Math.max(0, 2.1 - Math.hypot(x - refAt.x, z - refAt.z)) * 2 - Math.max(0, 1.5 - Math.hypot(x - O.x, z - O.z)) * 1.6;
        if (sc > best) { best = sc; this.wx = x; this.wz = z; }
      }
    }
    const creep = Math.min(1, this.shotT / 10) * 0.09;
    this.pos.set(this.wx + (lx - this.wx) * creep, 0.42, this.wz + (lz - this.wz) * creep);
    this.look.set(lx * 0.52 + O.x * 0.48, 0.8, lz * 0.52 + O.z * 0.48);
    this.fov = this.fit(3.5, 1.9, Math.max(2, this.pos.distanceTo(this.look)));
    this.roll = 0.025 + Math.sin(this.t * 0.8) * 0.006; void dt;
  }

  private menu(floor: Floor): void {
    const S = this.subject, az = floor.theta + Math.PI / 2 + 0.85 * Math.sin(this.t * 0.075 + 0.5), h = 0.72 + 0.34 * Math.sin(this.t * 0.07 + 0.6), R = 2.95;
    this.pos.set(S.x * 0.6 + Math.sin(az) * R, h, S.z * 0.6 + Math.cos(az) * R);
    const L = 3.25; this.pos.x = clamp(this.pos.x, -L, L); this.pos.z = clamp(this.pos.z, -L, L);
    this.look.set(S.x, 1.3, S.z);
    const dist = this.pos.distanceTo(this.look);
    this.fov = this.fit(2.6, 1.85, dist);
    this.sx = clamp((this.aspect - 0.9) * 0.55, 0, 0.42);
    this.roll = Math.sin(this.t * 0.11) * 0.02;
  }

  /** The weigh-in: inside the ropes, turning round one man, in no hurry to leave the front. The left of the frame is kept for the clerk. */
  private solo(floor: Floor): void {
    const M = floor.spot[0], w = this.t * 0.22 + 0.5, a = M.yaw + w - 0.72 * Math.sin(w), R = 2.55;
    this.look.set(M.x, 0.93, M.z); this.pos.set(M.x + Math.sin(a) * R, 1.06 + 0.1 * Math.sin(this.t * 0.17), M.z + Math.cos(a) * R);
    this.subject.set(M.x, 1.2, M.z);
    this.fov = this.fit(1.3, 2.12, R); this.sx = clamp((this.aspect - 0.9) * 0.5, 0, 0.42); this.roll = 0;
  }

  private corner(me: Side, rigs: [FighterRig, FighterRig], floor: Floor): void {
    // Crouched where the cornerman crouches, a little to one side, the post behind him.
    const M = floor.spot[me], fx = Math.sin(M.yaw), fz = Math.cos(M.yaw);
    rigs[me].headWorld(v1);
    const a = -0.46 + Math.sin(this.t * 0.13) * 0.1, c = Math.cos(a), sn = Math.sin(a), R = 1.75;
    const px = fx * c + fz * sn, pz = fz * c - fx * sn;
    v2.set(M.x + fx * 0.1, clamp(v1.y - 0.22, 0.6, 1.5), M.z + fz * 0.1);
    if (this.cut) this.lookS.copy(v2); else this.lookS.lerp(v2, 0.02);
    this.look.copy(this.lookS);
    this.pos.set(M.x + px * R, 0.98 + Math.sin(this.t * 0.4) * 0.015, M.z + pz * R);
    this.subject.set(M.x, 1, M.z);
    this.fov = this.fit(1.7, 1.12, R); this.sx = clamp((this.aspect - 0.9) * 0.45, 0, 0.36);
    this.roll = 0;
  }

  /** Point the camera by hand: the replay. */
  set(pos: Vector3, look: Vector3, fov: number, roll: number): void { this.pos.copy(pos); this.look.copy(look); this.fov = fov; this.roll = roll; this.sx = this.sy = 0; }
  snap(): void { this.cut = true; }

  finish(dt: number): void {
    const n = this.n, sub = Math.min(dt, 0.05) / 3;
    for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) { n[i + 3] += (-n[i] * 210 - n[i + 3] * 17) * sub; n[i] += n[i + 3] * sub; }
    this.shake *= Math.exp(-dt * 9);
    const c = this.cam, a = this.shake * 0.012, t = this.t * 47;
    c.position.copy(this.pos); c.up.set(0, 1, 0); c.lookAt(this.look);
    c.rotateY(clamp(n[1], -0.4, 0.4) + a * Math.sin(t)); c.rotateX(clamp(n[0], -0.4, 0.4) + a * Math.sin(t * 1.31 + 1));
    c.quaternion.multiply(q1.setFromAxisAngle(Z, this.roll));
    c.fov = this.fov; c.aspect = this.aspect; c.updateProjectionMatrix();
    if (this.sx || this.sy) { c.projectionMatrix.elements[8] = -this.sx; c.projectionMatrix.elements[9] = -this.sy; c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); }
    c.updateMatrixWorld();
    this.cut = false;
  }
}
