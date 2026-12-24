/** One program for both fighters: skin, sweat, leather, satin, hair and eyes, all grey. */
import * as THREE from 'three';
import type { Look } from '../../contracts';
import type { Sculpt } from './asset';

const vertex = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <fog_pars_vertex>
attribute vec4 tangent;
attribute vec4 aMat;
attribute vec3 aWince;
attribute vec3 aSwell;
uniform float uWince;
uniform float uSwell;
uniform vec3 uSway;
varying vec3 vViewPosition;
varying vec3 vN;
varying vec4 vT;
varying vec2 vUv2;
varying vec3 vRest;
flat varying float vMat;
void main() {
  vUv2 = uv;
  vRest = position;
  vMat = aMat.x;
  vec3 transformed = position + aWince * uWince + aSwell * uSwell;
  vec3 objectNormal = normal;
  vec3 objectTangent = tangent.xyz;
  #include <skinbase_vertex>
  mat4 sk = boneMatX * skinWeight.x + boneMatY * skinWeight.y + boneMatZ * skinWeight.z + boneMatW * skinWeight.w;
  transformed = (sk * vec4(transformed, 1.0)).xyz;
  objectNormal = mat3(sk) * objectNormal;
  objectTangent = mat3(sk) * objectTangent;
  if (aMat.x == 2.0) transformed += uSway * smoothstep(0.92, 0.62, position.y) * (0.75 + 0.25 * sin(position.x * 40.0 + position.z * 31.0));
  vec3 transformedNormal = normalMatrix * objectNormal;
  vN = transformedNormal;
  vT = vec4(normalMatrix * objectTangent, tangent.w);
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  vViewPosition = -mvPosition.xyz;
  vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
  #define HAS_NORMAL
  #include <shadowmap_vertex>
  #include <fog_vertex>
}`;

const fragment = /* glsl */ `
#include <common>
#include <dithering_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
varying vec3 vViewPosition;
varying vec3 vN;
varying vec4 vT;
varying vec2 vUv2;
varying vec3 vRest;
flat varying float vMat;
uniform sampler2D tA;      // normal.xy, occlusion, tone
uniform sampler2D tB;      // gloss, beard|paint, scalp|trim, bruise
uniform sampler2D tNoise;  // tiling: normal.xy, value, fine value
uniform float uSkin, uGlove, uTrunks, uTrim, uBoot, uHair, uBeard, uScalp, uCut, uDamage, uWet, uPattern, uTattoo;
uniform vec2 uGaze;
uniform float uOwn;

struct Surf { float albedo; float gloss; float tight; float broad; float wrap; float sheen; float ao; };

void RE_Direct_Boxer(const in IncidentLight l, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cc, const in Surf m, inout ReflectedLight r) {
  float nl = dot(n, l.direction);
  float w = saturate((nl + m.wrap) / (1.0 + m.wrap));
  w *= mix(1.0, w, 0.5);
  float ao = mix(m.ao, 1.0, 0.35 + 0.35 * saturate(nl));
  r.directDiffuse += l.color * (w * ao * m.albedo * RECIPROCAL_PI);
  float lit = saturate(nl * 4.0) * ao;
  vec3 h = normalize(l.direction + v);
  float nh = saturate(dot(n, h)), vh = saturate(dot(v, h));
  float f = 0.045 + 0.955 * pow(1.0 - vh, 5.0);
  float a = m.tight, b = 14.0;
  float s = m.gloss * (a + 8.0) * pow(nh, a) + m.broad * (b + 8.0) * pow(nh, b);
  float nv = saturate(dot(n, v));
  // Back lights catch the down and sweat at grazing angles: the bright edge of ringside photographs.
  float edge = pow(1.0 - nv, 3.0) * m.sheen * saturate(nl + 0.25);
  r.directSpecular += l.color * lit * (f * s * 0.0398 * (0.35 + nl)) + l.color * edge * ao * RECIPROCAL_PI;
}
void RE_IndirectDiffuse_Boxer(const in vec3 irradiance, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cc, const in Surf m, inout ReflectedLight r) {
  r.indirectDiffuse += irradiance * m.albedo * RECIPROCAL_PI * m.ao * m.ao;
}
#define RE_Direct RE_Direct_Boxer
#define RE_IndirectDiffuse RE_IndirectDiffuse_Boxer

float seg(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0.0, 1.0)); }

float anchor(vec2 p) { // sailor's anchor, in centimetres
  float d = abs(length(p - vec2(0.0, 3.1)) - 0.62) - 0.17;
  d = min(d, seg(p, vec2(0.0, 2.4), vec2(0.0, -2.6)) - 0.24);
  d = min(d, seg(p, vec2(-1.3, 1.7), vec2(1.3, 1.7)) - 0.19);
  float arc = abs(length(p - vec2(0.0, -0.2)) - 2.45) - 0.24;
  d = min(d, max(arc, p.y + 1.0));
  vec2 q = vec2(abs(p.x) - 2.35, p.y + 0.85);
  return min(d, max(abs(q.x) * 1.7 + q.y * 0.6 - 0.62, -q.y - 0.35));
}

void main() {
  vec3 N = normalize(vN);
  vec4 A = texture2D(tA, vUv2);
  vec4 B = texture2D(tB, vUv2);
  int id = int(vMat + 0.5);
  float dusk = 1.0;
  if (uOwn > 0.5 && id == 0) {
    // My own arms: the shoulder falls out of focus instead of ending in a cut edge.
    float along = dot(vec3(abs(vRest.x), vRest.yz) - vec3(0.182, 1.447, -0.018), vec3(0.7015, -0.7115, 0.0401));
    dusk = smoothstep(0.13, 0.42, along);
    if (along < 0.12 + 0.07 * fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))) discard;
  }
  Surf m;
  m.ao = A.z; m.sheen = 0.25; m.wrap = 0.12; m.tight = 90.0; m.broad = 0.12; m.gloss = 0.3; m.albedo = 0.5;
  float tone = A.w * 2.0;
  vec2 bend = A.xy * 2.0 - 1.0;
  vec3 R = vRest;
  float ax = abs(R.x);
  vec4 pore = texture2D(tNoise, id == 0 ? vUv2 * 34.0 : vUv2 * 22.0);

  if (id == 0) {
    float face = smoothstep(1.53, 1.58, R.y);
    float k = mix(mix(0.62, 1.12, uCut), 1.0, face);
    bend = bend * k;
    float alb = uSkin * mix(1.0, tone, 0.9);
    float stub = texture2D(tNoise, vUv2 * 61.0).w;
    float hairy = 0.0;
    if (uBeard > 0.5) hairy = max(hairy, B.y * (uBeard > 1.5 ? 0.94 : 0.42 + 0.35 * stub));
    hairy = max(hairy, B.z * uScalp * (0.86 + 0.2 * stub));
    float ha = uHair * (0.7 + 0.5 * stub);
    alb = mix(alb, ha, saturate(hairy));
    if (uTattoo > 0.5) {
      float ink = 0.0;
      if (uTattoo < 1.5) { ink = R.z > 0.02 ? smoothstep(0.10, -0.06, anchor(vec2(R.x - 0.094, R.y - 1.345) * 72.0)) : 0.0; }
      else if (R.x > 0.18) {
        vec3 q = R - vec3(0.182, 1.447, -0.018);
        float t = dot(q, vec3(0.7015, -0.7115, 0.0401)) * 100.0;
        float a = atan(q.z, dot(q, vec3(0.71, 0.70, 0.0))) * 3.0;
        float tri = abs(fract(a * 0.8) - 0.5) * 2.0;
        ink = smoothstep(0.12, 0.0, abs(t - 9.0) - 0.35) + smoothstep(0.12, 0.0, abs(t - 15.4) - 0.35);
        ink += smoothstep(0.1, -0.1, abs(t - 12.2) - 2.2 * tri + 0.1) * step(abs(t - 12.2), 2.35);
        ink += smoothstep(0.12, 0.0, abs(t - 17.0 - 0.5 * sin(a * 5.0)) - 0.22) + smoothstep(0.12, 0.0, abs(t - 7.2) - 0.14);
      }
      alb = mix(alb, uSkin * 0.18, saturate(ink) * 0.82);
    }
    // Punishment: bruises first, then the cut over the left eye and what runs from it.
    float br = B.w * uDamage;
    alb *= 1.0 - 0.55 * br;
    vec2 c = vec2((R.x - 0.047) * 1000.0, (R.y - 1.7035) * 1000.0);
    float gash = smoothstep(1.1, 0.2, abs(c.y + 0.010 * c.x * c.x - 0.12 * c.x)) * smoothstep(9.0, 6.0, abs(c.x));
    float runx = c.x - 3.0 - 2.0 * sin(c.y * 0.09) - 0.8 * pore.z;
    float run = smoothstep(2.4, 1.0, abs(runx)) * smoothstep(0.0, -3.0, c.y) * smoothstep(-20.0 - 70.0 * uDamage, -10.0 - 40.0 * uDamage, c.y);
    float blood = smoothstep(0.45, 0.75, uDamage) * max(gash, run) * step(0.0, R.z) * step(0.0, R.x);
    vec2 nb = vec2((R.x + 0.006) * 1000.0, (R.y - 1.638) * 1000.0);
    blood = max(blood, smoothstep(0.7, 0.95, uDamage) * smoothstep(2.6, 1.2, abs(nb.x + 0.6 * sin(nb.y * 0.5))) * smoothstep(4.0, 1.0, nb.y) * smoothstep(-15.0, -11.0, nb.y) * step(0.07, R.z));
    alb = mix(alb, 0.035, blood * 0.9);
    m.albedo = alb;
    float bare = 1.0 - saturate(hairy);
    float beads = smoothstep(0.60, 0.80, texture2D(tNoise, vUv2 * 15.0).z) * uWet;
    bend += (pore.xy * 2.0 - 1.0) * (0.10 + 0.16 * beads) * bare;
    m.gloss = (0.22 + 1.05 * B.x * B.x * 2.0 * (0.35 + 0.9 * uWet) + 0.8 * beads) * bare + 0.12 + blood * 0.8;
    m.tight = mix(34.0, 95.0, saturate(B.x * uWet + 0.25 * beads));
    m.broad = 0.34 * bare + 0.10;
    m.wrap = 0.20; m.sheen = 0.30 + 0.35 * uWet;
  } else if (id == 1) {
    m.albedo = mix(uGlove * tone, 0.72, B.y);
    m.albedo = mix(m.albedo, uGlove > 0.4 ? uGlove * 0.35 : 0.42, B.z * 0.9);
    bend += (pore.xy * 2.0 - 1.0) * 0.07;
    m.gloss = 0.35 + 2.1 * B.x * B.x; m.tight = 70.0; m.broad = 0.55 * B.x; m.sheen = 0.25;
  } else if (id == 2 || id == 7) {
    float t = uTrunks;
    float band = id == 2 ? B.z : smoothstep(1.252, 1.2505, R.y);
    if (id == 2) {
      float cx = 0.098 + (0.90 - R.y) * 0.126 * step(R.y, 0.9);
      float th = atan(ax - cx * smoothstep(0.98, 0.84, R.y), R.z - 0.002);
      float e = 0.012;
      if (uPattern > 0.5 && uPattern < 1.5) t = mix(t, uTrim, smoothstep(0.30 + e, 0.30, abs(th - 1.57)));
      else if (uPattern > 1.5 && uPattern < 2.5) t = mix(t, uTrim, smoothstep(0.668, 0.667, R.y));
      else if (uPattern > 2.5 && uPattern < 3.5) t = mix(t, uTrim, step(0.5, fract(floor(th * 3.0 + 60.0) * 0.5 + floor(R.y * 24.0) * 0.5)));
      else if (uPattern > 3.5) t = mix(t, uTrim, smoothstep(-0.0015, 0.0015, R.x));
    }
    t = mix(t, uTrim, band);
    m.albedo = t * tone;
    bend += (pore.xy * 2.0 - 1.0) * 0.05;
    m.gloss = 0.32 * (1.0 - 0.7 * band); m.tight = 22.0; m.broad = 0.85 * (1.0 - 0.6 * band); m.sheen = 0.55; m.wrap = 0.1;
  } else if (id == 3) {
    m.albedo = mix(uBoot * tone, 0.70 * mix(1.0, pore.z + 0.4, 0.4), B.y);
    m.gloss = 1.0 * B.x; m.tight = 60.0; m.broad = 0.5 * B.x; m.sheen = 0.2;
  } else if (id == 4) {
    float s1 = texture2D(tNoise, vec2(atan(R.x, max(R.y - 1.66, 0.01)) * 3.4, (R.z + R.y * 0.4) * 1.3)).w;
    float s2 = texture2D(tNoise, R.xy * 11.0 + R.z * 7.0).z;
    m.albedo = uHair * (0.45 + 0.65 * s1 + 0.25 * s2);
    N = normalize(N + (vec3(s1, s2, s1 * s2) - 0.45) * 0.35);
    m.ao = smoothstep(-0.2, 0.7, s1 * 0.5 + s2 * 0.5); m.gloss = 0.10; m.tight = 18.0; m.broad = 0.10; m.sheen = 0.02 + 0.12 * uHair;
    bend = vec2(0.0);
  } else if (id == 5) {
    vec3 c = vec3((ax - 0.032) * sign(R.x), R.y - 1.685, R.z - 0.070) / 0.0119;
    vec2 g = c.xy - uGaze;
    float d = length(g);
    float iris = smoothstep(0.50, 0.46, d);
    m.albedo = mix(0.60 - 0.30 * smoothstep(0.45, 1.0, abs(c.x)), 0.045 + 0.06 * smoothstep(0.24, 0.42, d), iris);
    m.albedo *= 1.0 - 0.75 * smoothstep(0.42, 0.47, d) * smoothstep(0.53, 0.48, d);
    m.albedo *= 1.0 - 0.97 * smoothstep(0.215, 0.185, d);
    m.gloss = 5.0; m.tight = 420.0; m.broad = 0.1; m.sheen = 0.0; m.ao = A.z * smoothstep(0.62, 0.15, c.y);
    bend = vec2(0.0);
  } else {
    m.albedo = 0.72; m.gloss = 1.2; m.tight = 80.0; m.ao = A.z * 0.8 + 0.1;
  }

  vec3 T = normalize(vT.xyz - N * dot(vT.xyz, N) + 1e-6);
  vec3 Bt = cross(N, T) * vT.w;
  if (id != 4) N = normalize(T * bend.x + Bt * bend.y + N * sqrt(max(0.05, 1.0 - dot(bend, bend))));
  vec3 normal = N;
  Surf material = m;
  ReflectedLight reflectedLight = ReflectedLight(vec3(0.0), vec3(0.0), vec3(0.0), vec3(0.0));
  #include <lights_fragment_begin>
  vec3 c3 = dusk * (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular);
  gl_FragColor = vec4(c3, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  #include <dithering_fragment>
}`;

let noise: THREE.DataTexture | null = null;
/** 128px tiling pore/strand noise, built once. */
function noiseTex(): THREE.DataTexture {
  if (noise) return noise;
  const n = 128, h = new Float32Array(n * n), f = new Float32Array(n * n);
  let seed = 91;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n * n; i++) f[i] = rnd();
  const at = (a: Float32Array, x: number, y: number) => a[((y + n) % n) * n + ((x + n) % n)];
  // Cellular pits: distance to scattered points, wrapped.
  const pts = Array.from({ length: 420 }, () => [rnd() * n, rnd() * n, 0.6 + rnd() * 0.8]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let d = 9;
    for (const p of pts) {
      let dx = Math.abs(p[0] - x), dy = Math.abs(p[1] - y);
      if (dx > n / 2) dx = n - dx; if (dy > n / 2) dy = n - dy;
      const q = (dx * dx + dy * dy) / p[2]; if (q < d * d) d = Math.sqrt(q);
    }
    h[y * n + x] = Math.min(1, d / 3.4);
  }
  const out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = (y * n + x) * 4;
    out[o] = 127.5 + 110 * (at(h, x - 1, y) - at(h, x + 1, y)); out[o + 1] = 127.5 + 110 * (at(h, x, y - 1) - at(h, x, y + 1));
    out[o + 2] = 255 * at(h, x, y);
    out[o + 3] = 255 * Math.min(1, Math.max(0, 0.5 + (at(f, x, y) + at(f, x + 1, y) + at(f, x, y + 1) + at(f, x + 1, y + 1) - 2) * 0.75));
  }
  noise = new THREE.DataTexture(out, n, n, THREE.RGBAFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.magFilter = THREE.LinearFilter; noise.minFilter = THREE.LinearMipmapLinearFilter;
  noise.generateMipmaps = true; noise.needsUpdate = true;
  return noise;
}

const PATTERN = { plain: 0, side: 1, band: 2, check: 3, split: 4 };

export type FighterUniforms = Record<string, THREE.IUniform>;

export function createMaterial(sc: Sculpt, look: Look): THREE.ShaderMaterial {
  const u: FighterUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog]);
  const add = (o: Record<string, unknown>) => { for (const k in o) u[k] = { value: o[k] }; };
  add({
    tA: sc.maps[0], tB: sc.maps[1], tNoise: noiseTex(),
    uSkin: look.skin, uGlove: look.gloveTone, uTrunks: look.trunks.tone, uTrim: look.trunks.trim, uBoot: look.bootTone, uHair: look.hairTone,
    uBeard: look.beard, uScalp: look.hair === 'bald' ? 0 : look.hair === 'mohawk' ? 0.75 : 1, uCut: look.cut, uDamage: 0, uWet: 0.6,
    uPattern: PATTERN[look.trunks.pattern], uTattoo: look.tattoo === 'chest' ? 1 : look.tattoo === 'sleeve' ? 2 : 0,
    uGaze: new THREE.Vector2(), uOwn: 0, uWince: 0, uSwell: 0, uSway: new THREE.Vector3(),
  });
  const m = new THREE.ShaderMaterial({ uniforms: u, vertexShader: vertex, fragmentShader: fragment, lights: true, fog: true, dithering: true });
  m.name = 'boxer';
  return m;
}
