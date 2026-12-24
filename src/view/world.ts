/** The hall: ring, ropes, lamps, smoke, house, press. Everything grey, everything instanced or merged. */
import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide,
  Group, HemisphereLight, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshDepthMaterial, MeshLambertMaterial, NormalBlending, PlaneGeometry, PointLight, RGBADepthPacking, Scene, ShaderMaterial, SpotLight, Vector2, Vector3, Vector4,
  type DataTexture, type IUniform, type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Quality } from '../contracts';
import { CROWD_COLS, CROWD_ROWS, canvasTexture, crowdTexture, pressTexture, rng, skirtTexture } from './textures';

/** Half-width of the rope square, and of the platform. */
export const ROPE = 2.95;
export const DECK = 3.5;
const SHADOW: Record<Quality, number> = { low: 768, medium: 1024, high: 2048 };
/** How far out along each axis the stools stand. */
export const CORNER = 2.38;
const FLOOR = -1.2;
const ROPE_Y = [0.48, 0.9, 1.32];
const grey = (l: number) => new Color().setScalar(l);

function tint<T extends BufferGeometry>(g: T, l: number): T {
  const n = g.getAttribute('position').count, a = new Float32Array(n * 3).fill(l);
  g.setAttribute('color', new BufferAttribute(a, 3));
  return g;
}

export interface Flash { t: number; power: number; idx: number }

export class World {
  readonly root = new Group();
  readonly key = new SpotLight(0xffffff, 5.6, 0, 0.62, 1, 0);
  readonly rim = new DirectionalLight(0xffffff, 3.4);
  readonly bounce = new HemisphereLight(0x080808, 0xb4b4b4, 1.0);
  private readonly bulb = new PointLight(0xffffff, 0, 0, 0.6);
  /** Per side of the ring: where along it, how far out, wobble amplitude, phase. */
  private readonly ropeU: Vector4[] = [0, 1, 2, 3].map(() => new Vector4(0, 0, 0, 0));
  private readonly ropeV = new Float32Array(4);
  private readonly ropeTarget = new Float32Array(4);
  private readonly crowdU: Record<string, IUniform>;
  private readonly smokeU: Record<string, IUniform>;
  private readonly coneU: Record<string, IUniform>;
  private readonly pressU: Record<string, IUniform>;
  private readonly flashU: Record<string, IUniform>;
  private readonly press: Vector3[] = [];
  private readonly flashes: Flash[] = [];
  private readonly smoke: Mesh;
  private readonly crowd: Mesh;
  private readonly crowdMax: number;
  private readonly trash: { dispose(): void }[] = [];
  private t = 0;
  readonly stools: Mesh;
  private cones: Mesh | null = null;
  excite = 0;
  /** Current flash illumination, 0..1+, for the post pass. */
  flashLevel = 0;
  private nextIdle = 2;
  private readonly rnd = rng(9);

  constructor(scene: Scene, noise: DataTexture, q: Quality) {
    scene.add(this.root);
    const keep = <T extends { dispose(): void }>(x: T): T => { this.trash.push(x); return x; };

    /* light */
    const k = this.key;
    k.castShadow = true;
    k.shadow.mapSize.setScalar(SHADOW[q]);
    k.shadow.camera.near = 2; k.shadow.camera.far = 9;
    k.shadow.bias = -0.0006; k.shadow.normalBias = 0.03; k.shadow.radius = 1.6; k.shadow.intensity = 0.9;
    this.root.add(k, k.target, this.rim, this.rim.target, this.bounce, this.bulb);

    /* canvas */
    const deckTex = keep(canvasTexture(q === 'high' ? 2048 : 1024));
    const deckMat = keep(new MeshLambertMaterial({ map: deckTex, color: grey(0.78) }));
    const noiseU = { value: noise };
    deckMat.onBeforeCompile = (s) => {
      s.uniforms.uNoise = noiseU;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vXZ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvXZ = position.xz;');
      // Close-up tooth so the canvas holds when the camera is lying on it.
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vXZ; uniform sampler2D uNoise;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec4 dn = texture2D(uNoise, vXZ * 2.7); vec4 df = texture2D(uNoise, vXZ * .31);
          float weave = sin(vXZ.x * 900.) * sin(vXZ.y * 900.);
          diffuseColor.rgb *= .72 + .4 * dn.a + .26 * (df.b - .5) + weave * .05;`);
    };
    const deckG = keep(new PlaneGeometry(DECK * 2, DECK * 2)); deckG.rotateX(-Math.PI / 2);
    const deck = new Mesh(deckG, deckMat); deck.receiveShadow = true; this.root.add(deck);

    /* skirt */
    const skirts: BufferGeometry[] = [];
    for (let i = 0; i < 4; i++) {
      const p = new PlaneGeometry(DECK * 2, -FLOOR); p.translate(0, FLOOR / 2, DECK); p.rotateY((i * Math.PI) / 2); skirts.push(p);
    }
    const skirtM = keep(new MeshBasicMaterial({ map: keep(skirtTexture()), color: grey(0.24) }));
    this.root.add(new Mesh(keep(mergeGeometries(skirts)), skirtM));

    /* posts, pads, turnbuckles, stools, lamp housing: one mesh */
    const bits: BufferGeometry[] = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const px = sx * (ROPE + 0.2), pz = sz * (ROPE + 0.2);
      const post = tint(new CylinderGeometry(0.05, 0.055, 1.56 - FLOOR, 12), 0.2); post.translate(px, (1.56 + FLOOR) / 2, pz); bits.push(post);
      const cap = tint(new CylinderGeometry(0.02, 0.062, 0.07, 12), 0.5); cap.translate(px, 1.59, pz); bits.push(cap);
      ROPE_Y.forEach((y) => {
        const pad = tint(new BoxGeometry(0.15, 0.2, 0.34, 1, 1, 1), 0.62); pad.rotateY((Math.PI / 4) * -sx * sz + Math.PI / 2);
        pad.translate(sx * (ROPE + 0.03), y, sz * (ROPE + 0.03)); bits.push(pad);
        const tb = tint(new CylinderGeometry(0.014, 0.014, 0.2, 6), 0.5); tb.rotateZ(Math.PI / 2); tb.rotateY(Math.PI / 4 * sx * sz); tb.translate(sx * (ROPE + 0.12), y, sz * (ROPE + 0.12)); bits.push(tb);
      });
    }
    const postMesh = new Mesh(keep(mergeGeometries(bits)), keep(new MeshLambertMaterial({ vertexColors: true })));
    postMesh.castShadow = postMesh.receiveShadow = true; this.root.add(postMesh);

    /* stools: only out between rounds */
    const st: BufferGeometry[] = [];
    for (const k of [-1, 1]) {
      const cx = k * (CORNER + 0.085), cz = cx;
      const seat = tint(new CylinderGeometry(0.17, 0.16, 0.045, 22), 0.34); seat.translate(cx, 0.437, cz); st.push(seat);
      for (let i = 0; i < 3; i++) { const leg = tint(new CylinderGeometry(0.014, 0.012, 0.45, 8), 0.3); leg.rotateX(0.22); leg.translate(0, 0.21, 0.13); leg.rotateY((i / 3) * Math.PI * 2 + 0.4); leg.translate(cx, 0, cz); st.push(leg); }
      const pail = tint(new CylinderGeometry(0.13, 0.1, 0.22, 20, 1), 0.42); pail.translate(cx - k * 0.52, 0.11, cz + k * 0.1); st.push(pail);
      const water = tint(new CylinderGeometry(0.115, 0.115, 0.005, 20), 0.03); water.translate(cx - k * 0.52, 0.221, cz + k * 0.1); st.push(water);
    }
    this.stools = new Mesh(keep(mergeGeometries(st)), postMesh.material); this.stools.castShadow = this.stools.receiveShadow = true; this.stools.visible = false; this.root.add(this.stools);

    this.root.add(this.buildRopes(q, keep));
    this.buildLamps(keep);

    /* volumetric light: a wide pyramid of haze and four thin shafts, seen from inside or out */
    this.coneU = { uNoise: noiseU, uT: { value: 0 }, uGain: { value: 1 } };
    if (q !== 'low') {
      const cones: BufferGeometry[] = [];
      const cone = (x: number, z: number, r0: number, r1: number, a: number, tx: number, tz: number) => {
        const H = 5.5, c = new CylinderGeometry(r0, r1, H, 44, 1, true); c.translate(0, -H / 2, 0);
        const p = c.getAttribute('position');
        for (let i = 0; i < p.count; i++) { const d = -p.getY(i) / H; p.setX(i, p.getX(i) + x + (tx - x) * d); p.setZ(i, p.getZ(i) + z + (tz - z) * d); p.setY(i, p.getY(i) + 5.45); }
        c.computeVertexNormals(); tint(c, a); cones.push(c);
      };
      cone(0, 0, 1.5, 4.3, 0.2, 0, 0);
      for (const [x, z] of [[-1, -0.55], [1, -0.55], [-1, 0.55], [1, 0.55]]) cone(x, z, 0.2, 1.05, 0.75, x * 1.7, z * 3);
      const m = keep(new ShaderMaterial({
        uniforms: this.coneU, transparent: true, depthWrite: false, side: BackSide, blending: AdditiveBlending,
        vertexShader: `attribute vec3 color; varying float vA; varying vec3 vN, vV, vW;
          void main(){ vA = color.r; vN = normalMatrix * normal; vec4 mv = modelViewMatrix * vec4(position,1.); vV = mv.xyz; vW = position; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform sampler2D uNoise; uniform float uT, uGain; varying float vA; varying vec3 vN, vV, vW;
          void main(){
            float f = abs(dot(normalize(vN), normalize(vV)));
            float h = clamp(vW.y / 5.45, 0., 1.);
            vec2 q = vec2(atan(vW.x, vW.z) * .32, vW.y * .16);
            float n = texture2D(uNoise, q + vec2(uT * .006, -uT * .011)).b * .7 + texture2D(uNoise, q * 2.3 - vec2(uT * .012, uT * .004)).a * .5;
            float a = f * f * f * smoothstep(.0, .5, h) * (.16 + 1.1 * h * h) * (.45 + n);
            gl_FragColor = vec4(vec3(a * vA * uGain * .2), 1.);
          }`,
      }));
      const mesh = new Mesh(keep(mergeGeometries(cones)), m); mesh.renderOrder = 6; mesh.frustumCulled = false; this.root.add(mesh); this.cones = mesh;
    }

    /* the house */
    this.crowdU = { uMap: { value: keep(crowdTexture(q === 'low' ? 48 : 80)) }, uT: { value: 0 }, uExcite: { value: 0 }, uFlash: { value: 0 }, uGrid: { value: new Vector2(CROWD_COLS, CROWD_ROWS) } };
    const built = this.buildCrowd(q, keep); this.crowd = built.mesh; this.crowdMax = built.n;
    this.root.add(this.crowd);

    /* press row */
    this.pressU = { uMap: { value: keep(pressTexture()) }, uFlash: { value: 0 } };
    this.flashU = { uF: { value: [new Vector4(), new Vector4(), new Vector4(), new Vector4()] }, uAspect: { value: 1 } };
    this.buildPress(keep);

    /* smoke */
    this.smokeU = { uNoise: noiseU, uT: { value: 0 }, uFlash: { value: 0 } };
    this.smoke = this.buildSmoke(q, keep); this.root.add(this.smoke);
  }

  private buildRopes(q: Quality, keep: <T extends { dispose(): void }>(x: T) => T): InstancedMesh {
    const seg = q === 'low' ? 28 : 56;
    const g = keep(new CylinderGeometry(0.019, 0.019, 1, q === 'low' ? 6 : 9, seg, true)); g.rotateZ(Math.PI / 2);
    const info = new Float32Array(24);
    const mat = keep(new MeshLambertMaterial({ color: grey(0.92) }));
    const depth = keep(new MeshDepthMaterial({ depthPacking: RGBADepthPacking }));
    const uni = { value: this.ropeU };
    const patch = (s: { uniforms: Record<string, IUniform>; vertexShader: string }) => {
      s.uniforms.uRope = uni;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute vec2 aRope; uniform vec4 uRope[4]; varying float vAlong;`)
        .replace('#include <begin_vertex>', `
        vec4 R = uRope[int(aRope.x + .5)];
        float u = position.x * 2.;                         // -1..1 along the side
        float len = ${(ROPE * 2).toFixed(3)};
        vec3 transformed = vec3(position.x * len, position.y, position.z);
        vAlong = position.x * len;
        float ends = 1. - u * u;
        float share = 1. - .28 * abs(aRope.y - 1.35);      // the middle and top ropes take the weight
        float d = u < R.x ? (u + 1.) / (R.x + 1.) : (1. - u) / (1. - R.x);
        d = mix(d, smoothstep(0., 1., d), .55);
        transformed.z += d * R.y * share;
        transformed.y -= .035 * ends * (1.2 - .25 * aRope.y) + d * abs(R.y) * .16;
        float w = sin(u * 3.14159 * 1.) * sin(R.w * 1.7 + aRope.y) + cos(u * 1.5708) * sin(R.w + aRope.y * 1.9);
        transformed.y += w * R.z * .5; transformed.z += w * R.z * .4;`);
    };
    mat.onBeforeCompile = (s) => {
      patch(s);
      // Friction tape: spiral wrap, dirt where hands go.
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vAlong;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float tp = fract(vAlong * 9.); diffuseColor.rgb *= .8 + .2 * smoothstep(0., .12, tp) * smoothstep(1., .8, tp);
          diffuseColor.rgb *= .86 + .14 * sin(vAlong * 3.1) * sin(vAlong * 7.7);`);
    };
    depth.onBeforeCompile = patch;
    const mesh = new InstancedMesh(g, mat, 12), m = new Matrix4(), tr = new Matrix4();
    let i = 0;
    for (let s = 0; s < 4; s++) for (let r = 0; r < 3; r++, i++) {
      m.makeRotationY((s * Math.PI) / 2).multiply(tr.makeTranslation(0, ROPE_Y[r], ROPE));
      mesh.setMatrixAt(i, m); info[i * 2] = s; info[i * 2 + 1] = r;
    }
    g.setAttribute('aRope', new InstancedBufferAttribute(info, 2));
    mesh.customDepthMaterial = depth; mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    this.trash.push({ dispose: () => mesh.dispose() });
    return mesh;
  }

  private buildLamps(keep: <T extends { dispose(): void }>(x: T) => T): void {
    // The canopy over a fight-club ring: a steel frame, two rows of enamel reflectors, cables into the dark.
    const parts: BufferGeometry[] = [], glow: BufferGeometry[] = [], Y = 5.75;
    const bar = (w: number, h: number, d: number, x: number, y: number, z: number, l = 0.1) => { const b = tint(new BoxGeometry(w, h, d), l); b.translate(x, y, z); parts.push(b); };
    for (const z of [-0.75, 0.75]) bar(3.3, 0.06, 0.06, 0, Y + 0.3, z);
    for (const x of [-1.6, 0, 1.6]) bar(0.06, 0.06, 1.56, x, Y + 0.3, 0);
    for (const x of [-1.6, 1.6]) for (const z of [-0.75, 0.75]) bar(0.018, 4, 0.018, x, Y + 2.3, z, 0.07);
    for (let i = 0; i < 8; i++) {
      const x = -1.35 + (i % 4) * 0.9, z = i < 4 ? -0.75 : 0.75;
      const shade = tint(new CylinderGeometry(0.07, 0.31, 0.26, 20, 1, true), 0.13); shade.translate(x, Y + 0.13, z); parts.push(shade);
      const disc = tint(new CylinderGeometry(0.27, 0.27, 0.01, 20, 1), 1); disc.translate(x, Y + 0.03, z); glow.push(disc);
    }
    const m = new Mesh(keep(mergeGeometries(parts)), keep(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })));
    const lamp = keep(new MeshBasicMaterial({ color: grey(9) }));
    this.root.add(m, new Mesh(keep(mergeGeometries(glow)), lamp));
  }

  private buildCrowd(q: Quality, keep: <T extends { dispose(): void }>(x: T) => T): { mesh: Mesh; n: number } {
    const r = rng(1951), rows = q === 'low' ? 8 : 13;
    const pos: number[] = [], seed: number[] = [];
    // Outer rows first: that is back-to-front from anywhere the camera stands.
    for (let row = rows - 1; row >= 0; row--) {
      const h = 5.35 + row * 0.84, y = FLOOR + 0.64 + row * row * 0.021 + row * 0.14, gap = 0.6 + row * 0.012;
      for (let s = 0; s < 4; s++) {
        const n = Math.floor((h * 2) / gap);
        for (let i = 0; i < n; i++) {
          if (row > 1 && Math.abs(i / n - 0.5) < 0.028) continue; // aisle
          const u = -h + (i + 0.5 + (r() - 0.5) * 0.35) * ((h * 2) / n), v = h + (r() - 0.5) * 0.2;
          const x = s === 0 ? u : s === 1 ? v : s === 2 ? -u : -v, z = s === 0 ? v : s === 1 ? -u : s === 2 ? -v : u;
          pos.push(x, y + (r() - 0.5) * 0.12, z);
          seed.push(Math.floor(r() * CROWD_COLS * 2), r() * 6.283, 0.92 + r() * 0.16, r());
        }
      }
    }
    const g = keep(new InstancedBufferGeometry()), b = new PlaneGeometry(1, 1); b.translate(0, 0.5, 0);
    g.index = b.index; g.setAttribute('position', b.getAttribute('position')); g.setAttribute('uv', b.getAttribute('uv'));
    g.setAttribute('iPos', new InstancedBufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('iSeed', new InstancedBufferAttribute(new Float32Array(seed), 4));
    const n = pos.length / 3; g.instanceCount = n;
    const m = keep(new ShaderMaterial({
      uniforms: this.crowdU, transparent: true, depthWrite: false, blending: NormalBlending,
      vertexShader: `attribute vec3 iPos; attribute vec4 iSeed; uniform float uT, uExcite; uniform vec2 uGrid;
        varying vec2 vUv; varying float vFront, vFall;
        void main(){
          float ex = smoothstep(iSeed.w, iSeed.w + .18, uExcite);
          float up = step(.5, ex);
          vec3 p = iPos;
          float t = uT * (.5 + iSeed.w * .6) + iSeed.y;
          vec2 sway = vec2(sin(t) * .03 + sin(t * 2.7) * .012, 0.);
          p.y += up * (.3 + .1 * abs(sin(uT * (5. + iSeed.w * 3.) + iSeed.y))) + ex * .05 * sin(uT * 7. + iSeed.y);
          vec3 toC = cameraPosition - p; vec2 d = normalize(toC.xz);
          vec3 right = vec3(d.y, 0., -d.x);
          float flip = step(.5, fract(iSeed.y * 3.7)) * 2. - 1.;
          vec2 q = position.xy; q.x += sway.x * q.y;
          vec3 w = p + right * q.x * 1.02 * iSeed.z + vec3(0., q.y * 1.02 * iSeed.z, 0.);
          float cell = up > .5 ? 16. + mod(iSeed.x, 8.) : iSeed.x;
          vec2 c = vec2(mod(cell, 8.), floor(cell / 8.));
          vec2 u = uv; u.x = flip > 0. ? u.x : 1. - u.x;
          vUv = (vec2(c.x, uGrid.y - 1. - c.y) + u) / uGrid;
          float R = max(abs(iPos.x), abs(iPos.z));
          vFront = dot(d, normalize(-iPos.xz));
          vFall = exp(-(R - 5.) * .42) * (.35 + .8 * iSeed.w * iSeed.w);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }`,
      fragmentShader: `uniform sampler2D uMap; uniform float uFlash; varying vec2 vUv; varying float vFront, vFall;
        void main(){
          vec4 t = texture2D(uMap, vUv); if (t.a < .02) discard;
          float above = texture2D(uMap, vUv + vec2(0., .012)).a;
          float rim = clamp(t.a - above, 0., 1.);
          float f = smoothstep(-.25, .75, vFront);
          float l = t.r * vFall * mix(.0, .34, f) + rim * vFall * mix(.75, .12, f) + t.r * uFlash * mix(.02, .5, f) * vFall;
          gl_FragColor = vec4(vec3(l), t.a);
        }`,
    }));
    const mesh = new Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 1;
    return { mesh, n };
  }

  private buildPress(keep: <T extends { dispose(): void }>(x: T) => T): void {
    const r = rng(4), pos: number[] = [], seed: number[] = [];
    for (let s = 0; s < 4; s++) for (const u of [-2.1, -0.75, 0.9, 2.2]) {
      const a = u + (r() - 0.5) * 0.5, h = DECK + 0.34;
      const x = s === 0 ? a : s === 1 ? h : s === 2 ? -a : -h, z = s === 0 ? h : s === 1 ? -a : s === 2 ? -h : a;
      pos.push(x, -0.74, z); seed.push(r() < 0.5 ? 0 : 1, r() * 6.28);
      this.press.push(new Vector3(x, 0.3, z));
    }
    const g = keep(new InstancedBufferGeometry()), b = new PlaneGeometry(1, 1); b.translate(0, 0.5, 0);
    g.index = b.index; g.setAttribute('position', b.getAttribute('position')); g.setAttribute('uv', b.getAttribute('uv'));
    g.setAttribute('iPos', new InstancedBufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('iSeed', new InstancedBufferAttribute(new Float32Array(seed), 2));
    g.instanceCount = pos.length / 3;
    const m = keep(new ShaderMaterial({
      uniforms: this.pressU, transparent: true, depthWrite: false,
      vertexShader: `attribute vec3 iPos; attribute vec2 iSeed; varying vec2 vUv; varying float vFront;
        void main(){ vec3 toC = cameraPosition - iPos; vec2 d = normalize(toC.xz); vec3 right = vec3(d.y, 0., -d.x);
          vUv = vec2((uv.x + iSeed.x) * .5, uv.y); vFront = dot(d, normalize(-iPos.xz)) * smoothstep(.9, 1.8, length(toC));
          vec3 w = iPos + right * position.x * 1.14 + vec3(0., position.y * 1.14, 0.); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
      fragmentShader: `uniform sampler2D uMap; uniform float uFlash; varying vec2 vUv; varying float vFront;
        void main(){ vec4 t = texture2D(uMap, vUv); if (t.a < .02) discard; float rim = clamp(t.a - texture2D(uMap, vUv + vec2(0., .014)).a, 0., 1.);
          float f = smoothstep(-.1, .7, vFront); gl_FragColor = vec4(vec3(t.r * f * (.32 + uFlash * .6) + rim * mix(.5, .1, f)), t.a); }`,
    }));
    const mesh = new Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 3; this.root.add(mesh);

    // The bulbs themselves: up to four alight at once, star-shaped through the taking lens.
    const fg = keep(new InstancedBufferGeometry()), fb = new PlaneGeometry(2, 2);
    fg.index = fb.index; fg.setAttribute('position', fb.getAttribute('position'));
    fg.setAttribute('iIdx', new InstancedBufferAttribute(new Float32Array([0, 1, 2, 3]), 1)); fg.instanceCount = 4;
    const fm = keep(new ShaderMaterial({
      uniforms: this.flashU, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: `attribute float iIdx; uniform vec4 uF[4]; uniform float uAspect; varying vec2 vP; varying float vI;
        void main(){ vec4 F = uF[int(iIdx + .5)]; vI = F.w; vP = position.xy; vec4 c = projectionMatrix * viewMatrix * vec4(F.xyz, 1.);
          float s = .16 + .5 * min(1., F.w); c.xy += position.xy * vec2(1. / max(1., uAspect), min(1., uAspect)) * s * c.w * min(1., 5. / max(1., c.w));
          gl_Position = F.w > .001 ? c : vec4(2., 2., 2., 1.); }`,
      fragmentShader: `varying vec2 vP; varying float vI;
        void main(){ float r = length(vP); float core = exp(-r * r * 90.) * 14.; float halo = exp(-r * 5.) * 1.1;
          vec2 a = abs(vP); float star = exp(-a.x * 60.) * exp(-a.y * 4.) + exp(-a.y * 60.) * exp(-a.x * 4.);
          float ring = exp(-pow((r - .34) * 26., 2.)) * .12;
          float l = (core + halo + star * 1.2 + ring) * vI * smoothstep(1., .55, r); gl_FragColor = vec4(vec3(l), 1.); }`,
    }));
    const fmesh = new Mesh(fg, fm); fmesh.frustumCulled = false; fmesh.renderOrder = 9; this.root.add(fmesh);
  }

  private buildSmoke(q: Quality, keep: <T extends { dispose(): void }>(x: T) => T): Mesh {
    const r = rng(21), n = q === 'low' ? 5 : q === 'medium' ? 9 : 12, pos: number[] = [], seed: number[] = [];
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2 + r() * 0.3, d = 4.6 + r() * 1.6;
      pos.push(Math.sin(th) * d, 1.4 + r() * 1.7, Math.cos(th) * d); seed.push(r(), 4.4 + r() * 2.4, 0.6 + r() * 0.5, r() * 10);
    }
    const g = keep(new InstancedBufferGeometry()), b = new PlaneGeometry(1, 1);
    g.index = b.index; g.setAttribute('position', b.getAttribute('position')); g.setAttribute('uv', b.getAttribute('uv'));
    g.setAttribute('iPos', new InstancedBufferAttribute(new Float32Array(pos), 3)); g.setAttribute('iSeed', new InstancedBufferAttribute(new Float32Array(seed), 4)); g.instanceCount = n;
    const m = keep(new ShaderMaterial({
      uniforms: this.smokeU, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: `attribute vec3 iPos; attribute vec4 iSeed; uniform float uT; varying vec2 vUv, vP; varying float vK;
        void main(){ vec3 p = iPos + vec3(sin(uT * .05 + iSeed.w), sin(uT * .07 + iSeed.w * 2.) * .3, cos(uT * .04 + iSeed.w)) * .5;
          vec3 toC = cameraPosition - p; vec2 d = normalize(toC.xz); vec3 right = vec3(d.y, 0., -d.x);
          vec3 w = p + right * position.x * iSeed.y * 1.5 + vec3(0., position.y * iSeed.y * .8, 0.);
          vP = position.xy * 2.; vUv = uv * vec2(.42, .5) + iSeed.xw * .37 + vec2(uT * .006, -uT * .004);
          vK = iSeed.z * smoothstep(1.6, 4.6, length(toC)) * smoothstep(-.2, .5, dot(d, normalize(-iPos.xz)));
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
      fragmentShader: `uniform sampler2D uNoise; uniform float uT, uFlash; varying vec2 vUv, vP; varying float vK;
        void main(){ float a = texture2D(uNoise, vUv).b, b = texture2D(uNoise, vUv * 2.1 + vec2(-uT * .009, uT * .005)).a;
          float s = smoothstep(.2, .95, a * .72 + b * .32); s *= s; float e = smoothstep(1., .25, length(vP));
          gl_FragColor = vec4(vec3(s * e * vK * (.075 + uFlash * .16)), 1.); }`,
    }));
    const mesh = new Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5;
    return mesh;
  }

  setQuality(q: Quality): void {
    const s = SHADOW[q];
    if (this.key.shadow.mapSize.x !== s) { this.key.shadow.mapSize.setScalar(s); this.key.shadow.map?.dispose(); this.key.shadow.map = null; }
    (this.crowd.geometry as InstancedBufferGeometry).instanceCount = this.crowdMax;
    // Big soft transparent layers are what a phone chokes on.
    if (this.cones) this.cones.visible = q !== 'low';
    const g = this.smoke.geometry as InstancedBufferGeometry; g.instanceCount = Math.min(g.getAttribute('iPos').count, q === 'low' ? 5 : 12);
  }

  /** Lean on a side of the ring. side: 0 +z, 1 +x, 2 -z, 3 -x. u in -1..1 along it, out in metres. */
  lean(side: number, u: number, out: number): void {
    this.ropeTarget[side] = out;
    this.ropeU[side].x = Math.max(-0.9, Math.min(0.9, u));
  }
  twang(side: number, amp: number): void { this.ropeV[side] += amp * 6; this.ropeU[side].z = Math.min(0.09, this.ropeU[side].z + amp * 0.12); }

  /** Pop a bulb. near: prefer a pressman facing this camera. */
  flash(power: number, cam?: Vector3): void {
    let best = Math.floor(this.rnd() * this.press.length);
    if (cam) {
      // Straight into our lens would blind the player: take one across the ring but off axis.
      let s = -1;
      for (let i = 0; i < 5; i++) {
        const j = Math.floor(this.rnd() * this.press.length), d = this.press[j].distanceTo(cam);
        if (d > s) { s = d; best = j; }
      }
    }
    if (this.flashes.length < 4) this.flashes.push({ t: 0, power, idx: best });
  }
  clearFlashes(): void { this.flashes.length = 0; }

  update(dt: number, aspect: number): void {
    this.t += dt;
    this.crowdU.uT.value = this.smokeU.uT.value = this.coneU.uT.value = this.t;
    this.flashU.uAspect.value = aspect;
    this.excite = Math.max(0, this.excite - dt * 0.42);
    this.crowdU.uExcite.value = this.excite;

    for (let i = 0; i < 4; i++) {
      const R = this.ropeU[i], sub = Math.min(dt, 0.05) / 2;
      for (let k = 0; k < 2; k++) { this.ropeV[i] += ((this.ropeTarget[i] - R.y) * 190 - this.ropeV[i] * 9) * sub; R.y += this.ropeV[i] * sub; }
      R.y = Math.max(-0.2, Math.min(0.62, R.y));
      R.w += dt * 34; R.z = Math.max(0, R.z * Math.exp(-dt * 2.4) + Math.min(0.02, Math.abs(this.ropeV[i]) * 0.0015) * dt * 8);
    }

    // A bored pressman every few seconds.
    this.nextIdle -= dt;
    if (this.nextIdle < 0) { this.nextIdle = 1.6 + this.rnd() * 4.5; this.flash(0.3 + this.rnd() * 0.25); }
    let level = 0, lead = -1, leadL = 0;
    const F = this.flashU.uF.value as Vector4[];
    for (let i = this.flashes.length - 1; i >= 0; i--) { const f = this.flashes[i]; f.t += dt; if (f.t > 0.36) this.flashes.splice(i, 1); }
    for (let i = 0; i < 4; i++) {
      const f = this.flashes[i];
      if (!f) { F[i].w = 0; continue; }
      const l = f.power * (f.t < 0.045 ? 1 : Math.exp(-(f.t - 0.045) * 13)), p = this.press[f.idx];
      F[i].set(p.x, p.y, p.z, l); level += l;
      if (l > leadL) { leadL = l; lead = f.idx; }
    }
    this.flashLevel = Math.min(1.6, level);
    this.crowdU.uFlash.value = this.pressU.uFlash.value = this.smokeU.uFlash.value = this.flashLevel;
    if (lead >= 0 && !this.fixed) { const p = this.press[lead]; this.bulb.position.set(p.x * 1.04, 0.95, p.z * 1.04); }
    this.bulb.intensity = this.fixed || leadL * 5.5;
  }

  private fixed = 0;
  /** A flashgun placed by hand (the photograph). null returns the bulb to the press row. */
  studio(at: Vector3 | null, power: number): void { this.fixed = at ? power : 0; if (at) { this.bulb.position.copy(at); this.bulb.intensity = power; this.crowdU.uFlash.value = this.pressU.uFlash.value = 0.25; } }

  /** Cone brightness: the camera inside the light sees less of it. */
  haze(gain: number): void { this.coneU.uGain.value = gain; }

  dispose(): void { for (const t of this.trash) t.dispose(); this.key.dispose(); this.rim.dispose(); this.bounce.dispose(); this.bulb.dispose(); this.root.removeFromParent(); }
}
