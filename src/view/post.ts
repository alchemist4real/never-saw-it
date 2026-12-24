/**
 * The darkroom. The scene is rendered grey plus pure spot colour; here the two are separated into a silver
 * plate (tone curve, halation, grain) and two ink plates (red, blue) that never touch the tone curve,
 * so a belief is always printed in exactly its corner's ink.
 */
import {
  HalfFloatType, LinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, RGBAFormat, Scene, ShaderMaterial, UnsignedByteType, Vector2, Vector4,
  WebGLRenderTarget, type Camera, type DataTexture, type IUniform, type WebGLRenderer,
} from 'three';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

export interface Look2D {
  /** 0..1 impact: contrast and zoom punch. */ kick: number;
  /** 0..1 how much of the world I have lost at the edges. */ tunnel: number;
  /** 0..1 double vision. */ ghost: number;
  /** 0..1 white frame. */ white: number;
  /** 0..1 black. */ dark: number;
  /** 0..1 old print: scratches, heavier weave. */ age: number;
  /** ink strength, 0 for the press photograph */ ink: number;
  /** burn progress of the red and blue plates, 0 = whole */ tearR: number; tearB: number;
  exposure: number;
  /** extra darkness on the silver plate only, so a phantom can burn in a black frame */ silver: number;
  /** Which ink is my own reflexes: engraved in line, not in dots. -1 none. */ mine: number;
}
export const neutralLook = (): Look2D => ({ kick: 0, tunnel: 0, ghost: 0, white: 0, dark: 0, age: 0, ink: 1, tearR: 0, tearB: 0, exposure: 1, silver: 0, mine: -1 });

export class Post {
  private rt: WebGLRenderTarget;
  private a: WebGLRenderTarget;
  private b: WebGLRenderTarget;
  private readonly cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new Mesh(new PlaneGeometry(2, 2));
  private readonly scene = new Scene();
  private readonly prep: ShaderMaterial;
  private readonly blur: ShaderMaterial;
  private readonly comp: ShaderMaterial;
  private readonly u: Record<string, IUniform>;
  private w = 2; private h = 2; private samples = 4;
  private t = 0; private grainT = 0;

  constructor(private readonly r: WebGLRenderer, noise: DataTexture) {
    this.rt = this.target(2, 2, 4, true); this.a = this.target(2, 2, 0, false); this.b = this.target(2, 2, 0, false);
    this.scene.add(this.quad); this.quad.frustumCulled = false;
    const mk = (fragmentShader: string, uniforms: Record<string, IUniform>) => new ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending });
    this.prep = mk(`uniform sampler2D tS; uniform vec2 uPx; varying vec2 vUv;
      vec4 enc(vec3 c){ float g = min(min(c.r, c.g), c.b); return vec4(max(0., g - .62) * .8, clamp(c.r - max(c.g, c.b), 0., 2.), clamp(c.b - max(c.r, c.g), 0., 2.), min(g, 4.)); }
      void main(){ gl_FragColor = .25 * (enc(texture2D(tS, vUv + uPx * vec2(-1., -1.)).rgb) + enc(texture2D(tS, vUv + uPx * vec2(1., -1.)).rgb) + enc(texture2D(tS, vUv + uPx * vec2(-1., 1.)).rgb) + enc(texture2D(tS, vUv + uPx).rgb)); }`,
      { tS: { value: null }, uPx: { value: new Vector2() } });
    this.blur = mk(`uniform sampler2D tS; uniform vec2 uD; varying vec2 vUv;
      void main(){ vec4 s = texture2D(tS, vUv) * .204; s += (texture2D(tS, vUv + uD * 1.41) + texture2D(tS, vUv - uD * 1.41)) * .28; s += (texture2D(tS, vUv + uD * 3.29) + texture2D(tS, vUv - uD * 3.29)) * .118; gl_FragColor = s; }`,
      { tS: { value: null }, uD: { value: new Vector2() } });
    this.u = {
      tS: { value: null }, tB: { value: null }, tN: { value: noise }, uRes: { value: new Vector2() }, uG: { value: new Vector4() }, uT: { value: 0 }, uDpr: { value: 1 },
      uKick: { value: 0 }, uTunnel: { value: 0 }, uGhost: { value: 0 }, uWhite: { value: 0 }, uDark: { value: 0 }, uAge: { value: 0 }, uInk: { value: 1 },
      uTear: { value: new Vector2() }, uLine: { value: new Vector2() }, uExp: { value: 1 }, uSilver: { value: 0 }, uWeave: { value: new Vector2() }, uGrain: { value: 1 },
    };
    this.comp = mk(`
      uniform sampler2D tS, tB, tN; uniform vec2 uRes, uTear, uWeave, uLine; uniform vec4 uG;
      uniform float uT, uDpr, uKick, uTunnel, uGhost, uWhite, uDark, uAge, uInk, uExp, uSilver, uGrain; varying vec2 vUv;
      const vec3 RED = vec3(1., .16863, .10980), BLU = vec3(.12157, .35686, 1.);
      // Fast orthochromatic-looking curve: long shoulder, blacks that shut.
      float film(float x){ x *= uExp; x = max(0., x - .012); float y = (x * (2.51 * x + .02)) / (x * (2.43 * x + .66) + .16); return pow(clamp(y, 0., 1.), .4545); }
      // The inks are not perfectly pure in linear light; take their trace out of the silver.
      vec3 plates(vec2 p){ vec3 c = texture2D(tS, p).rgb; float i = max(0., c.r - max(c.g, c.b)), j = max(0., c.b - max(c.r, c.g)); return vec3(max(0., min(min(c.r, c.g), c.b) - .013 * i - .016 * j), i, j); }
      float dots(vec2 px, float ang, float c){ float s = sin(ang), k = cos(ang); vec2 q = mat2(k, -s, s, k) * px * 6.28318 / (4.6 * uDpr); float d = .5 + .25 * (cos(q.x) + cos(q.y)); return smoothstep(d - .22, d + .22, c * 1.12 - .06) * smoothstep(.0, .06, c); }
      // My own reflexes are engraved, his beliefs are screened: two hands, never mistaken for each other.
      float lines(vec2 px, float ang, float c){ float q = dot(px, vec2(cos(ang), sin(ang))) * 6.28318 / (5.2 * uDpr); float d = .5 + .5 * cos(q); return smoothstep(d - .28, d + .28, c * .95) * smoothstep(.0, .06, c); }
      void main(){
        vec2 c = vUv - .5; float asp = uRes.x / uRes.y; vec2 m = c * vec2(min(1., asp) , min(1., 1. / asp)) * 2.;
        float r = length(c * vec2(asp > 1. ? 1. : .82, asp > 1. ? .82 : 1.)) * 1.42;
        vec2 uv = .5 + c * (1. - uKick * .045) + uWeave;
        vec3 p = plates(uv); vec4 b = texture2D(tB, uv);
        if (uGhost > .01) {
          vec2 o = vec2(.021 * sin(uT * 2.3) + .012, .008 * cos(uT * 1.7)) * uGhost;
          vec3 q = plates(uv + o), q2 = plates(uv - o * .8); p = mix(p, q * .5 + q2 * .5, min(.92, uGhost * 1.6)); b = mix(b, texture2D(tB, uv + o * 1.5), .5);
        }
        // Glass: sharp in the middle, falling away at the corners.
        float soft = smoothstep(.62, 1.12, r) * .75 + uTunnel * smoothstep(.2, .8, r) * .8;
        float g = mix(p.x, b.a, clamp(soft, 0., 1.));
        g += b.r * .85;                                    // halation: light coming back off the film base
        // Tunnel: the light goes from the edge inward.
        float tun = smoothstep(1.25 - uTunnel * .62, .42 - uTunnel * .34, r);
        float vig = mix(1., .34, smoothstep(.35, 1.3, r));
        g *= vig * mix(1., tun, min(1., uTunnel * 1.4)) * (1. - uSilver);
        float k = film(g);
        k = mix(k, clamp((k - .5) * 1.45 + .5, 0., 1.), uKick * .8);
        // Grain: clumps, strongest in the mid greys.
        vec2 px = vUv * uRes / uDpr;
        vec4 n = texture2D(tN, px / 256. * .83 + uG.xy);
        #ifdef LITE
        vec4 n2 = n.brga;
        #else
        vec4 n2 = texture2D(tN, px / 256. * .37 + uG.zw);
        #endif
        float gr = (n.r - .5) * .62 + (n2.g - .5) * .38 + (n.a - .5) * .2;
        k += gr * uGrain * (.045 + .22 * k * (1.05 - k)) * (1. + uAge * .7 + uTunnel * .5);
        if (uAge > .01) { float sx = fract(uG.x * 7.31); float ln = smoothstep(.0014, 0., abs(vUv.x - sx)) * step(.55, fract(uG.y * 5.7)) * step(.35, n2.b); k += ln * .35 * uAge; float dust = smoothstep(.79, .83, texture2D(tN, vUv * vec2(asp, 1.) * .6 + uG.zy).a); k = mix(k, .95, dust * uAge * .5); }

        // Ink plates: a hair out of register, screened like a two-colour front page.
        #ifdef LITE
        vec3 pr = p;
        #else
        vec2 reg = vec2(1.1, -.8) * uDpr / uRes; vec3 pr = plates(uv + reg);
        #endif
        // Thin ink still has to read from the corner of an eye.
        float cr = pow(clamp(pr.y * 1.05, 0., 1.4), .5), cb = pow(clamp(pr.z * 1.05, 0., 1.4), .5);
        vec2 hx = gl_FragCoord.xy; 
        vec2 hot = vec2(0.), keep = vec2(1.);
        if (uTear.x > 0.) { float e = textureLod(tN, vUv * vec2(asp, 1.) * .55 + .31, 0.).b * 1.5 - .25 + (n.a - .5) * .12; keep.x = smoothstep(uTear.x - .02, uTear.x + .02, e); hot.x = smoothstep(.075, .0, abs(e - uTear.x)); }
        if (uTear.y > 0.) { float e = textureLod(tN, vUv * vec2(asp, 1.) * .55 + .77, 0.).b * 1.5 - .25 + (n.a - .5) * .12; keep.y = smoothstep(uTear.y - .02, uTear.y + .02, e); hot.y = smoothstep(.075, .0, abs(e - uTear.y)); }
        float ir = mix(min(1., cr), mix(dots(hx, .26, cr), lines(hx, .7, cr), uLine.x), mix(.55, .9, uLine.x)) * keep.x, ib = mix(min(1., cb), mix(dots(hx, 1.31, cb), lines(hx, .7, cb), uLine.y), mix(.55, .9, uLine.y)) * keep.y;
        float dim = mix(1., .55 + .45 * tun, min(1., uTunnel * 1.4)) * mix(1., .8, smoothstep(.7, 1.4, r));
        ir *= uInk * dim * (.93 + n.r * .14); ib *= uInk * dim * (.93 + n.g * .14);
        vec3 col = vec3(clamp(k, 0., 1.));
        // Where the photograph is bright the ink lets a little paper through.
        col = mix(col, RED * (.9 + .1 * k), clamp(ir, 0., 1.)); col = mix(col, BLU * (.92 + .08 * k), clamp(ib, 0., 1.));
        col += (RED * b.g * keep.x + BLU * b.b * keep.y) * .42 * uInk * dim * (1. - .6 * k);
        col += vec3(1., .97, .97) * (hot.x * min(1., cr * 1.6) + hot.y * min(1., cb * 1.6)) * uInk;
        col = mix(col, vec3(1.), uWhite); col *= 1. - uDark;
        gl_FragColor = vec4(col, 1.);
      }`, this.u);
  }

  private target(w: number, h: number, samples: number, depth: boolean): WebGLRenderTarget {
    return new WebGLRenderTarget(w, h, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, samples, depthBuffer: depth, generateMipmaps: false });
  }

  /** Internal resolution in device pixels. */
  resize(w: number, h: number, samples: number, lite: boolean): void {
    if (lite !== !!this.comp.defines?.LITE) { this.comp.defines = lite ? { LITE: 1 } : {}; this.comp.needsUpdate = true; }
    w = Math.max(2, Math.floor(w)); h = Math.max(2, Math.floor(h));
    if (w === this.w && h === this.h && samples === this.samples) return;
    if (samples !== this.samples) { this.rt.dispose(); this.rt = this.target(w, h, samples, true); this.samples = samples; }
    this.w = w; this.h = h;
    this.rt.setSize(w, h);
    const q = this.halo(w, h); this.a.setSize(q.x, q.y); this.b.setSize(q.x, q.y);
  }
  private readonly hv = new Vector2();
  // Halation is a physical size on the negative, not a pixel count.
  private halo(w: number, h: number): Vector2 { const s = 230 / Math.max(w, h) ; return this.hv.set(Math.max(2, Math.round(w * s)), Math.max(2, Math.round(h * s))); }

  private pass(m: ShaderMaterial, to: WebGLRenderTarget | null): void { this.quad.material = m; this.r.setRenderTarget(to); this.r.render(this.scene, this.cam); }

  private develop(src: WebGLRenderTarget, a: WebGLRenderTarget, b: WebGLRenderTarget, out: WebGLRenderTarget | null, L: Look2D, dpr: number): void {
    const u = this.u, r = this.r;
    r.shadowMap.autoUpdate = false;
    this.prep.uniforms.tS.value = src.texture; this.prep.uniforms.uPx.value.set(0.25 / a.width, 0.25 / a.height); this.pass(this.prep, a);
    const bu = this.blur.uniforms;
    for (let i = 0; i < 2; i++) {
      const s = i ? 2.1 : 1;
      bu.tS.value = a.texture; bu.uD.value.set(s / a.width, 0); this.pass(this.blur, b);
      bu.tS.value = b.texture; bu.uD.value.set(0, s / a.height); this.pass(this.blur, a);
    }
    u.tS.value = src.texture; u.tB.value = a.texture; u.uRes.value.set(src.width, src.height); u.uDpr.value = dpr; u.uT.value = this.t;
    u.uKick.value = L.kick; u.uTunnel.value = L.tunnel; u.uGhost.value = L.ghost; u.uWhite.value = L.white; u.uDark.value = L.dark; u.uAge.value = L.age; u.uInk.value = L.ink;
    u.uTear.value.set(L.tearR, L.tearB); u.uLine.value.set(L.mine === 0 ? 1 : 0, L.mine === 1 ? 1 : 0); u.uExp.value = L.exposure; u.uSilver.value = L.silver;
    this.pass(this.comp, out);
    r.shadowMap.autoUpdate = true;
  }

  render(scene: Scene, cam: Camera, L: Look2D, dt: number, dpr: number): void {
    this.t += dt; this.grainT += dt;
    if (this.grainT > 1 / 24) {
      // New frame of film: grain and gate move at 24, whatever the display does.
      this.grainT %= 1 / 24;
      (this.u.uG.value as Vector4).set(Math.random(), Math.random(), Math.random(), Math.random());
      const k = 0.00045 * (1 + L.age * 2.5);
      (this.u.uWeave.value as Vector2).set((Math.random() - 0.5) * k + Math.sin(this.t * 1.3) * k, (Math.random() - 0.5) * k + Math.sin(this.t * 0.9) * k * 1.6);
    }
    this.r.setRenderTarget(this.rt); this.r.render(scene, cam);
    this.develop(this.rt, this.a, this.b, null, L, dpr);
  }

  /** One frame, off screen, as an sRGB canvas. */
  photograph(scene: Scene, cam: Camera, L: Look2D, w: number, h: number): HTMLCanvasElement {
    const src = this.target(w, h, 4, true), q = this.halo(w, h).clone(), a = this.target(q.x, q.y, 0, false), b = this.target(q.x, q.y, 0, false);
    const out = new WebGLRenderTarget(w, h, { type: UnsignedByteType, format: RGBAFormat, depthBuffer: false });
    const r = this.r, weave = (this.u.uWeave.value as Vector2), wx = weave.x, wy = weave.y; weave.set(0, 0);
    r.setRenderTarget(src); r.render(scene, cam);
    this.develop(src, a, b, out, L, w / 900);
    const buf = new Uint8Array(w * h * 4); r.readRenderTargetPixels(out, 0, 0, w, h, buf);
    r.setRenderTarget(null); weave.set(wx, wy);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const c = cv.getContext('2d')!, img = c.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const s = (h - 1 - y) * w * 4, d = y * w * 4;
      for (let x = 0; x < w * 4; x += 4) { const v = buf[s + x + 1]; img.data[d + x] = img.data[d + x + 1] = img.data[d + x + 2] = v; img.data[d + x + 3] = 255; }
    }
    c.putImageData(img, 0, 0);
    src.dispose(); a.dispose(); b.dispose(); out.dispose();
    return cv;
  }

  dispose(): void { this.rt.dispose(); this.a.dispose(); this.b.dispose(); this.prep.dispose(); this.blur.dispose(); this.comp.dispose(); this.quad.geometry.dispose(); }
}
