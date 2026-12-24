/** The arm he is sure is coming: the same arm, developed as a negative in the other corner's ink. */
import { AdditiveBlending, BufferGeometry, Color, FrontSide, ShaderMaterial, SkinnedMesh, Sphere, Vector3 } from 'three';
import type { Punch } from '../../sim';
import { throwPose, markFor, LEAD_HAND } from './animator';
import type { Phantom } from './api';
import { STANCE } from './poses';
import { P, Solver } from './solver';
import type { Rig } from './rig';

const vert = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
varying vec3 vN; varying vec3 vV; varying float vA; varying vec3 vR;
uniform float uLead;
void main() {
  #include <skinbase_vertex>
  mat4 sk = boneMatX * skinWeight.x + boneMatY * skinWeight.y + boneMatZ * skinWeight.z + boneMatW * skinWeight.w;
  vec4 mv = modelViewMatrix * (sk * vec4(position, 1.0));
  vN = normalMatrix * (mat3(sk) * normal); vV = -mv.xyz; vR = position;
  // The throwing arm is certain, the other is a memory, the shoulders are breath.
  float s = position.x * uLead;
  vA = mix(0.10, 1.0, smoothstep(-0.02, 0.05, s)) * smoothstep(0.05, 0.22, dot(vec3(abs(position.x), position.yz) - vec3(0.182, 1.447, -0.018), vec3(0.7015, -0.7115, 0.0401)));
  gl_Position = projectionMatrix * mv;
}`;
const frag = /* glsl */ `
varying vec3 vN; varying vec3 vV; varying float vA; varying vec3 vR;
uniform vec3 uInk; uniform float uStrength;
void main() {
  vec3 n = normalize(vN), v = normalize(vV);
  float nv = abs(dot(n, v));
  float rim = pow(1.0 - nv, 1.8);
  float body = 0.30 + 0.16 * (n.y * 0.5 + 0.5);
  float a = (body + 1.5 * rim) * vA * uStrength;
  gl_FragColor = vec4(uInk * a, a);
}`;

export function buildPhantom(rig: Rig, color: number): Phantom {
  const src = rig.dressed.geometry, geo = new BufferGeometry();
  for (const k of ['position', 'normal', 'skinIndex', 'skinWeight']) geo.setAttribute(k, src.getAttribute(k));
  geo.setIndex(src.getIndex()); geo.setDrawRange(rig.dressed.arms.start, rig.dressed.arms.count);
  const solver = new Solver(rig.sculpt.head.joints, rig.southpaw);
  // Raw ink: the colour is a fixed print colour, not a lit surface.
  const ink = new Color(color);
  const mat = new ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: { uInk: { value: ink }, uStrength: { value: 0 }, uLead: { value: 1 } }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: FrontSide, toneMapped: false });
  const mesh = new SkinnedMesh(geo, mat);
  mesh.bindMode = 'detached'; mesh.skeleton = solver.sink; mesh.boundingSphere = new Sphere(new Vector3(0, 0.95, 0), 1.6); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.scale.setScalar(rig.scale); mesh.visible = false;
  const pose = STANCE.slice(), mark = new Vector3();
  return {
    object: mesh,
    set(punch: Punch, phase: number, strength: number): void {
      mesh.visible = strength > 0.004;
      if (!mesh.visible) return;
      markFor(punch, rig.home, rig.ribs, mark);
      throwPose(pose, punch, Math.max(0, Math.min(1, phase)), mark);
      solver.solve(pose);
      const h = LEAD_HAND(punch) ? 0 : 1;
      if (solver.short[h] > 0.002) { pose[P.z] += Math.min(0.22, solver.short[h] * 1.08) * Math.max(0, phase * 2 - 1); solver.solve(pose); }
      mat.uniforms.uStrength.value = strength; mat.uniforms.uLead.value = (h === 0 ? 1 : -1) * rig.sgn;
    },
    dispose(): void { geo.setIndex(null); for (const k of Object.keys(geo.attributes)) geo.deleteAttribute(k); geo.dispose(); mat.dispose(); solver.sink.dispose(); },
  };
}
