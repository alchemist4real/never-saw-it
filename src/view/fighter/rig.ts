import { Group, Quaternion, SkinnedMesh, Sphere, Vector3, type Object3D } from 'three';
import type { Look } from '../../contracts';
import type { FighterState, SimState } from '../../sim';
import type { FighterRig } from './api';
import { Animator, type Target } from './animator';
import { dress, loadSculpt, type Dressed, type Sculpt } from './asset';
import { createMaterial } from './material';
import { STANCE } from './poses';
import { H, P, Solver, type Pose } from './solver';

/** Everyone currently in a ring, so a punch can find the chin it is thrown at. */
const live = new Set<Rig>();
const FLIP = new Quaternion(0, 1, 0, 0);
const v = new Vector3();
let serial = 0;

export class Rig implements FighterRig, Target {
  readonly object = new Group();
  readonly mesh: SkinnedMesh;
  readonly solver: Solver;
  readonly anim: Animator;
  readonly scale: number;
  readonly sgn: 1 | -1;
  /** Target seen from here: opponent's chin, where it usually is, and his ribs, in my orthodox space. */
  readonly chin = new Vector3(); readonly home = new Vector3(); readonly ribs = new Vector3();
  /** My own chin/ribs in object space, for him. */
  readonly myChin = new Vector3(); readonly myHome = new Vector3(); readonly myRibs = new Vector3();
  private state: FighterState | null = null;
  private view: 'full' | 'fp' = 'full';
  private readonly at = new Vector3(); private placed = false;
  private readonly sway = new Vector3(); private readonly swayV = new Vector3(); private readonly hip = new Vector3();
  private readonly fpPose: Pose = STANCE.slice();
  dist = 1.15;

  constructor(readonly sculpt: Sculpt, readonly look: Look, readonly southpaw: boolean, readonly dressed: Dressed) {
    this.sgn = southpaw ? -1 : 1;
    this.scale = 1 + 0.045 * look.height;
    this.solver = new Solver(sculpt.head.joints, southpaw);
    this.anim = new Animator(this.sgn, (serial++ % 7) + 0.37);
    this.mesh = new SkinnedMesh(dressed.geometry, createMaterial(sculpt, look));
    this.mesh.bindMode = 'detached';
    this.mesh.skeleton = this.solver.sink;
    // three would skin every vertex on the CPU to find this, through bones we do not have.
    this.mesh.boundingSphere = new Sphere(new Vector3(0, 0.95, 0), 1.6);
    this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.scale.setScalar(this.scale); this.mesh.name = 'fighter';
    this.object.add(this.mesh);
    this.solver.solve(STANCE); this.publish(); this.myHome.copy(this.myChin);
    live.add(this);
  }

  update(f: FighterState, _prev: FighterState, opp: FighterState, s: SimState, alpha: number, dt: number, dist: number): void {
    dt = Math.min(Math.max(dt, 0), 0.1); this.state = f; this.dist = dist;
    this.aim(opp, dist);
    // Speed over the canvas, in his own frame.
    const o = this.object, dx = o.position.x - this.at.x, dz = o.position.z - this.at.z, moved = Math.hypot(dx, dz);
    this.at.copy(o.position);
    if (this.placed && dt > 0 && moved < 0.2) { const c = Math.cos(o.rotation.y), n = Math.sin(o.rotation.y); this.anim.walk(((dx * c - dz * n) / dt) * this.sgn, (dx * n + dz * c) / dt, dt); }
    this.placed = true;
    this.anim.update(f, opp, s, alpha, dt, this);
    const p = this.view === 'fp' ? this.frameArms(this.anim.out) : this.anim.out;
    this.solver.solve(p);
    // Out of range by a little: step in rather than stretch.
    const h = this.anim.reaching;
    if (h >= 0) { const miss = this.solver.short[h] * this.anim.reachK; if (miss > 0.002) { this.lunge.set(p); this.lunge[P.z] += Math.min(0.22, miss * 1.08); this.solver.solve(this.lunge); } }
    this.publish();
    if (this.anim.reaching < 0) this.myHome.lerp(this.myChin, 1 - Math.exp(-dt * 1.2));
    const u = (this.mesh.material as ReturnType<typeof createMaterial>).uniforms, g = this.dressed.geometry.userData as { wince: number; swell: number };
    u.uWince.value = g.wince * Math.max(0, Math.min(1.1, p[P.wince])); u.uSwell.value = g.swell * Math.max(0, this.anim.damage - 0.2) * 1.2;
    u.uDamage.value = this.anim.damage; u.uWet.value = this.anim.wet; u.uGaze.value.set(p[P.gx] * this.sgn, p[P.gy]);
    // Satin has weight.
    v.set(p[P.x] * this.sgn, p[P.y], p[P.z]);
    const k = 95, c = 9, n = Math.max(1, Math.ceil(dt / 0.012)), hh = dt / n;
    if (dt > 0) for (let i = 0; i < n; i++) {
      this.swayV.x += ((this.hip.x - v.x) * 9 * 6 - this.sway.x * k - this.swayV.x * c) * hh; this.swayV.y += ((this.hip.y - v.y) * 9 * 4 - this.sway.y * k - this.swayV.y * c) * hh; this.swayV.z += ((this.hip.z - v.z) * 9 * 6 - this.sway.z * k - this.swayV.z * c) * hh;
      this.sway.addScaledVector(this.swayV, hh);
    }
    this.hip.lerp(v, 1 - Math.exp(-dt * 9)); this.sway.clampLength(0, 0.045); u.uSway.value.copy(this.sway);
  }
  private readonly lunge: Pose = STANCE.slice();

  /** What a man sees of his own guard: gloves low and to the sides, clear of the face he is looking at. */
  private frameArms(q: Pose): Pose {
    const p = this.fpPose; p.set(q);
    for (const o of [P.L, P.R]) {
      const lead = o === P.L, rest = 1 - Math.min(1, Math.max(0, p[o + H.w]));
      p[o + H.x] += (lead ? 0.140 : 0.150) * rest; p[o + H.y] -= (lead ? 0.080 : 0.075) * rest; p[o + H.z] += (lead ? 0.02 : 0.12) * rest;
      p[o + H.el] += 0.25 * rest;
    }
    return p;
  }

  private publish(): void {
    const s = this.scale; this.myChin.copy(this.solver.chin).multiplyScalar(s); this.myRibs.copy(this.solver.ribs).multiplyScalar(s);
  }
  private aim(opp: FighterState, dist: number): void {
    let him: Rig | null = null;
    for (const r of live) if (r !== this && r.state === opp) him = r;
    const a = him ?? this, k = 1 / this.scale;
    const put = (out: Vector3, q: Vector3) => out.set(-q.x * this.sgn * k, q.y * k, (dist - q.z) * k);
    put(this.chin, a.myChin); put(this.home, a.myHome); put(this.ribs, a.myRibs);
  }

  setView(mode: 'full' | 'fp'): void {
    this.view = mode;
    const r = mode === 'fp' ? this.dressed.arms : this.dressed.all;
    this.dressed.geometry.setDrawRange(r.start, r.count);
    (this.mesh.material as ReturnType<typeof createMaterial>).uniforms.uOwn.value = mode === 'fp' ? 1 : 0;
  }
  private out(q: Vector3, o: Vector3): Vector3 { this.object.updateWorldMatrix(true, false); return this.object.localToWorld(o.copy(q).multiplyScalar(this.scale)); }
  headWorld(o: Vector3): Vector3 { return this.out(this.solver.eye, o); }
  headQuat(o: Quaternion): Quaternion { return this.object.getWorldQuaternion(o).multiply(this.solver.headQ).multiply(FLIP); }
  gloveWorld(hand: 'lead' | 'rear', o: Vector3): Vector3 { return this.out(this.solver.glove[hand === 'lead' ? 0 : 1], o); }
  dispose(): void { live.delete(this); this.dressed.geometry.dispose(); (this.mesh.material as { dispose(): void }).dispose(); this.solver.sink.dispose(); }
}

const looks = new Map<string, Promise<Dressed>>();
const hash = (l: Look) => JSON.stringify([l.frame, l.mass, l.cut, l.hair, l.brow, l.nose, l.skin, l.hairTone, l.height, l.beard, l.trunks.tone]);
export async function buildRig(look: Look, southpaw: boolean): Promise<Rig> {
  const sc = await loadSculpt(look.frame), k = hash(look), pre = looks.get(k);
  looks.delete(k); // a geometry belongs to one rig: draw ranges and disposal are not shared
  return new Rig(sc, look, southpaw, pre ? await pre : dress(sc, look));
}
export async function warm(look: Look): Promise<void> {
  const k = hash(look);
  if (looks.has(k)) return;
  if (looks.size > 3) looks.delete(looks.keys().next().value!);
  const p = loadSculpt(look.frame).then((s) => dress(s, look)); looks.set(k, p); p.catch(() => looks.delete(k));
  await p;
}
export type { Object3D };
