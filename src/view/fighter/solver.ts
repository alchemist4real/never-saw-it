/**
 * Pose numbers -> bone matrices. A pose is a flat vector in "orthodox" space (lead hand = his left, +x);
 * southpaws are the same poses reflected. Everything that moves is a number here, so everything can be blended.
 */
import { DataTexture, FloatType, Matrix4, Quaternion, RGBAFormat, Skeleton, Vector3 } from 'three';
import { BONES as B, BONE_COUNT, S, side } from './asset';

/** Indices into a pose. */
export const P = {
  x: 0, y: 1, z: 2,                    // pelvis offset from standing rest
  yaw: 3, pitch: 4, roll: 5,           // pelvis
  cyaw: 6, cpitch: 7, croll: 8,        // chest relative to pelvis
  hyaw: 9, hpitch: 10, hroll: 11,      // head, absolute (pitch + = chin down)
  // lead hand then rear hand, 12 each
  L: 12, R: 24,
  // lead foot then rear foot, 7 each
  LF: 36, RF: 43,
  jaw: 50, lid: 51, wince: 52, gx: 53, gy: 54, headX: 55, headY: 56, headZ: 57,
} as const;
/** Hand block: glove centre relative to the base of the neck (x is outward), or in ring space by `w`. */
export const H = { x: 0, y: 1, z: 2, wx: 3, wy: 4, wz: 5, w: 6, el: 7, roll: 8, bend: 9, up: 10, fwd: 11 } as const;
/** Foot block: ball of the foot x (outward) z, lift; yaw outward, pitch (heel up), knee pole outward, toe pitch. */
export const F = { x: 0, z: 1, lift: 2, yaw: 3, pitch: 4, knee: 5, toe: 6 } as const;
export const DIM = 58;
export type Pose = Float32Array;

type V3 = [number, number, number];
const v = (a: V3) => new Vector3(a[0], a[1], a[2]);
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);

const m4 = new Matrix4();
function basisQ(a: Vector3, b: Vector3, out: Quaternion): Quaternion {
  // orthonormal (a, b, a x b)
  _c.crossVectors(a, b);
  return out.setFromRotationMatrix(m4.makeBasis(a, b, _c));
}
const _c = new Vector3(), t1 = new Vector3(), t2 = new Vector3(), t3 = new Vector3(), t4 = new Vector3(), n1 = new Vector3();
const q1 = new Quaternion(), q2 = new Quaternion(), q3 = new Quaternion(), qi = new Quaternion();

function euler(out: Quaternion, yaw: number, pitch: number, roll: number): Quaternion {
  const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2), cr = Math.cos(roll / 2), sr = Math.sin(roll / 2);
  // YXZ
  return out.set(cy * sp * cr + sy * cp * sr, sy * cp * cr - cy * sp * sr, cy * cp * sr - sy * sp * cr, cy * cp * cr + sy * sp * sr);
}

export class BoneSink extends Skeleton {
  constructor() {
    super([], []);
    const size = 12; // 12 x 12 texels hold 36 matrices exactly
    this.boneMatrices = new Float32Array(size * size * 4);
    for (let i = 0; i < BONE_COUNT; i++) for (let k = 0; k < 4; k++) this.boneMatrices[i * 16 + k * 5] = 1;
    this.boneTexture = new DataTexture(this.boneMatrices as Float32Array<ArrayBuffer>, size, size, RGBAFormat, FloatType);
    this.boneTexture.needsUpdate = true;
  }
  override update(): void { /* matrices are written by the solver */ }
  touch(): void { this.boneTexture!.needsUpdate = true; }
}

const LEAD = 0, REAR = 1;

export class Solver {
  readonly sink = new BoneSink();
  /** Solved joints, orthodox space, already reflected for southpaws. */
  readonly eye = new Vector3(); readonly chin = new Vector3(); readonly neck = new Vector3(); readonly ribs = new Vector3();
  readonly headQ = new Quaternion(); readonly chestQ = new Quaternion();
  readonly glove = [new Vector3(), new Vector3()]; readonly elbow = [new Vector3(), new Vector3()]; readonly knee = [new Vector3(), new Vector3()];
  /** How far (m) the hand fell short of its target last solve. */
  readonly short = [0, 0];
  private readonly pole = [new Vector3(), new Vector3()];
  private r: Record<string, Vector3> = {};
  private sgn: 1 | -1;
  // rest data
  private UD: Vector3; private FA: Vector3; private armN: Vector3; private lenU: number; private lenF: number;
  private TD: Vector3; private SD: Vector3; private legN: Vector3; private lenT: number; private lenS: number;
  private qU0inv = new Quaternion(); private qF0inv = new Quaternion(); private qT0inv = new Quaternion(); private qS0inv = new Quaternion();
  private readonly pos: Vector3[] = Array.from({ length: BONE_COUNT }, () => new Vector3());
  private readonly rot: Quaternion[] = Array.from({ length: BONE_COUNT }, () => new Quaternion());
  private readonly rest: Vector3[] = [];
  static readonly HAND = 0.078; // wrist to the middle of the glove

  constructor(joints: Record<string, V3>, southpaw: boolean) {
    for (const k in joints) this.r[k] = v(joints[k]);
    this.sgn = southpaw ? -1 : 1;
    const r = this.r;
    this.UD = r.elbow.clone().sub(r.shoulder); this.lenU = this.UD.length(); this.UD.normalize();
    this.FA = r.wrist.clone().sub(r.elbow); this.lenF = this.FA.length(); this.FA.normalize();
    this.armN = new Vector3().crossVectors(this.UD, this.FA).normalize();
    this.TD = r.knee.clone().sub(r.hip); this.lenT = this.TD.length(); this.TD.normalize();
    this.SD = r.ankle.clone().sub(r.knee); this.lenS = this.SD.length(); this.SD.normalize();
    this.legN = new Vector3().crossVectors(Z, this.TD).normalize();
    basisQ(this.armN, this.UD, this.qU0inv).invert(); basisQ(this.armN, this.FA, this.qF0inv).invert();
    basisQ(this.legN, this.TD, this.qT0inv).invert();
    n1.copy(this.legN).addScaledVector(this.SD, -this.legN.dot(this.SD)).normalize(); basisQ(n1, this.SD, this.qS0inv).invert();
    // rest pivot of every bone, left side; right side pivots are reflected
    const eyeC = new Vector3(0, 1.685, 0.07);
    const c = [r.hips, r.spine, r.chest, r.neck, r.head, r.jaw, eyeC, eyeC];
    const l = [r.clav, r.shoulder, r.shoulder, r.shoulder, r.elbow, r.elbow, r.wrist, r.wrist, r.hip, r.hip, r.knee, r.knee, r.ankle, r.toe];
    this.rest.push(...c, ...l, ...l.map((p) => new Vector3(-p.x, p.y, p.z)));
  }

  solve(p: Pose): void {
    const r = this.r, pos = this.pos, rot = this.rot;
    // ---- trunk
    const hipQ = euler(rot[B.hips], p[P.yaw], p[P.pitch], p[P.roll]);
    pos[B.hips].set(r.hips.x + p[P.x], r.hips.y + p[P.y], r.hips.z + p[P.z]);
    euler(q1, p[P.cyaw], p[P.cpitch], p[P.croll]);
    rot[B.chest].multiplyQuaternions(hipQ, q1);
    qi.identity().slerp(q1, 0.5); rot[B.spine].multiplyQuaternions(hipQ, qi);
    this.chain(B.spine, B.hips, r.spine, r.hips); this.chain(B.chest, B.spine, r.chest, r.spine);
    const chestQ = rot[B.chest]; this.chestQ.copy(chestQ);
    euler(rot[B.head], p[P.hyaw], p[P.hpitch], p[P.hroll]);
    rot[B.neck].copy(chestQ).slerp(rot[B.head], 0.5);
    this.chain(B.neck, B.chest, r.neck, r.chest); this.chain(B.head, B.neck, r.head, r.neck);
    // Fighters carry the head down between the shoulders; the sculpt stands at attention.
    t1.set(0, -1, 0.12).applyQuaternion(rot[B.neck]); pos[B.neck].addScaledVector(t1, 0.010); pos[B.head].addScaledVector(t1, 0.040);
    // A rolling chin: small free offsets so a blow can shift the skull on the neck.
    pos[B.head].x += p[P.headX]; pos[B.head].y += p[P.headY]; pos[B.head].z += p[P.headZ];
    const hq = rot[B.head];
    rot[B.jaw].copy(hq).multiply(q2.setFromAxisAngle(X, p[P.jaw] - 0.046)); this.chain(B.jaw, B.head, r.jaw, r.head);
    rot[B.lidL].copy(hq).multiply(q2.setFromAxisAngle(X, p[P.lid] * 0.60)); rot[B.lidR].copy(rot[B.lidL]);
    this.chain(B.lidL, B.head, this.rest[B.lidL], r.head); pos[B.lidR].copy(pos[B.lidL]);
    this.at(this.eye, B.head, 0, 1.688, 0.075); this.at(this.chin, B.head, 0, 1.592, 0.088); this.headQ.copy(hq);
    this.neck.copy(pos[B.neck]); this.at(this.ribs, B.chest, 0.125, 1.165, 0.055);

    for (const s of [LEAD, REAR]) { this.arm(s as 0 | 1, p); this.leg(s as 0 | 1, p); }
    this.emit();
  }

  /** Child joint carried by its parent. */
  private chain(child: number, parent: number, rc: Vector3, rp: Vector3): void {
    this.pos[child].copy(rc).sub(rp).applyQuaternion(this.rot[parent]).add(this.pos[parent]);
  }
  /** Rest-space point carried by a bone. */
  private at(out: Vector3, bone: number, x: number, y: number, z: number): Vector3 {
    return out.set(x, y, z).sub(this.rest[bone]).applyQuaternion(this.rot[bone]).add(this.pos[bone]);
  }

  private arm(s: 0 | 1, p: Pose): void {
    const o = s === LEAD ? P.L : P.R, m = s === LEAD ? 1 : -1, r = this.r, pos = this.pos, rot = this.rot;
    const b = (k: number) => side(s, k);
    const chestQ = rot[B.chest];
    // collarbone: up/forward swing about the sternum
    q1.setFromAxisAngle(Z, m * p[o + H.up]); q2.setFromAxisAngle(Y, -m * p[o + H.fwd]);
    rot[b(S.clav)].copy(chestQ).multiply(q2).multiply(q1);
    t1.set(m * r.clav.x, r.clav.y, r.clav.z).sub(r.chest).applyQuaternion(chestQ).add(pos[B.chest]); pos[b(S.clav)].copy(t1);
    const sh = pos[b(S.uarm)].set(m * r.shoulder.x, r.shoulder.y, r.shoulder.z).sub(t2.set(m * r.clav.x, r.clav.y, r.clav.z)).applyQuaternion(rot[b(S.clav)]).add(t1);
    pos[b(S.shHalf)].copy(sh); pos[b(S.uarm0)].copy(sh);
    // target
    const w = p[o + H.w], T = t3;
    T.set(this.neck.x + m * p[o + H.x], this.neck.y + p[o + H.y], this.neck.z + p[o + H.z]);
    T.lerp(t2.set(p[o + H.wx], p[o + H.wy], p[o + H.wz]), w);
    const L1 = this.lenU, L2 = this.lenF + Solver.HAND * Math.cos(p[o + H.bend] * 0.5);
    const d = t4.copy(T).sub(sh); let len = d.length();
    this.short[s] = Math.max(0, len - (L1 + L2) * 0.985);
    d.multiplyScalar(1 / (len || 1)); len = Math.min(len, (L1 + L2) * 0.985); len = Math.max(len, 0.13);
    // elbow pole: straight down, swung outward and back by `el` (purely outward would line up with the arm halfway through a hook)
    const el = p[o + H.el];
    n1.set(m * Math.sin(el), -Math.cos(el), -0.75 * Math.sin(el)).normalize().applyQuaternion(qi.identity().slerp(chestQ, 0.5));
    n1.addScaledVector(d, -n1.dot(d)); if (n1.lengthSq() < 1e-5) n1.set(m, 0, 0).addScaledVector(d, -m * d.x); n1.normalize();
    // An elbow cannot teleport: if the plane of the arm swings too far in one solve, take it in steps.
    const was = this.pole[s];
    if (was.lengthSq() > 0) { const c = was.dot(n1); if (c < 0.93) { n1.multiplyScalar(0.22 + 0.2 * Math.max(0, c)).add(was); n1.addScaledVector(d, -n1.dot(d)); if (n1.lengthSq() < 1e-4) n1.set(m, 0, 0).addScaledVector(d, -m * d.x); n1.normalize(); } }
    const ca = Math.max(-1, Math.min(1, (L1 * L1 + len * len - L2 * L2) / (2 * L1 * len))), sa = Math.sqrt(1 - ca * ca);
    const floor = 0.062 - (sh.y + (d.y * ca + n1.y * sa) * L1);
    if (floor > 0 && sa > 0.05) { n1.y += (floor / (L1 * sa)) * 1.6; n1.addScaledVector(d, -n1.dot(d)).normalize(); }
    was.copy(n1);
    const ud = t1.copy(d).multiplyScalar(ca).addScaledVector(n1, sa).normalize();
    const e = pos[b(S.farm)].copy(sh).addScaledVector(ud, L1); this.elbow[s].copy(e);
    const hand = t2.copy(sh).addScaledVector(d, len);
    const fd = hand.sub(e).normalize();
    // hinge axis: rest hinge is reflected for the right arm, so work in the left arm's handedness
    n1.crossVectors(ud, fd).normalize();
    this.limb(rot[b(S.uarm)], n1, ud, m, this.qU0inv); this.limb(rot[b(S.farm0)], n1, fd, m, this.qF0inv);
    pos[b(S.farm0)].copy(e); pos[b(S.elHalf)].copy(e);
    const wr = pos[b(S.hand)].copy(e).addScaledVector(fd, this.lenF);
    q1.setFromAxisAngle(fd, m * p[o + H.roll]);
    rot[b(S.farm)].multiplyQuaternions(q1, rot[b(S.farm0)]);
    // twist bone turns about the forearm; its pivot can stay at the wrist
    pos[b(S.farm)].copy(wr);
    q2.setFromAxisAngle(_c.copy(this.armN).set(this.armN.x * 1, this.armN.y * m, this.armN.z * m).applyQuaternion(rot[b(S.farm)]).normalize(), p[o + H.bend]);
    rot[b(S.hand)].multiplyQuaternions(q2, rot[b(S.farm)]);
    this.glove[s].copy(fd).applyQuaternion(q2).multiplyScalar(Solver.HAND).add(wr);
    // shoulder: swing without twist near the joint, half of it in the cap
    const cq = rot[b(S.clav)];
    _c.set(m * this.UD.x, this.UD.y, this.UD.z).applyQuaternion(cq);
    q3.setFromUnitVectors(_c, ud); rot[b(S.uarm0)].multiplyQuaternions(q3, cq);
    // let a third of the true twist through so the deltoid follows the elbow
    rot[b(S.uarm0)].slerp(rot[b(S.uarm)], 0.4);
    rot[b(S.shHalf)].copy(cq).slerp(rot[b(S.uarm0)], 0.5);
    rot[b(S.elHalf)].copy(rot[b(S.uarm)]).slerp(rot[b(S.farm0)], 0.5);
  }

  /** Orientation that carries the rest limb (hinge n, direction d) to the solved one, on either side. */
  private limb(out: Quaternion, n: Vector3, d: Vector3, m: number, inv: Quaternion): void {
    if (m > 0) { basisQ(n, d, out).multiply(inv); return; }
    // reflect into left-hand space, solve, reflect the rotation back
    _a.set(-n.x, n.y, n.z).negate(); _b.set(-d.x, d.y, d.z);
    basisQ(_a, _b, out).multiply(inv); out.y = -out.y; out.z = -out.z;
  }

  private leg(s: 0 | 1, p: Pose): void {
    const o = s === LEAD ? P.LF : P.RF, m = s === LEAD ? 1 : -1, r = this.r, pos = this.pos, rot = this.rot;
    const b = (k: number) => side(s, k);
    const hipQ = rot[B.hips];
    const hip = pos[b(S.thigh)].set(m * r.hip.x, r.hip.y, r.hip.z).sub(r.hips).applyQuaternion(hipQ).add(pos[B.hips]);
    pos[b(S.hipHalf)].copy(hip);
    // foot
    const fq = euler(rot[b(S.foot)], m * p[o + F.yaw], p[o + F.pitch], 0);
    const toe = pos[b(S.toe)].set(m * p[o + F.x], r.toe.y + p[o + F.lift], p[o + F.z]);
    euler(rot[b(S.toe)], m * p[o + F.yaw], p[o + F.toe], 0);
    const an = pos[b(S.foot)].set(m * r.ankle.x, r.ankle.y, r.ankle.z).sub(t1.set(m * r.toe.x, r.toe.y, r.toe.z)).applyQuaternion(fq).add(toe);
    const d = t4.copy(an).sub(hip); let len = d.length();
    const L1 = this.lenT, L2 = this.lenS, max = (L1 + L2) * 0.997;
    d.multiplyScalar(1 / len);
    if (len > max) { an.copy(hip).addScaledVector(d, max); toe.copy(t1.set(m * r.toe.x, r.toe.y, r.toe.z).sub(t2.set(m * r.ankle.x, r.ankle.y, r.ankle.z)).applyQuaternion(fq).add(an)); len = max; }
    len = Math.max(len, 0.16);
    const kn = p[o + F.knee];
    n1.set(m * Math.sin(kn), 0, Math.cos(kn)).applyQuaternion(qi.identity().slerp(hipQ, 0.55));
    n1.addScaledVector(d, -n1.dot(d)); if (n1.lengthSq() < 1e-5) n1.copy(Y).applyQuaternion(hipQ); n1.normalize();
    const ca = Math.max(-1, Math.min(1, (L1 * L1 + len * len - L2 * L2) / (2 * L1 * len))), sa = Math.sqrt(1 - ca * ca);
    const td = t1.copy(d).multiplyScalar(ca).addScaledVector(n1, sa).normalize();
    const k = pos[b(S.shin)].copy(hip).addScaledVector(td, L1); pos[b(S.knHalf)].copy(k); this.knee[s].copy(k);
    const sd = t2.copy(an).sub(k).normalize();
    const hn = t3.crossVectors(n1, td).normalize();
    this.limb2(rot[b(S.thigh)], hn, td, m, this.qT0inv);
    hn.addScaledVector(sd, -hn.dot(sd)).normalize();
    this.limb2(rot[b(S.shin)], hn, sd, m, this.qS0inv);
    rot[b(S.hipHalf)].copy(hipQ).slerp(rot[b(S.thigh)], 0.5);
    rot[b(S.knHalf)].copy(rot[b(S.thigh)]).slerp(rot[b(S.shin)], 0.5);
  }
  private limb2(out: Quaternion, n: Vector3, d: Vector3, m: number, inv: Quaternion): void { this.limb(out, n, d, m, inv); }

  private emit(): void {
    const M = this.sink.boneMatrices as Float32Array, k = this.sgn;
    if (k < 0) for (const q of [this.eye, this.chin, this.neck, this.ribs, ...this.glove, ...this.elbow, ...this.knee]) q.x = -q.x;
    if (k < 0) for (const q of [this.headQ, this.chestQ]) { q.y = -q.y; q.z = -q.z; }
    for (let i = 0; i < BONE_COUNT; i++) {
      // A southpaw is the reflection: bone i takes the mirrored transform of its opposite number.
      const j = k > 0 ? i : i < 6 ? i : i < 8 ? 13 - i : i < 22 ? i + 14 : i - 14;
      const p = this.pos[j], q = this.rot[j], c = this.rest[i];
      const x = q.x, y = q.y * k, z = q.z * k, w = q.w;
      const xx = 2 * x * x, yy = 2 * y * y, zz = 2 * z * z, xy = 2 * x * y, xz = 2 * x * z, yz = 2 * y * z, wx = 2 * w * x, wy = 2 * w * y, wz = 2 * w * z;
      const o = i * 16;
      const a0 = 1 - yy - zz, a1 = xy + wz, a2 = xz - wy, b0 = xy - wz, b1 = 1 - xx - zz, b2 = yz + wx, c0 = xz + wy, c1 = yz - wx, c2 = 1 - xx - yy;
      M[o] = a0; M[o + 1] = a1; M[o + 2] = a2; M[o + 4] = b0; M[o + 5] = b1; M[o + 6] = b2; M[o + 8] = c0; M[o + 9] = c1; M[o + 10] = c2;
      M[o + 12] = p.x * k - (a0 * c.x + b0 * c.y + c0 * c.z);
      M[o + 13] = p.y - (a1 * c.x + b1 * c.y + c1 * c.z);
      M[o + 14] = p.z - (a2 * c.x + b2 * c.y + c2 * c.z);
    }
    this.sink.touch();
  }
}
const _a = new Vector3(), _b = new Vector3();
