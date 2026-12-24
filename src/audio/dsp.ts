/** Plain-math DSP. No WebAudio here: runs in a worker, on the main thread or in node, and gives the same samples everywhere. */

export type Rng = () => number;
export function rng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const TAU = Math.PI * 2;
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const make = (sr: number, seconds: number) => new Float32Array(Math.ceil(sr * seconds));

export type Mode = 'lp' | 'bp' | 'hp';
/** Zero-delay state variable filter, in place. Stable when the cutoff moves. */
export function svf(x: Float32Array, sr: number, mode: Mode, f: number | ((t: number) => number), q = 0.707): Float32Array {
  let s1 = 0, s2 = 0, g = 0, a1 = 0, a2 = 0, a3 = 0;
  const k = 1 / q, moving = typeof f === 'function';
  const coef = (hz: number) => {
    g = Math.tan(Math.PI * clamp(hz, 10, sr * 0.47) / sr);
    a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2;
  };
  if (!moving) coef(f as number);
  for (let i = 0; i < x.length; i++) {
    if (moving && (i & 15) === 0) coef((f as (t: number) => number)(i / sr));
    const v3 = x[i] - s2;
    const v1 = a1 * s1 + a2 * v3;
    const v2 = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    x[i] = mode === 'lp' ? v2 : mode === 'bp' ? v1 * k : x[i] - k * v1 - v2;
  }
  return x;
}

export function add(out: Float32Array, x: Float32Array, at = 0, gain = 1): void {
  const n = Math.min(x.length, out.length - at);
  for (let i = Math.max(0, -at); i < n; i++) out[at + i] += x[i] * gain;
}

export interface Burst { t?: number; att?: number; dec: number; amp: number; lo?: number; hi?: number; bp?: number; q?: number }
/** Filtered noise with a fast attack and an exponential tail. */
export function burst(out: Float32Array, sr: number, r: Rng, b: Burst): void {
  const att = b.att ?? 0.0006, len = att + b.dec * 7;
  const x = make(sr, len);
  for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1;
  if (b.bp) svf(x, sr, 'bp', b.bp, b.q ?? 1);
  if (b.lo) svf(x, sr, 'hp', b.lo);
  if (b.hi) svf(x, sr, 'lp', b.hi);
  // Envelope after the filter, so a narrow band still starts on time.
  for (let i = 0; i < x.length; i++) {
    const t = i / sr;
    x[i] *= t < att ? t / att : Math.exp(-(t - att) / b.dec);
  }
  tail(x, sr, Math.min(0.01, len * 0.2));
  add(out, x, Math.round((b.t ?? 0) * sr), b.amp);
}

/** Sine that falls from f0 to f1: the weight in a punch. */
export function drop(out: Float32Array, sr: number, o: { t?: number; f0: number; f1: number; fall: number; dec: number; amp: number; att?: number }): void {
  const at = Math.round((o.t ?? 0) * sr), att = o.att ?? 0.0015, n = Math.min(out.length - at, Math.ceil((att + o.dec * 7) * sr));
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    ph += (TAU * (o.f1 + (o.f0 - o.f1) * Math.exp(-t / o.fall))) / sr;
    const e = t < att ? t / att : Math.exp(-(t - att) / o.dec);
    const end = Math.min(1, (n - i) / (0.004 * sr));
    out[at + i] += Math.sin(ph) * e * end * o.amp;
  }
}

/** Struck object: a list of [Hz, amplitude, decay seconds]. */
export function modes(out: Float32Array, sr: number, list: readonly (readonly [number, number, number])[], amp = 1, t0 = 0, att = 0.0008): void {
  const at = Math.round(t0 * sr);
  for (const [f, a, d] of list) {
    if (f > sr * 0.46) continue;
    const n = Math.min(out.length - at, Math.ceil(d * 7 * sr));
    // Recurrence oscillator: two multiplies a sample.
    const w = (TAU * f) / sr, c = 2 * Math.cos(w), damp = Math.exp(-1 / (d * sr));
    let y1 = 0, y2 = -Math.sin(w), e = a * amp;
    for (let i = 0; i < n; i++) {
      const y = c * y1 - y2; y2 = y1; y1 = y;
      const rise = i < att * sr ? i / (att * sr) : 1;
      out[at + i] += y2 * e * rise;
      e *= damp;
    }
  }
}

export function sat(x: Float32Array, drive: number): Float32Array {
  const k = 1 / Math.tanh(drive);
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * drive) * k;
  return x;
}
export function peak(x: Float32Array): number { let m = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > m) m = a; } return m; }
export function norm(chs: Float32Array[], to = 0.9): void {
  let m = 0; for (const c of chs) m = Math.max(m, peak(c));
  if (m > 0) for (const c of chs) for (let i = 0; i < c.length; i++) c[i] *= to / m;
}
/** Fade the end so a buffer never stops on a step. */
export function tail(x: Float32Array, sr: number, s = 0.02): Float32Array {
  const n = Math.min(x.length, Math.ceil(s * sr));
  for (let i = 0; i < n; i++) x[x.length - 1 - i] *= i / n;
  return x;
}
export function head(x: Float32Array, sr: number, s = 0.0005): Float32Array {
  const n = Math.min(x.length, Math.ceil(s * sr));
  for (let i = 0; i < n; i++) x[i] *= i / n;
  return x;
}
/** Remove DC without touching the thump. */
export const dc = (x: Float32Array, sr: number) => svf(x, sr, 'hp', 22, 0.6);
export const reverse = (x: Float32Array) => x.reverse();

/** The far wall answers: a few dull repeats. */
export function slapback(x: Float32Array, sr: number, amt: number): void {
  const dry = x.slice();
  for (const [t, g, f] of [[0.043, 0.2, 2600], [0.071, 0.13, 1800], [0.117, 0.08, 1200]] as const)
    add(x, svf(dry.slice(), sr, 'lp', f), Math.round(t * sr), g * amt);
}

/** Small feedback-delay network, stereo out. `loop` runs it twice so the tail wraps round a seamless loop. */
export function hall(l: Float32Array, r: Float32Array, sr: number, decay: number, mix: number, dampHz: number, loop = false): void {
  const len = [0.0297, 0.0371, 0.0411, 0.0437].map((s) => Math.round(s * sr * 1.35));
  const lines = len.map((n) => new Float32Array(n));
  const idx = [0, 0, 0, 0], lp = [0, 0, 0, 0];
  const g = len.map((n) => Math.pow(10, (-3 * n) / sr / decay));
  const c = 1 - Math.exp((-TAU * dampHz) / sr);
  const o = [0, 0, 0, 0];
  for (let pass = loop ? 0 : 1; pass < 2; pass++) {
    for (let i = 0; i < l.length; i++) {
      for (let k = 0; k < 4; k++) { lp[k] += c * (lines[k][idx[k]] - lp[k]); o[k] = lp[k]; }
      const s = (o[0] + o[1] + o[2] + o[3]) * 0.5;
      const inL = l[i] * 0.5, inR = r[i] * 0.5;
      for (let k = 0; k < 4; k++) {
        lines[k][idx[k]] = (k & 1 ? inR : inL) + (o[k] - s) * g[k];
        if (++idx[k] === len[k]) idx[k] = 0;
      }
      if (pass === 1) { l[i] = l[i] * (1 - mix * 0.5) + (o[0] + o[2]) * mix; r[i] = r[i] * (1 - mix * 0.5) + (o[1] + o[3]) * mix; }
    }
  }
}

/* ---------- a throat ---------- */

/** One phone: target formants, voicing, breath through the tract, and hiss made at the teeth. */
export interface Phone {
  d: number;
  f: readonly [number, number, number];
  v?: number;
  a?: number;
  /** Hiss amplitude, centre, Q. */
  s?: number; sf?: number; sq?: number;
}
export interface Throat {
  f0: (t: number, u: number) => number;
  /** 1 = man, ~1.17 = woman. */
  tract?: number;
  /** 0 soft .. 1 shouting: brighter glottal pulse, wider F1. */
  effort?: number;
  rough?: number;
  glide?: number;
}
/** Source-filter voice. Good enough to be a shout across a hall; not trying to be a speaker. */
export function throat(sr: number, phones: readonly Phone[], o: Throat, r: Rng): Float32Array {
  let dur = 0; for (const p of phones) dur += p.d;
  const x = make(sr, dur + 0.06), hiss = make(sr, dur + 0.06);
  const tract = o.tract ?? 1, eff = o.effort ?? 0.5, rough = o.rough ?? 0.1, gl = o.glide ?? 0.022;
  const F = [phones[0].f[0], phones[0].f[1], phones[0].f[2], 3500, 4600];
  const y1 = [0, 0, 0, 0, 0], y2 = [0, 0, 0, 0, 0], A = [0, 0, 0, 0, 0], B = [0, 0, 0, 0, 0], C = [0, 0, 0, 0, 0];
  const bw = [80 + eff * 60, 100, 140, 220, 300];
  let ph = 0, v = 0, a = 0, s = 0, pi = 0, pEnd = phones[0].d, jit = 1, tilt = 0, last = 0;
  const tiltC = 1 - Math.exp((-TAU * (900 + eff * 3200)) / sr);
  const step = 32, kF = 1 - Math.exp(-step / (gl * sr)), kA = 1 - Math.exp(-1 / (0.007 * sr));
  for (let i = 0; i < x.length; i++) {
    const t = i / sr;
    while (t >= pEnd && pi < phones.length - 1) pEnd += phones[++pi].d;
    const p = phones[pi], over = t >= dur;
    if (i % step === 0) {
      for (let k = 0; k < 5; k++) {
        if (k < 3) F[k] += (p.f[k] - F[k]) * kF;
        const R = Math.exp((-Math.PI * bw[k]) / sr), hz = Math.min(F[k] * tract, sr * 0.45);
        C[k] = -R * R; B[k] = 2 * R * Math.cos((TAU * hz) / sr); A[k] = 1 - B[k] - C[k];
      }
    }
    v += ((over ? 0 : p.v ?? 0) - v) * kA; a += ((over ? 0 : p.a ?? 0) - a) * kA; s += ((over ? 0 : p.s ?? 0) - s) * kA;
    ph += (o.f0(t, t / dur) * jit) / sr;
    if (ph >= 1) { ph -= 1; jit = 1 + (r() - 0.5) * (0.02 + rough * 0.16); }
    // Rosenberg pulse, differentiated by the tract's own radiation.
    const oq = 0.62 - eff * 0.14;
    const gp = ph < oq * 0.66 ? 0.5 * (1 - Math.cos((Math.PI * ph) / (oq * 0.66))) : ph < oq ? Math.cos(((ph - oq * 0.66) / (oq * 0.34)) * Math.PI * 0.5) : 0;
    const d = gp - last; last = gp;
    const n = r() * 2 - 1;
    tilt += tiltC * (d * (sr / 900) - tilt);
    let y = tilt * v + n * (a * 0.35 + v * rough * 0.12 * (gp + 0.2));
    for (let k = 0; k < 5; k++) { const z = A[k] * y + B[k] * y1[k] + C[k] * y2[k]; y2[k] = y1[k]; y1[k] = z; y = z; }
    x[i] = y;
    hiss[i] = n * s;
  }
  // The louder the shout the harder the folds close: lift everything over a kilohertz.
  const lift = (0.35 + eff * 1.5) * (sr / (TAU * 1000));
  for (let i = 0, p = 0; i < x.length; i++) { const v0 = x[i]; x[i] = v0 + (v0 - p) * lift; p = v0; }
  // Fricatives keep one colour per word: cheap, and the ear forgives it.
  const sib = phones.find((p) => p.s);
  if (sib) { svf(hiss, sr, 'bp', sib.sf ?? 5000, sib.sq ?? 0.8); add(x, hiss, 0, 1); }
  return tail(x, sr, 0.03);
}
/** Vowels, Hz. */
export const V = {
  ah: [760, 1220, 2550], uh: [660, 1180, 2500], oh: [500, 880, 2450], oo: [330, 900, 2250], ee: [290, 2250, 2950],
  ih: [400, 2000, 2600], eh: [570, 1840, 2500], ay: [480, 1980, 2600], er: [480, 1350, 1700], aw: [600, 880, 2450], m: [260, 1100, 2300], n: [280, 1500, 2500],
} as const satisfies Record<string, readonly [number, number, number]>;
