/** Sweat, dust and the splinters of a wrong belief. One draw call; ballistics live in the vertex shader. */
import { AdditiveBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, type Scene, type Vector3 } from 'three';

const N = 320;
export const SWEAT = 0, DUST = 1, RED = 2, BLUE = 3;

export class Effects {
  private readonly a: InstancedBufferAttribute; // origin, birth
  private readonly b: InstancedBufferAttribute; // velocity, kind
  private readonly c: InstancedBufferAttribute; // size, life, seed
  private readonly mat: ShaderMaterial;
  private readonly mesh: Mesh;
  private head = 0;
  t = 0;

  constructor(scene: Scene) {
    const g = new InstancedBufferGeometry(), q = new PlaneGeometry(2, 2);
    g.index = q.index; g.setAttribute('position', q.getAttribute('position'));
    const at = (n: number, name: string) => { const x = new InstancedBufferAttribute(new Float32Array(N * n), n); x.setUsage(DynamicDrawUsage); g.setAttribute(name, x); return x; };
    this.a = at(4, 'aA'); this.b = at(4, 'aB'); this.c = at(3, 'aC'); g.instanceCount = N;
    for (let i = 0; i < N; i++) this.a.setW(i, -99);
    this.mat = new ShaderMaterial({
      uniforms: { uT: { value: 0 } }, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: `attribute vec4 aA, aB; attribute vec3 aC; uniform float uT; varying vec2 vP; varying vec4 vC; varying float vK, vS;
        void main(){
          float age = uT - aA.w, k = age / aC.y; vK = aB.w; vP = position.xy; vS = aC.z;
          if (k < 0. || k > 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          float drag = aB.w == 1. ? 2.6 : aB.w == 0. ? 1.7 : 2.2, G = aB.w == 1. ? -.12 : aB.w == 0. ? 7.5 : 2.;
          float e = (1. - exp(-drag * age)) / drag;
          vec3 p = aA.xyz + aB.xyz * e - vec3(0., .5 * G * age * age, 0.); vec3 v = aB.xyz * exp(-drag * age) - vec3(0., G * age, 0.);
          if (aB.w != 1.) p.y = max(p.y, .008);
          vec4 mv = viewMatrix * vec4(p, 1.); vec3 vv = (viewMatrix * vec4(v, 0.)).xyz;
          vec2 d = length(vv.xy) > .001 ? normalize(vv.xy) : vec2(0., 1.); float sp = min(length(vv.xy), 5.);
          float s = aC.x; vec2 off;
          if (aB.w == 1.) { s *= 1. + k * 3.2; off = position.xy * s; }
          else if (aB.w == 0.) { off = d * position.y * s * (1. + sp * 1.9) + vec2(-d.y, d.x) * position.x * s; }
          else { float r = aC.z * 6.28 + age * (aC.z - .5) * 26.; mat2 R = mat2(cos(r), -sin(r), sin(r), cos(r)); off = R * (position.xy * vec2(.42 + aC.z * .5, 1.) * s) * vec2(1., cos(age * 13. + aC.z * 9.)); }
          if (aB.w != 1.) off *= smoothstep(.12, .95, -mv.z);
          mv.xy += off; gl_Position = projectionMatrix * mv;
          float f = 1. - k; vC = vec4(aB.w == 2. ? vec3(1., .0242, .0116) : aB.w == 3. ? vec3(.0137, .1046, 1.) : vec3(1.), aB.w == 1. ? f * f * min(1., k * 9.) : min(1., f * 2.2));
        }`,
      fragmentShader: `varying vec2 vP; varying vec4 vC; varying float vK, vS;
        void main(){ float r = length(vP); float a;
          if (vK == 1.) a = exp(-r * r * 3.2) * smoothstep(1., .5, r) * .1;
          else if (vK == 0.) a = smoothstep(1., .1, r) * 1.5;
          else { float e = abs(vP.x) * .9 + abs(vP.y + vP.x * (vS - .5)) ; a = smoothstep(1., .86, e) * 1.3; }
          gl_FragColor = vec4(vC.rgb * a * vC.a, 1.); }`,
    });
    this.mesh = new Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 8; scene.add(this.mesh);
  }

  private put(x: number, y: number, z: number, vx: number, vy: number, vz: number, kind: number, size: number, life: number, delay = 0): void {
    const i = this.head; this.head = (i + 1) % N;
    this.a.setXYZW(i, x, y, z, this.t + delay); this.b.setXYZW(i, vx, vy, vz, kind); this.c.setXYZ(i, size, life, Math.random());
    this.a.needsUpdate = this.b.needsUpdate = this.c.needsUpdate = true;
  }

  /** Off a jaw, away from the glove. dir is the direction the punch travels. */
  sweat(at: Vector3, dx: number, dy: number, dz: number, amount: number): void {
    const n = Math.round(10 + amount * 62);
    for (let i = 0; i < n; i++) {
      const s = (0.5 + Math.random() * 2.6) * (0.55 + amount * 0.75), sp = 0.62;
      const rx = Math.random() - 0.5, ry = Math.random() - 0.35, rz = Math.random() - 0.5;
      this.put(at.x + rx * 0.13, at.y + ry * 0.16, at.z + rz * 0.13, dx * s + rx * s * sp * 2.2, dy * s + ry * s * 1.5 + 0.5, dz * s + rz * s * sp * 2.2, SWEAT, 0.0016 + Math.random() * Math.random() * 0.006, 0.35 + Math.random() * 0.5);
    }
  }
  dust(x: number, z: number, amount: number): void {
    const n = Math.round(14 * amount) + 4;
    for (let i = 0; i < n; i++) { const th = Math.random() * 6.283, s = 0.5 + Math.random() * 1.3; this.put(x + Math.cos(th) * 0.25, 0.04, z + Math.sin(th) * 0.25, Math.cos(th) * s, 0.25 + Math.random() * 0.5, Math.sin(th) * s, DUST, 0.12 + Math.random() * 0.16, 0.9 + Math.random() * 0.9); }
  }
  /** What he was sure of, in pieces. */
  shards(at: Vector3, dx: number, dy: number, dz: number, kind: number, amount: number): void {
    const n = Math.round(14 + amount * 46);
    for (let i = 0; i < n; i++) {
      const t = Math.random(), rx = Math.random() - 0.5, ry = Math.random() - 0.5, rz = Math.random() - 0.5, s = 0.8 + Math.random() * 2.4;
      this.put(at.x - dx * t * 0.55 + rx * 0.16, at.y - dy * t * 0.4 + ry * 0.16, at.z - dz * t * 0.55 + rz * 0.16, rx * s * 2.4 + dx * 0.4, ry * s * 2.2 + 0.4, rz * s * 2.4 + dz * 0.4, kind, 0.006 + Math.random() * Math.random() * 0.032, 0.3 + Math.random() * 0.5);
    }
  }
  clear(): void { for (let i = 0; i < N; i++) this.a.setW(i, -99); this.a.needsUpdate = true; }
  update(dt: number): void { this.t += dt; this.mat.uniforms.uT.value = this.t; }
  dispose(): void { this.mesh.geometry.dispose(); this.mat.dispose(); this.mesh.removeFromParent(); }
}
