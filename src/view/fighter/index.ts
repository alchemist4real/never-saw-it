// STUB: crude blocks that move roughly right. Internals are being replaced; the exports are final.
import * as THREE from 'three';
import type { Look } from '../../contracts';
import { Act, Phase, type FighterState, type Punch, type SimState } from '../../sim';
import type { FighterRig, Phantom } from './api';
export { FIGHT_DISTANCE, type FighterRig, type Phantom } from './api';

const HIT: Record<Punch, [number, number, number]> = { 0: [0.02, 1.6, 0.98], 1: [0, 1.6, 0.98], 2: [0.06, 1.6, 0.95], 3: [0, 1.52, 0.92], 4: [0.1, 1.2, 0.88] };
const V = () => new THREE.Vector3();

export async function prewarm(_look: Look): Promise<void> {}

class StubRig implements FighterRig {
  object = new THREE.Group();
  body = new THREE.Group();
  head: THREE.Mesh; arms: THREE.Mesh[] = []; gloves: THREE.Mesh[] = []; torso: THREE.Mesh[] = [];
  m: number;
  constructor(look: Look, southpaw: boolean) {
    this.m = southpaw ? -1 : 1;
    const skin = new THREE.MeshStandardMaterial({ color: new THREE.Color().setScalar(look.skin), roughness: 0.5 });
    const cloth = new THREE.MeshStandardMaterial({ color: new THREE.Color().setScalar(look.trunks.tone), roughness: 0.7 });
    const glove = new THREE.MeshStandardMaterial({ color: new THREE.Color().setScalar(look.gloveTone), roughness: 0.35 });
    const add = (g: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D = this.body) => {
      const o = new THREE.Mesh(g, mat); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; p.add(o); return o;
    };
    this.object.add(this.body);
    this.head = add(new THREE.SphereGeometry(0.105, 20, 16), skin, 0, 1.66, 0.06);
    this.head.scale.y = 1.2;
    this.torso.push(add(new THREE.CapsuleGeometry(0.16, 0.3, 6, 14), skin, 0, 1.26, 0), add(new THREE.CylinderGeometry(0.16, 0.2, 0.3, 14), cloth, 0, 0.95, 0));
    for (const s of [1, -1]) {
      add(new THREE.CapsuleGeometry(0.075, 0.7, 4, 10), skin, 0.13 * s, 0.45, s * this.m * 0.12, this.object);
      this.arms.push(add(new THREE.CapsuleGeometry(0.045, 0.5, 4, 10), skin, 0, 0, 0, this.object));
      this.gloves.push(add(new THREE.SphereGeometry(0.085, 16, 12), glove, 0, 0, 0, this.object));
    }
  }
  private t = 0;
  update(f: FighterState, _p: FighterState, _o: FighterState, s: SimState, alpha: number, dt: number, dist: number) {
    this.t += dt;
    const m = this.m, t = f.t + alpha, k = 1 - Math.exp(-dt * 22);
    let lean = 0, side = 0, drop = Math.sin(this.t * 5) * 0.008, yaw = -0.5 * m, fall = 0;
    const g = [V().set(0.13 * m, 1.5, 0.36), V().set(-0.1 * m, 1.47, 0.24)];
    if (f.act === Act.WINDUP || f.act === Act.RECOVER) {
      const u = f.act === Act.WINDUP ? Math.min(1, t / f.dur) : 1 - Math.min(1, t / f.dur), e = u * u;
      const h = f.punch === 0 || f.punch === 2 ? 0 : 1;
      const q = HIT[f.punch];
      g[h].lerp(V().set(q[0], q[1], q[2] + (dist - 1.15)), e); lean = 0.14 * e; yaw += (h ? 0.9 : -0.3) * e * m;
      if (f.punch === 4) drop = -0.18 * e;
    } else if (f.act === Act.EVADE || f.act === Act.REFLEX) {
      const e = Math.sin(Math.min(1, t / f.dur) * Math.PI);
      if (f.act === Act.REFLEX || f.evade < 2) side = (f.act === Act.EVADE && f.evade === 1 ? -0.2 : 0.2) * e; else if (f.evade === 2) drop = -0.28 * e; else lean = -0.24 * e;
    } else if (f.act === Act.GUARD) { g[0].set(0.08, 1.62, 0.24); g[1].set(-0.08, 1.62, 0.24); }
    else if (f.act === Act.STUN) lean = -0.16 * (1 - Math.min(1, t / f.dur));
    else if (f.act === Act.DOWN) fall = Math.min(1, s.phase === Phase.COUNT || s.phase === Phase.OVER ? 1 : t / 40);
    const b = this.body;
    b.position.lerp(V().set(side, drop, lean), k); b.rotation.y += (yaw - b.rotation.y) * k;
    this.object.children.forEach((c) => { c.userData.y0 ??= c.position.y; });
    b.rotation.x += (lean * 0.6 - fall * 1.45 - b.rotation.x) * k * (fall ? 0.4 : 1);
    this.object.updateMatrixWorld();
    for (const h of [0, 1]) {
      const T = g[h].add(V().set(side, drop + (fall ? -1.3 : 0), lean * 0.5));
      this.gloves[h].position.lerp(T, f.act === Act.WINDUP ? Math.max(k, t / f.dur) : k);
      const sh = this.object.worldToLocal(b.localToWorld(V().set((h ? -0.19 : 0.19) * m, 1.44, 0)));
      const d = this.gloves[h].position.clone().sub(sh);
      this.arms[h].position.copy(sh).addScaledVector(d, 0.5);
      this.arms[h].scale.y = d.length() / 0.6;
      this.arms[h].quaternion.setFromUnitVectors(V().set(0, 1, 0), d.normalize());
    }
  }
  setView(mode: 'full' | 'fp') { this.head.visible = mode === 'full'; for (const t of this.torso) t.visible = mode === 'full'; }
  headWorld(o: THREE.Vector3) { return this.head.localToWorld(o.set(0, 0.02, 0.06)); }
  headQuat(o: THREE.Quaternion) { return this.object.getWorldQuaternion(o).multiply(new THREE.Quaternion(0, 1, 0, 0)); }
  gloveWorld(h: 'lead' | 'rear', o: THREE.Vector3) { return this.gloves[h === 'lead' ? 0 : 1].getWorldPosition(o); }
  dispose() { this.object.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); }
}

export async function createFighterRig(look: Look, southpaw: boolean): Promise<FighterRig> { return new StubRig(look, southpaw); }

export function createPhantom(_rig: FighterRig, color: number): Phantom {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const o = new THREE.Mesh(new THREE.SphereGeometry(0.09, 20, 14), mat);
  return {
    object: o,
    set(p, phase, strength) { const q = HIT[p]; o.position.set(p % 2 || p === 4 ? -0.1 : 0.13, 1.48, 0.3).lerp(V().set(...q), phase * phase); mat.opacity = strength * 0.7; o.visible = strength > 0.01; },
    dispose() { o.geometry.dispose(); mat.dispose(); },
  };
}
