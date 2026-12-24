/** The third man. White shirt, black bow, one arm. Built from lathes: he is only ever seen against the light. */
import { BoxGeometry, BufferAttribute, CapsuleGeometry, CylinderGeometry, Group, LatheGeometry, Mesh, MeshLambertMaterial, SphereGeometry, Vector2, type BufferGeometry, type Scene } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const tone = (g: BufferGeometry, l: number, x = 0, y = 0, z = 0): BufferGeometry => {
  g.translate(x, y, z);
  g.setAttribute('color', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(l), 3));
  return g;
};
const limb = (r0: number, r1: number, len: number, l: number) => tone(new CylinderGeometry(r1, r0, len, 14, 1), l, 0, len / 2);

export class Referee {
  readonly object = new Group();
  private readonly torso = new Group();
  private readonly arm = new Group();
  private readonly fore = new Group();
  private readonly mat = new MeshLambertMaterial({ vertexColors: true });
  private readonly geo: BufferGeometry[] = [];
  private n = 0; private swing = 0; private show = 0;

  constructor(scene: Scene) {
    const add = (parts: BufferGeometry[], to: Group) => { const g = mergeGeometries(parts); this.geo.push(g); const m = new Mesh(g, this.mat); m.castShadow = true; to.add(m); };
    // Trousers, one knee bent.
    const L = limb(0.062, 0.098, 0.92, 0.05); L.rotateZ(0.05); L.translate(0.13, 0, 0.06);
    const R = limb(0.062, 0.098, 0.92, 0.05); R.rotateZ(-0.05); R.translate(-0.13, 0, -0.1);
    const hips = tone(new SphereGeometry(0.17, 18, 12), 0.05); hips.scale(1.02, 0.75, 0.78); hips.translate(0, 0.94, -0.02);
    const s1 = tone(new BoxGeometry(0.1, 0.07, 0.27), 0.03, 0.15, 0.035, 0.12), s2 = tone(new BoxGeometry(0.1, 0.07, 0.27), 0.03, -0.15, 0.035, -0.04);
    add([L, R, hips, s1, s2], this.object);
    // Shirt. Narrow waist, square shoulders, a stomach.
    this.torso.position.set(0, 0.98, -0.02); this.object.add(this.torso);
    // Turned from a profile: belt, stomach, chest, trapezius. A shirt, not a barrel.
    const prof = [[0.001, -0.06], [0.148, -0.06], [0.158, 0.0], [0.168, 0.06], [0.17, 0.14], [0.182, 0.24], [0.2, 0.34], [0.205, 0.41], [0.19, 0.47], [0.14, 0.515], [0.075, 0.545], [0.05, 0.57]].map(([r, y]) => new Vector2(r, y));
    const chest = tone(new LatheGeometry(prof, 26), 0.8); chest.scale(1.02, 1, 0.68);
    const yoke = tone(new CapsuleGeometry(0.068, 0.25, 8, 16), 0.8); yoke.rotateZ(Math.PI / 2); yoke.translate(0, 0.455, 0);
    const belt = tone(new CylinderGeometry(0.163, 0.163, 0.035, 24, 1, true), 0.02, 0, -0.035, 0); belt.scale(1.04, 1, 0.72);
    const ball = tone(new SphereGeometry(0.064, 14, 10), 0.8, -0.2, 0.455, 0), elbow = tone(new SphereGeometry(0.044, 12, 8), 0.6, -0.288, 0.19, 0);
    const idle = tone(new SphereGeometry(0.042, 12, 8), 0.42); idle.scale(0.7, 1.25, 0.9); idle.translate(-0.3, -0.03, 0.17);
    const neck = tone(new CylinderGeometry(0.053, 0.06, 0.12, 12), 0.45, 0, 0.58, 0.01);
    const collar = tone(new CylinderGeometry(0.066, 0.078, 0.045, 14), 0.95, 0, 0.545, 0.01);
    const bow = tone(new BoxGeometry(0.11, 0.035, 0.03), 0.02, 0, 0.535, 0.09);
    const head = tone(new SphereGeometry(0.1, 20, 16), 0.42); head.scale(0.8, 1.16, 0.98); head.translate(0, 0.74, 0.03);
    const jaw = tone(new SphereGeometry(0.066, 14, 10), 0.42, 0, 0.675, 0.055), nose = tone(new SphereGeometry(0.019, 8, 6), 0.45, 0, 0.735, 0.135);
    const hair = tone(new SphereGeometry(0.106, 20, 10, 0, 6.2832, 0, 1.3), 0.08); hair.rotateX(-0.42); hair.scale(0.88, 1.15, 1.02); hair.translate(0, 0.752, 0.018);
    const ears = [-1, 1].map((k) => { const e = tone(new SphereGeometry(0.022, 8, 6), 0.4); e.scale(0.5, 1.2, 0.8); e.translate(k * 0.084, 0.73, 0.02); return e; });
    // The idle hand rests on the knee.
    const u = limb(0.044, 0.056, 0.29, 0.8); u.rotateZ(Math.PI - 0.3); u.translate(-0.2, 0.47, 0);
    const f = limb(0.028, 0.041, 0.26, 0.42); f.rotateX(Math.PI - 0.7); f.rotateZ(-0.05); f.translate(-0.285, 0.2, 0);
    add([chest, yoke, belt, ball, elbow, idle, neck, collar, bow, head, jaw, nose, hair, ...ears, u, f], this.torso);
    this.arm.position.set(0.2, 0.47, 0); this.torso.add(this.arm);
    add([limb(0.058, 0.046, 0.29, 0.8), tone(new SphereGeometry(0.066, 14, 10), 0.8), tone(new SphereGeometry(0.047, 12, 8), 0.8, 0, 0.29, 0)], this.arm);
    this.fore.position.set(0, 0.29, 0); this.arm.add(this.fore);
    const hand = tone(new SphereGeometry(0.045, 12, 8), 0.46); hand.scale(0.85, 1.15, 0.5); hand.translate(0, 0.3, 0);
    const finger = limb(0.012, 0.009, 0.1, 0.46); finger.translate(0.012, 0.32, 0);
    const cuff = tone(new CylinderGeometry(0.043, 0.043, 0.05, 12), 0.92, 0, 0.03, 0);
    add([limb(0.041, 0.027, 0.27, 0.44), cuff, hand, finger], this.fore);
    this.object.visible = false; scene.add(this.object);
  }

  /** Stand at x,z facing tx,tz and count over him. */
  update(on: boolean, dt: number, count: number, x: number, z: number, tx: number, tz: number): void {
    this.show = on ? Math.min(1, this.show + dt * 1.6) : 0;
    this.object.visible = on;
    if (!on) { this.n = 0; return; }
    if (count !== this.n) { this.n = count; this.swing = 1; }
    this.swing = Math.max(0, this.swing - dt * 2.1);
    const dx = tx - x, dz = tz - z, l = Math.hypot(dx, dz) || 1, e = 1 - this.show, q = e * e * 1.1;
    this.object.position.set(x - (dx / l) * q, 0, z - (dz / l) * q); this.object.rotation.y = Math.atan2(dx, dz);
    // Down on the beat, up between beats.
    const beat = 1 - this.swing, chop = beat < 0.3 ? 1 - (beat / 0.3) ** 2 : (beat - 0.3) / 0.7, up = chop * chop * (3 - 2 * chop);
    this.torso.rotation.x = 0.42 + (1 - up) * 0.1; this.torso.rotation.y = -0.12;
    this.arm.rotation.set(1.75 - up * 1.75, 0, -0.32 - up * 0.16); this.fore.rotation.set(0.12 + up * 0.36, 0, 0.1 + up * 0.22);
  }
  dispose(): void { for (const g of this.geo) g.dispose(); this.mat.dispose(); this.object.removeFromParent(); }
}
