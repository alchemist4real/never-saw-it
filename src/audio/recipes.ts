/** Every sound in the game, as arithmetic. Nothing here knows about WebAudio. */
import {
  TAU, V, add, burst, clamp, dc, drop, hall, head, lerp, make, modes, norm, reverse, rng, sat, slapback, smooth, svf, tail, throat,
  type Phone, type Rng,
} from './dsp';

export interface Sound { ch: Float32Array[]; sr: number }
/** Heavy recipes yield between voices so a main-thread fallback can spread them over frames. */
export type Recipe = (sr: number) => Generator<void, Sound>;

const mono = (seed: number, len: number, fn: (x: Float32Array, sr: number, r: Rng) => void, level = 0.9): Recipe => function* (sr) {
  const x = make(sr, len);
  fn(x, sr, rng(seed));
  dc(x, sr); head(x, sr, 0.0003); tail(x, sr, 0.02); norm([x], level);
  return { ch: [x], sr };
};

/* ---------- gloves ---------- */

interface Blow {
  len: number;
  /** Leather: centre Hz, Q, decay, level. */
  slap: [number, number, number, number];
  /** Bright edge: decay, level. Several micro-hits, because a glove lands in stages. */
  crack: [number, number, number];
  /** The flesh under it: centre Hz, decay, level. */
  thwack: [number, number, number];
  /** Weight: from Hz, to Hz, decay, level. */
  body: [number, number, number, number];
  /** Bone and flesh: struck modes. */
  meat: [number, number, number][];
  drive: number;
  wall: number;
}
const BLOWS: Blow[] = [
  // Jab: a snap. Mostly leather, over before you blink.
  { len: 0.32, slap: [2900, 0.7, 0.012, 1.15], crack: [0.0035, 0.8, 2], thwack: [820, 0.013, 0.7], body: [260, 150, 0.024, 0.55], meat: [[430, 0.3, 0.014], [760, 0.24, 0.01]], drive: 1.7, wall: 0.8 },
  // Cross: a crack with a floor under it.
  { len: 0.46, slap: [2150, 0.6, 0.018, 1.1], crack: [0.006, 1.4, 4], thwack: [620, 0.022, 1.2], body: [230, 88, 0.042, 0.9], meat: [[330, 0.5, 0.03], [610, 0.42, 0.022], [1420, 0.2, 0.011]], drive: 2.6, wall: 1.2 },
  // Hook: a thud. The slap is dull because the glove wraps round.
  { len: 0.5, slap: [1050, 0.6, 0.026, 1.1], crack: [0.004, 0.4, 2], thwack: [370, 0.034, 1.5], body: [185, 68, 0.062, 1.05], meat: [[215, 0.6, 0.05], [390, 0.5, 0.036], [700, 0.2, 0.016]], drive: 2.8, wall: 1 },
  // Uppercut: teeth meeting. A short hollow knock on top of a rising push.
  { len: 0.46, slap: [1500, 0.8, 0.014, 0.8], crack: [0.0025, 0.7, 2], thwack: [520, 0.02, 0.8], body: [172, 90, 0.05, 0.85], meat: [[540, 0.62, 0.024], [1130, 0.56, 0.015], [1870, 0.55, 0.012], [2790, 0.32, 0.008]], drive: 2.1, wall: 1.1 },
  // Body: whump. No edge at all, all air and ribs.
  { len: 0.6, slap: [430, 0.6, 0.038, 1.2], crack: [0.003, 0.05, 1], thwack: [210, 0.055, 1.5], body: [128, 55, 0.085, 1.2], meat: [[96, 0.5, 0.07], [172, 0.6, 0.06], [285, 0.3, 0.035]], drive: 2.2, wall: 0.45 },
];
const blow = (p: number, v: number): Recipe => {
  const b = BLOWS[p];
  return mono(100 + p * 10 + v, b.len, (x, sr, r) => {
    const w = () => 1 + (r() - 0.5) * 0.16;
    const [sf, sq, sd, sa] = b.slap;
    burst(x, sr, r, { dec: sd * w(), amp: sa * 2.2, bp: sf * w(), q: sq, att: 0.0007 });
    burst(x, sr, r, { dec: b.thwack[1] * w(), amp: b.thwack[2] * 1.6, bp: b.thwack[0] * w(), q: 0.8, att: 0.0015 });
    burst(x, sr, r, { dec: sd * 2.6, amp: sa * 0.35, bp: sf * 0.55, q: 0.7, att: 0.002 });
    for (let i = 0; i < b.crack[2]; i++) burst(x, sr, r, { t: i * 0.0016 * w() + r() * 0.0006, dec: b.crack[0] * w(), amp: (b.crack[1] * 1.3) / (1 + i * 0.4), lo: 2600, hi: 9500, att: 0.0002 });
    drop(x, sr, { f0: b.body[0] * w(), f1: b.body[1], fall: 0.018, dec: b.body[2] * w(), amp: b.body[3], att: 0.0025 });
    modes(x, sr, b.meat.map(([f, a, d]) => [f * w(), a, d] as const));
    sat(x, b.drive);
    slapback(x, sr, b.wall * 0.8);
  });
};

/** Leather on leather: dead, papery, no floor. */
const glove = (v: number) => mono(200 + v, 0.28, (x, sr, r) => {
  const w = () => 1 + (r() - 0.5) * 0.24;
  burst(x, sr, r, { dec: 0.02 * w(), amp: 1.6, bp: 640 * w(), q: 0.9, att: 0.0015 });
  burst(x, sr, r, { t: 0.006, dec: 0.012, amp: 0.7, bp: 1500 * w(), q: 1.1, att: 0.001 });
  drop(x, sr, { f0: 210, f1: 150, fall: 0.02, dec: 0.028, amp: 0.4 });
  svf(x, sr, 'lp', 3000);
  slapback(x, sr, 0.4);
}, 0.85);

const crush = mono(210, 0.75, (x, sr, r) => {
  // He moved into it. Two impacts a few ms apart, then something gives.
  burst(x, sr, r, { dec: 0.02, amp: 2, bp: 1700, q: 0.6 });
  burst(x, sr, r, { t: 0.009, dec: 0.026, amp: 1.8, bp: 1100, q: 0.7 });
  for (let i = 0; i < 9; i++) burst(x, sr, r, { t: 0.004 + r() * 0.05, dec: 0.0015 + r() * 0.003, amp: 0.8 * (1 - i / 12), bp: 1800 + r() * 3200, q: 2.5 });
  drop(x, sr, { f0: 240, f1: 62, fall: 0.03, dec: 0.08, amp: 1.3 });
  burst(x, sr, r, { t: 0.004, dec: 0.045, amp: 1.6, bp: 480, q: 0.7, att: 0.002 });
  modes(x, sr, [[285, 0.6, 0.05], [520, 0.5, 0.03], [905, 0.35, 0.02]]);
  sat(x, 2.8); slapback(x, sr, 1.2);
});

const guardbreak = mono(211, 0.7, (x, sr, r) => {
  burst(x, sr, r, { dec: 0.03, amp: 1.7, bp: 720, q: 0.8, att: 0.001 });
  drop(x, sr, { f0: 190, f1: 84, fall: 0.03, dec: 0.06, amp: 0.9 });
  // The arms come apart: a second slap, wider and brighter, then laces.
  burst(x, sr, r, { t: 0.052, dec: 0.022, amp: 2, bp: 1900, q: 0.6 });
  for (let i = 0; i < 14; i++) burst(x, sr, r, { t: 0.06 + r() * r() * 0.22, dec: 0.003 + r() * 0.004, amp: 0.45 * r(), bp: 2200 + r() * 3000, q: 1.5 });
  modes(x, sr, [[410, 0.4, 0.05], [830, 0.3, 0.03]], 1, 0.052);
  sat(x, 2); slapback(x, sr, 1);
});

const sub = mono(212, 1.1, (x, sr) => {
  drop(x, sr, { f0: 128, f1: 41, fall: 0.11, dec: 0.17, amp: 1, att: 0.004 });
  // Harmonics, so a phone speaker still leans.
  drop(x, sr, { f0: 256, f1: 82, fall: 0.11, dec: 0.12, amp: 0.5, att: 0.004 });
  sat(x, 1.9); svf(x, sr, 'lp', 620);
});
const crack = mono(213, 0.42, (x, sr, r) => {
  for (let i = 0; i < 5; i++) burst(x, sr, r, { t: i * 0.0021 + r() * 0.001, dec: 0.006, amp: 1.2 / (1 + i * 0.3), lo: 1700, hi: 8500, att: 0.0002 });
  burst(x, sr, r, { dec: 0.03, amp: 0.8, bp: 2500, q: 0.6 });
  sat(x, 2.4); slapback(x, sr, 1.5);
});

/** The string he was holding, cut. */
const snap = mono(214, 1.1, (x, sr, r) => {
  let ph = 0, ph2 = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / sr, f = 392 + 1500 * Math.exp(-t / 0.013);
    ph += (TAU * f) / sr; ph2 += (TAU * f * 2.756) / sr;
    x[i] = (Math.sin(ph) * Math.exp(-t / 0.1) + 0.5 * Math.sin(ph2) * Math.exp(-t / 0.03)) * (1 - Math.exp(-t / 0.0006));
  }
  burst(x, sr, r, { dec: 0.004, amp: 1.6, lo: 3000 });
  modes(x, sr, [[587.3, 0.16, 0.3], [880, 0.12, 0.24], [1318, 0.07, 0.16]]);
  sat(x, 1.4); slapback(x, sr, 1.3);
});

/** He has you. A bolt going home: two dry clicks, no tail. */
const lock = mono(215, 0.16, (x, sr, r) => {
  burst(x, sr, r, { dec: 0.0016, amp: 1.2, bp: 3600, q: 1.4, att: 0.0002 });
  modes(x, sr, [[1180, 0.35, 0.006], [2640, 0.3, 0.004]]);
  burst(x, sr, r, { t: 0.034, dec: 0.003, amp: 1.7, bp: 2100, q: 1, att: 0.0002 });
  modes(x, sr, [[392, 0.7, 0.014], [842, 0.7, 0.011], [1710, 0.5, 0.007], [3350, 0.3, 0.004]], 1, 0.034, 0.0003);
  sat(x, 1.8);
});
const half = mono(216, 0.09, (x, sr, r) => {
  burst(x, sr, r, { dec: 0.002, amp: 1, bp: 2400, q: 1.6, att: 0.0002 });
  modes(x, sr, [[910, 0.5, 0.008], [1830, 0.35, 0.005]]);
});

/* ---------- air and breath ---------- */

const SW: [number, number, number, number][] = [[0.13, 900, 2700, 0.4], [0.19, 600, 2100, 0.5], [0.22, 420, 1500, 0.55], [0.21, 380, 1900, 0.62], [0.2, 300, 1000, 0.5]];
const swish = (p: number) => {
  const [d, a, b, at] = SW[p];
  return mono(230 + p, d + 0.05, (x, sr, r) => {
    for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1;
    const bump = (t: number) => { const u = clamp(t / d, 0, 1); return u < at ? smooth(0, at, u) : 1 - smooth(at, 1, u); };
    svf(x, sr, 'bp', (t) => lerp(a, b, bump(t)), 1.6); svf(x, sr, 'hp', a * 0.6);
    for (let i = 0; i < x.length; i++) { const e = bump(i / sr); x[i] *= e * e; }
  }, 0.8);
};
/** "Tss". Breath through the teeth as the shoulder turns over. */
const tch = (v: number) => mono(240 + v, 0.17, (x, sr, r) => {
  const w = 1 + (r() - 0.5) * 0.3;
  burst(x, sr, r, { dec: 0.004, amp: 0.9, bp: 4200 * w, q: 1, att: 0.0004 });
  burst(x, sr, r, { t: 0.006, dec: 0.03 + r() * 0.014, amp: 1.2, bp: 5600 * w, q: 1.1, att: 0.008 });
  burst(x, sr, r, { t: 0.004, dec: 0.026, amp: 0.8, bp: 2300 * w, q: 1.2, att: 0.006 });
}, 0.8);
/** Wind knocked out of a man. */
const huh = (v: number) => mono(250 + v, 0.42, (x, sr, r) => {
  const f = [118, 104, 132][v];
  const ph: Phone[] = [{ d: 0.05, f: V.uh, a: 1.4, v: 0.5 }, { d: 0.09, f: V.uh, a: 1.6, v: 0.55 }, { d: 0.2, f: [480, 1050, 2350], a: 0.9, v: 0.06 }];
  add(x, throat(sr, ph, { f0: (_, u) => f * (1.25 - u * 0.6), effort: 0.35, rough: 0.7 }, r));
  svf(x, sr, 'lp', 3400);
}, 0.85);
/** A quick breath in: there is a window, take it. */
const hup = mono(255, 0.2, (x, sr, r) => {
  add(x, throat(sr, [{ d: 0.05, f: V.oh, a: 0.7 }, { d: 0.09, f: V.eh, a: 1.4 }], { f0: () => 100, glide: 0.04 }, r));
  svf(x, sr, 'hp', 700);
  for (let i = 0; i < x.length; i++) x[i] *= smooth(0, 0.12, i / sr);
}, 0.7);
const pant = mono(256, 1.05, (x, sr, r) => {
  const b = throat(sr, [
    { d: 0.05, f: V.eh, a: 0.1 }, { d: 0.3, f: V.eh, a: 0.8 }, { d: 0.1, f: V.uh, a: 0 },
    { d: 0.1, f: V.ah, a: 1.5, v: 0.05 }, { d: 0.32, f: V.uh, a: 0.8, v: 0.02 },
  ], { f0: () => 105, glide: 0.06, rough: 0.8 }, r);
  // Slow the edges: lungs do not gate.
  let e = 0; const x2 = b; const k = 1 - Math.exp(-1 / (0.03 * sr));
  for (let i = 0; i < x2.length; i++) { const t = i / sr, g = t < 0.36 ? smooth(0, 0.22, t) : t < 0.45 ? 0 : 1 - smooth(0.55, 0.95, t); e += (g - e) * k; x2[i] *= e; }
  add(x, x2); svf(x, sr, 'hp', 350); svf(x, sr, 'lp', 4200);
}, 0.8);

/* ---------- the ring ---------- */

const shuffle = (v: number) => mono(260 + v, 0.24, (x, sr, r) => {
  const n = 1 + Math.floor(r() * 2.2);
  for (let i = 0; i < n; i++) burst(x, sr, r, { t: i * (0.06 + r() * 0.03), att: 0.018 + r() * 0.02, dec: 0.022 + r() * 0.018, amp: 1 - i * 0.3, bp: 1300 + r() * 1300, q: 0.8 });
  burst(x, sr, r, { t: 0.004, att: 0.003, dec: 0.02, amp: 1.1, hi: 170 });
  svf(x, sr, 'lp', 4200, 0.6);
}, 0.7);
const squeak = mono(266, 0.13, (x, sr, r) => {
  let ph = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / sr;
    ph += (1450 + 900 * smooth(0, 0.08, t) + 60 * Math.sin(t * 900)) / sr;
    x[i] = ((ph % 1) - 0.5) * smooth(0, 0.02, t) * (1 - smooth(0.05, 0.1, t)) + (r() - 0.5) * 0.1 * (1 - smooth(0.05, 0.1, t));
  }
  svf(x, sr, 'bp', 2300, 2.5);
}, 0.6);
/** A body on canvas over boards over a steel frame. */
const thump = mono(270, 1.5, (x, sr, r) => {
  const fall = (t: number, g: number) => {
    drop(x, sr, { t, f0: 128, f1: 47, fall: 0.03, dec: 0.17, amp: 1.2 * g, att: 0.003 });
    modes(x, sr, [[74, 0.7, 0.22], [113, 0.6, 0.16], [171, 0.45, 0.1], [262, 0.3, 0.06], [388, 0.14, 0.04]], g, t, 0.002);
    burst(x, sr, r, { t, dec: 0.045, amp: 1.2 * g, bp: 520, q: 0.6, att: 0.002 });
    burst(x, sr, r, { t: t + 0.01, dec: 0.09, amp: 0.3 * g, bp: 1700, q: 0.7, att: 0.01 });
  };
  fall(0, 0.62); fall(0.15, 1); fall(0.31, 0.24);
  // Turnbuckles and springs.
  for (let i = 0; i < 10; i++) modes(x, sr, [[1240 + r() * 1900, 0.035, 0.05 + r() * 0.09]], 1, 0.17 + r() * 0.3);
  sat(x, 1.8); slapback(x, sr, 1.4);
});
/** Rope under load: stick, slip, stick. */
const creak = (v: number) => mono(275 + v, 0.75, (x, sr, r) => {
  let t = 0.01, gap = v ? 0.034 : 0.022;
  while (t < 0.55) {
    const e = Math.sin((Math.PI * t) / 0.58);
    burst(x, sr, r, { t, dec: 0.004, amp: (0.6 + r() * 0.6) * e, bp: 700 + 500 * e, q: 2, att: 0.0008 });
    modes(x, sr, [[330 + v * 60, 0.25 * e, 0.018], [815 + 120 * e, 0.3 * e, 0.012], [1490, 0.12 * e, 0.008]], 1, t);
    t += gap * (0.75 + r() * 0.5); gap *= v ? 0.95 : 1.03;
  }
  burst(x, sr, r, { att: 0.05, dec: 0.12, amp: 0.7, bp: 160, q: 0.8 });
  slapback(x, sr, 0.8);
}, 0.8);
/** Ten-inch brass gong, hammer pulled by a cord. */
const bell = mono(280, 4.2, (x, sr, r) => {
  const f = 742;
  const parts: [number, number, number][] = [[0.5, 0.1, 1.5], [1, 1, 1.35], [1.506, 0.55, 0.95], [2.02, 0.7, 0.8], [2.74, 0.62, 0.55], [3.41, 0.42, 0.4], [4.23, 0.36, 0.26], [5.4, 0.28, 0.16], [6.79, 0.2, 0.1], [8.3, 0.14, 0.06]];
  // A bell is never quite round: every partial is two, and they beat.
  for (const [m, a, d] of parts) { const s = 0.0011 + r() * 0.0018; modes(x, sr, [[f * m * (1 - s), a * 0.6, d], [f * m * (1 + s), a * 0.45, d * 0.92]], 1, 0, 0.0005); }
  burst(x, sr, r, { dec: 0.003, amp: 1.4, bp: 4200, q: 0.8, att: 0.0002 });
  modes(x, sr, [[210, 0.4, 0.03]]);
  sat(x, 1.25);
});
/** Two hardwood blocks. Ten seconds. */
const clapper = mono(282, 0.4, (x, sr, r) => {
  modes(x, sr, [[1085, 1, 0.016], [1630, 0.7, 0.012], [2470, 0.6, 0.008], [3720, 0.35, 0.005], [540, 0.3, 0.02]], 1, 0, 0.0003);
  burst(x, sr, r, { dec: 0.0025, amp: 1.2, lo: 1800, att: 0.0002 });
  sat(x, 1.6); slapback(x, sr, 1.7);
});
const stomp = mono(284, 0.6, (x, sr, r) => {
  drop(x, sr, { f0: 150, f1: 70, fall: 0.02, dec: 0.09, amp: 1 });
  modes(x, sr, [[118, 0.6, 0.12], [187, 0.4, 0.08], [301, 0.3, 0.04]]);
  burst(x, sr, r, { dec: 0.012, amp: 1.2, bp: 1300, q: 0.7 });
  sat(x, 1.7); slapback(x, sr, 1.1);
});

/** The count. Ten shouts built from a throat model; each keeps the vowel of its number. */
const S = { s: 0.5, sf: 5800, sq: 0.9 }, Fr = { s: 0.2, sf: 4300, sq: 0.6 }, T = { s: 0.7, sf: 4200, sq: 0.7 };
const NUM: Phone[][] = [
  [{ d: 0.07, f: [310, 700, 2200], v: 0.7 }, { d: 0.19, f: V.uh, v: 1 }, { d: 0.12, f: V.n, v: 0.45 }],
  [{ d: 0.022, f: V.oo, ...T }, { d: 0.04, f: V.oo, a: 0.6 }, { d: 0.28, f: [330, 1050, 2200], v: 1 }],
  [{ d: 0.07, f: V.er, ...Fr }, { d: 0.06, f: [330, 1100, 1650], v: 0.8 }, { d: 0.28, f: V.ee, v: 1 }],
  [{ d: 0.07, f: V.aw, ...Fr }, { d: 0.32, f: V.aw, v: 1 }],
  [{ d: 0.07, f: V.ah, ...Fr }, { d: 0.17, f: V.ah, v: 1 }, { d: 0.11, f: V.ih, v: 0.9 }, { d: 0.07, f: [250, 1100, 2300], v: 0.35 }],
  [{ d: 0.1, f: V.ih, ...S }, { d: 0.13, f: V.ih, v: 1 }, { d: 0.05, f: V.ih }, { d: 0.12, f: V.ih, ...S }],
  [{ d: 0.09, f: V.eh, ...S }, { d: 0.14, f: V.eh, v: 1 }, { d: 0.05, f: [260, 1200, 2400], v: 0.4 }, { d: 0.07, f: [500, 1500, 2500], v: 0.8 }, { d: 0.1, f: V.n, v: 0.4 }],
  [{ d: 0.12, f: V.ay, v: 1 }, { d: 0.15, f: [330, 2200, 2800], v: 1 }, { d: 0.045, f: V.ih }, { d: 0.03, f: V.ih, ...T }],
  [{ d: 0.07, f: V.n, v: 0.5 }, { d: 0.17, f: V.ah, v: 1 }, { d: 0.12, f: V.ih, v: 0.9 }, { d: 0.11, f: V.n, v: 0.4 }],
  // Ten is never said. It is "out".
  [{ d: 0.24, f: V.ah, v: 1 }, { d: 0.26, f: [420, 850, 2300], v: 1 }, { d: 0.04, f: V.oo }, { d: 0.035, f: V.oo, ...T }],
];
const ref = (n: number) => mono(300 + n, n === 10 ? 1.05 : 0.8, (x, sr, r) => {
  const base = 148 + n * 6.5 + (n === 10 ? 12 : 0);
  const y = throat(sr, NUM[n - 1], { f0: (_, u) => base * (u < 0.3 ? lerp(0.9, 1.14, u / 0.3) : lerp(1.14, 0.8, (u - 0.3) / 0.7)), effort: 0.75 + n * 0.02, rough: 0.12 + n * 0.02, tract: 1.02 }, r);
  svf(y, sr, 'hp', 160); norm([y], 0.8);
  add(x, y); sat(x, 1.6); slapback(x, sr, 1.5);
});

/* ---------- inside the head ---------- */

const heart = mono(320, 0.62, (x, sr, r) => {
  drop(x, sr, { t: 0, f0: 82, f1: 48, fall: 0.03, dec: 0.055, amp: 1, att: 0.009 });
  drop(x, sr, { t: 0.235, f0: 96, f1: 60, fall: 0.03, dec: 0.04, amp: 0.7, att: 0.007 });
  burst(x, sr, r, { att: 0.01, dec: 0.02, amp: 1.7, bp: 210, q: 0.9 });
  burst(x, sr, r, { t: 0.235, att: 0.008, dec: 0.016, amp: 1.2, bp: 260, q: 0.9 });
  sat(x, 2.4); svf(x, sr, 'lp', 480);
});
const ringing: Recipe = function* (sr) {
  const l = make(sr, 4.6), r = make(sr, 4.6);
  for (let i = 0; i < l.length; i++) {
    const t = i / sr, e = smooth(0, 0.05, t) * Math.exp(-t / 1.25);
    const a = Math.sin(TAU * 3140 * t) * (0.8 + 0.2 * Math.sin(TAU * 2.1 * t)), b = Math.sin(TAU * 4410 * t) * 0.4, c = Math.sin(TAU * 2255 * t) * 0.25 * Math.exp(-t / 0.5);
    l[i] = (a + c) * e; r[i] = (a * 0.6 + b + c) * e;
  }
  tail(l, sr, 0.3); tail(r, sr, 0.3); norm([l, r], 0.6);
  return { ch: [l, r], sr };
};

/** Magnesium: a pop, powder fizz, and the capacitor coming back up. */
const flash = mono(330, 1.7, (x, sr, r) => {
  burst(x, sr, r, { dec: 0.007, amp: 1.7, lo: 500, hi: 6000, att: 0.0004 });
  drop(x, sr, { f0: 340, f1: 120, fall: 0.01, dec: 0.022, amp: 0.9 });
  for (let i = 0; i < 46; i++) { const t = 0.006 + r() * r() * 0.36; burst(x, sr, r, { t, dec: 0.0012 + r() * 0.002, amp: 0.34 * (1 - t * 2), bp: 3000 + r() * 6000, q: 2 }); }
  burst(x, sr, r, { t: 0.004, att: 0.004, dec: 0.1, amp: 0.3, lo: 3800, hi: 9000 });
  let ph = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / sr;
    ph += (TAU * (3300 + 3900 * (1 - Math.exp(-t / 0.7)))) / sr;
    x[i] += Math.sin(ph + 0.4 * Math.sin(ph * 0.5)) * 0.035 * smooth(0.05, 0.4, t) * (1 - smooth(0.9, 1.65, t));
  }
  slapback(x, sr, 0.7);
});

/* ---------- his certainty ---------- */

const tick = (v: number) => mono(340 + v, 0.07, (x, sr, r) => {
  const f = v ? 1760 : 2349;
  burst(x, sr, r, { dec: 0.0011, amp: 0.9, bp: f * 2, q: 1.2, att: 0.0002 });
  modes(x, sr, [[f, 0.5, 0.007], [f * 2.32, 0.25, 0.004], [f * 0.5, 0.3, 0.009]], 1, 0, 0.0002);
});
/** One thin glass note when the lie is ripe. Tuned to A4, repitched to the punch he expects. */
const glass = mono(345, 1.7, (x, sr) => {
  modes(x, sr, [[880, 1, 0.42], [882.2, 0.5, 0.4], [1760, 0.3, 0.26], [2640, 0.14, 0.13], [4752, 0.05, 0.05]], 1, 0, 0.006);
});

/* ---------- people ---------- */

type Vow = readonly [number, number, number];
const VOW: Vow[] = [V.ah, V.uh, V.oh, V.eh, V.ih, V.ay, V.er, V.aw];
/** Write a voice into a stereo ring so the loop has no seam. */
function place(l: Float32Array, r: Float32Array, x: Float32Array, at: number, pan: number, g: number): void {
  const n = l.length, a = Math.cos((pan * Math.PI) / 2) * g, b = Math.sin((pan * Math.PI) / 2) * g;
  let j = ((Math.round(at) % n) + n) % n;
  for (let i = 0; i < x.length; i++) { l[j] += x[i] * a; r[j] += x[i] * b; if (++j === n) j = 0; }
}
function far(x: Float32Array, sr: number, dist: number): Float32Array { return svf(x, sr, 'lp', lerp(3600, 1100, dist), 0.6); }

/** Two thousand people talking under their breath. */
const murmur: Recipe = function* (srFull) {
  const sr = Math.round(srFull / 2), r = rng(400), L = 11 * sr;
  const l = new Float32Array(L), rr = new Float32Array(L);
  for (let k = 0; k < 44; k++) {
    const woman = r() < 0.3, f = woman ? 175 + r() * 50 : 92 + r() * 48, pan = r(), dist = 0.25 + r() * 0.75;
    let t = r() * 11, left = 8.6;
    while (left > 0) {
      const ph: Phone[] = []; const n = 4 + Math.floor(r() * 9);
      for (let i = 0; i < n; i++) {
        if (r() < 0.55) ph.push({ d: 0.03 + r() * 0.05, f: r() < 0.5 ? V.n : V.m, v: 0.25, a: r() * 0.3 });
        ph.push({ d: 0.08 + r() * 0.1, f: VOW[Math.floor(r() * VOW.length)], v: 0.55 + r() * 0.45, a: 0.1 });
      }
      const lilt = r() * 6;
      const y = throat(sr, ph, { f0: (q, u) => f * (1.12 - u * 0.26 + 0.07 * Math.sin(q * 5 + lilt)), tract: woman ? 1.16 : 1, effort: 0.25, rough: 0.25 }, r);
      place(l, rr, far(y, sr, dist), t * sr, pan, 0.6 - dist * 0.35);
      const d = y.length / sr + 0.15 + r() * 0.7; t += d; left -= d;
    }
    if (k % 3 === 2) yield;
  }
  // Coughs, chairs.
  for (let i = 0; i < 9; i++) { const x = make(sr, 0.3); burst(x, sr, r, { att: 0.004, dec: 0.03, amp: 0.3, bp: 500 + r() * 900, q: 0.8 }); if (i & 1) burst(x, sr, r, { t: 0.13, att: 0.004, dec: 0.03, amp: 0.2, bp: 700, q: 0.8 }); place(l, rr, x, r() * L, r(), 0.5); }
  hall(l, rr, sr, 1.5, 0.75, 2300, true);
  yield;
  // The air of the building.
  for (const ch of [l, rr]) {
    const xf = sr, x = new Float32Array(L + xf);
    for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1;
    svf(x, sr, 'bp', 340, 0.45); svf(x, sr, 'lp', 1500);
    let e = 0; for (let i = 0; i < L; i++) e += ch[i] * ch[i]; const g = Math.sqrt(e / L) * 1.1;
    let e2 = 0; for (let i = 0; i < L; i++) e2 += x[i] * x[i]; const k = g / Math.sqrt(e2 / L);
    for (let i = 0; i < L; i++) { const w = i < xf ? i / xf : 1; ch[i] += k * (x[i] * Math.sqrt(w) + (i < xf ? x[L + i] * Math.sqrt(1 - w) : 0)); }
  }
  norm([l, rr], 0.8);
  return { ch: [l, rr], sr };
};

function holler(sr: number, r: Rng, o: { v?: Vow; to?: Vow; d?: number; up?: number; hard?: number }): Float32Array {
  const woman = r() < 0.3, f = woman ? 320 + r() * 130 : 185 + r() * 120, d = (o.d ?? 0.5) * (0.75 + r() * 0.5), v = o.v ?? VOW[Math.floor(r() * 4)];
  const up = o.up ?? 0.12, j = r() * 6;
  return throat(sr, [{ d: d * 0.25, f: v, v: 0.8, a: 0.4 }, { d: d * 0.45, f: v, v: 1, a: 0.2 }, { d: d * 0.3, f: o.to ?? v, v: 0.55, a: 0.3 }],
    { f0: (t, u) => f * (1 + up * Math.sin(u * Math.PI) - 0.14 * u + 0.012 * Math.sin(t * 34 + j)), tract: woman ? 1.17 : 0.96 + r() * 0.1, effort: o.hard ?? 0.85, rough: 0.35, glide: 0.05 }, r);
}
function handclap(sr: number, r: Rng): Float32Array {
  const x = make(sr, 0.12), f = 900 + r() * 900;
  for (let i = 0; i < 3; i++) burst(x, sr, r, { t: i * 0.0045 * (0.7 + r() * 0.6), dec: i === 2 ? 0.014 : 0.003, amp: 1, bp: f, q: 1.4, att: 0.0003 });
  return x;
}
function whistle(sr: number, r: Rng): Float32Array {
  const x = make(sr, 0.6), f = 1900 + r() * 700; let ph = 0;
  for (let i = 0; i < x.length; i++) { const t = i / sr; ph += (TAU * f * (1 + 0.28 * smooth(0.14, 0.24, t) - 0.35 * smooth(0.3, 0.55, t))) / sr; x[i] = Math.sin(ph) * smooth(0, 0.05, t) * (1 - smooth(0.42, 0.58, t)) + (r() - 0.5) * 0.04; }
  return x;
}

/** On their feet. */
const excited: Recipe = function* (srFull) {
  const sr = Math.round(srFull / 2), r = rng(401), L = 7 * sr;
  const l = new Float32Array(L), rr = new Float32Array(L);
  for (let k = 0; k < 40; k++) {
    let left = 5.6, t = r() * 7; const pan = r(), dist = 0.15 + r() * 0.85;
    while (left > 0) { const y = holler(sr, r, { d: 0.35 + r() * 0.8 }); place(l, rr, far(y, sr, dist), t * sr, pan, 0.7 - dist * 0.4); const d = y.length / sr + 0.05 + r() * 0.35; t += d; left -= d; }
    if (k % 2) yield;
  }
  for (let i = 0; i < 170; i++) place(l, rr, handclap(sr, r), r() * L, r(), 0.05 + r() * 0.12);
  for (let i = 0; i < 4; i++) place(l, rr, whistle(sr, r), r() * L, r(), 0.035);
  hall(l, rr, sr, 1.7, 0.85, 2700, true);
  norm([l, rr], 0.8);
  return { ch: [l, rr], sr };
};

function crowdShot(seed: number, len: number, voices: number, make1: (sr: number, r: Rng, k: number) => [Float32Array, number], air: number, env: (t: number) => number): Recipe {
  return function* (srFull) {
    const sr = Math.round(srFull / 2), r = rng(seed), L = Math.ceil(len * sr);
    const l = new Float32Array(L), rr = new Float32Array(L);
    for (let k = 0; k < voices; k++) {
      const [y, at] = make1(sr, r, k), pan = r(), dist = r();
      far(y, sr, dist);
      const a = Math.cos((pan * Math.PI) / 2), b = Math.sin((pan * Math.PI) / 2), g = 0.8 - dist * 0.5;
      add(l, y, Math.round(at * sr), a * g); add(rr, y, Math.round(at * sr), b * g);
      if (k % 2) yield;
    }
    let e = 0; for (let i = 0; i < L; i++) e += l[i] * l[i]; const g = Math.sqrt(e / L) * air;
    for (const ch of [l, rr]) {
      const n = new Float32Array(L); for (let i = 0; i < L; i++) n[i] = r() * 2 - 1;
      svf(n, sr, 'bp', 950, 0.5); svf(n, sr, 'lp', 3200);
      for (let i = 0; i < L; i++) ch[i] += n[i] * g * 4;
    }
    hall(l, rr, sr, 1.6, 0.8, 2600);
    for (let i = 0; i < L; i++) { const w = env(i / sr); l[i] *= w; rr[i] *= w; }
    head(l, sr, 0.01); head(rr, sr, 0.01); tail(l, sr, 0.25); tail(rr, sr, 0.25); norm([l, rr], 0.85);
    return { ch: [l, rr], sr };
  };
}
/** Near miss: breath in, then "oooh". */
const ooh = (v: number) => crowdShot(410 + v, 1.9, 30, (sr, r) => [holler(sr, r, { v: v ? V.oh : V.oo, to: v ? V.oo : V.oh, d: 0.95, up: v ? -0.05 : 0.22, hard: 0.35 }), r() * 0.16], 0.35, (t) => smooth(0, 0.14, t) * (1 - smooth(0.9, 1.9, t)));
/** Heavy one lands: "ohh", falling. */
const ohh = crowdShot(413, 2.2, 36, (sr, r) => [holler(sr, r, { v: V.aw, to: V.oh, d: 1.05, up: 0.1, hard: 0.75 }), r() * 0.14], 0.4, (t) => smooth(0, 0.07, t) * (1 - smooth(0.8, 2.2, t)));
const roar = crowdShot(414, 5.6, 84, (sr, r, k) => [holler(sr, r, { v: k % 3 ? V.ah : V.aw, d: 1.1 + r() * 1.4, up: 0.2, hard: 1 }), k < 34 ? r() * 0.25 : 0.2 + r() * 2.9], 0.6, (t) => (0.35 + 0.65 * smooth(0, 0.35, t)) * (1 - 0.95 * smooth(2.4, 5.6, t)));

const LINES: Phone[][] = [
  [{ d: 0.05, f: V.eh, a: 0.8 }, { d: 0.2, f: V.eh, v: 1 }, { d: 0.14, f: V.ee, v: 0.8 }],
  [{ d: 0.05, f: V.uh, a: 0.8 }, { d: 0.09, f: V.uh, v: 1 }, { d: 0.05, f: V.m, v: 0.4 }, { d: 0.22, f: V.aw, v: 1 }, { d: 0.1, f: V.n, v: 0.4 }],
  [{ d: 0.05, f: V.m, v: 0.3 }, { d: 0.16, f: V.ah, v: 1 }, { d: 0.05, f: V.n, v: 0.4 }, { d: 0.22, f: V.ee, v: 0.9 }],
  [{ d: 0.06, f: V.er, a: 0.5 }, { d: 0.12, f: V.ih, v: 1 }, { d: 0.05, f: V.ih }, { d: 0.09, f: V.ih, v: 0.9 }, { d: 0.12, f: V.m, v: 0.5 }],
  [{ d: 0.45, f: V.oh, v: 1 }, { d: 0.2, f: V.oo, v: 0.6 }],
  [{ d: 0.12, f: V.uh, v: 1 }, { d: 0.07, f: V.m, v: 0.3 }, { d: 0.34, f: V.ah, v: 1 }],
];
const shout = (v: number): Recipe => function* (srFull) {
  const sr = Math.round(srFull / 2), r = rng(430 + v), woman = v === 2 || v === 5, f = woman ? 340 : 190 + v * 14;
  const y = throat(sr, LINES[v], { f0: (_, u) => f * (0.95 + 0.25 * Math.sin(Math.min(1, u * 1.3) * Math.PI)), tract: woman ? 1.17 : 1, effort: 0.9, rough: 0.4, glide: 0.03 }, r);
  svf(y, sr, 'hp', 260); svf(y, sr, 'lp', 2700); norm([y], 0.8);
  const l = make(sr, y.length / sr + 1.1), rr = l.slice();
  add(l, y); add(rr, y, Math.round(0.004 * sr), 0.9);
  hall(l, rr, sr, 1.3, 0.55, 2400);
  tail(l, sr, 0.3); tail(rr, sr, 0.3); norm([l, rr], 0.8);
  return { ch: [l, rr], sr };
};
const claps: Recipe = function* (srFull) {
  const sr = srFull, r = rng(440), l = make(sr, 1.5), rr = make(sr, 1.5);
  const who = [handclap(sr, r), handclap(sr, r), handclap(sr, r)];
  for (let i = 0; i < 9; i++) { const t = 0.02 + i * 0.1 + r() * 0.035, k = i % 3; add(l, who[k], Math.round(t * sr), 0.7 - k * 0.2); add(rr, who[k], Math.round(t * sr), 0.3 + k * 0.2); }
  svf(l, sr, 'lp', 3600); svf(rr, sr, 'lp', 3600); hall(l, rr, sr, 1.2, 0.4, 2600); tail(l, sr, 0.3); tail(rr, sr, 0.3); norm([l, rr], 0.7);
  return { ch: [l, rr], sr };
};

/* ---------- the band ---------- */

/** Gut string, fingers, a big wooden box. Karplus-Strong with a body. */
const bass = (hz: number, seed: number) => mono(seed, 2.4, (x, sr, r) => {
  const N = sr / hz, size = Math.ceil(N) + 2, d = new Float32Array(size);
  const ex = new Float32Array(size); for (let i = 0; i < size; i++) ex[i] = r() * 2 - 1;
  svf(ex, sr, 'lp', 620, 0.6);
  // Plucked a fifth of the way along: notch the harmonics that live there.
  const comb = Math.round(N * 0.21); for (let i = 0; i < size; i++) d[i] = ex[i] - ex[(i + size - comb) % size] * 0.8;
  let w = 0, lp = 0; const g = Math.pow(0.001, 1 / (hz * 2.1)), c = 0.42;
  const fl = Math.floor(N - 0.9), fr = N - 0.9 - fl;
  for (let i = 0; i < x.length; i++) {
    const a = d[(w - fl + size * 2) % size], b = d[(w - fl - 1 + size * 2) % size], y = a + (b - a) * fr;
    lp += c * (y - lp); d[w] = lp * g; if (++w === size) w = 0;
    x[i] = y;
  }
  norm([x], 1);
  const box = x.slice(); svf(box, sr, 'bp', 108, 2.2); add(x, box, 0, 0.5);
  const wood = x.slice(); svf(wood, sr, 'bp', 235, 1.8); add(x, wood, 0, 0.55);
  drop(x, sr, { f0: hz * 1.25, f1: hz, fall: 0.012, dec: 0.45, amp: 0.55, att: 0.006 });
  burst(x, sr, r, { dec: 0.007, amp: 0.4, bp: 1250, q: 1, att: 0.001 });
  svf(x, sr, 'lp', 2200); sat(x, 1.5);
  for (let i = 0; i < x.length; i++) x[i] *= 1 - smooth(1.1, 2.4, i / sr);
});
const ride = mono(460, 1.9, (x, sr, r) => {
  for (let i = 0; i < 90; i++) modes(x, sr, [[1900 + 9500 * r(), 0.02 + 0.045 * r(), 0.1 + 0.42 * r()]]);
  burst(x, sr, r, { att: 0.004, dec: 0.2, amp: 0.16, lo: 4800 });
  modes(x, sr, [[3180, 0.3, 0.05], [4730, 0.2, 0.04], [612, 0.08, 0.2]]);
  burst(x, sr, r, { dec: 0.002, amp: 0.5, lo: 3500 });
}, 0.7);
const hat = mono(461, 0.16, (x, sr, r) => {
  burst(x, sr, r, { att: 0.001, dec: 0.018, amp: 1, lo: 6200 });
  modes(x, sr, [[5400, 0.1, 0.02], [7900, 0.1, 0.016], [340, 0.12, 0.012]]);
}, 0.6);
const brush = (v: number) => mono(462 + v, 0.36, (x, sr, r) => {
  // Wires land one after another, then the snares answer.
  for (let i = 0; i < 12; i++) burst(x, sr, r, { t: r() * 0.012, dec: 0.01 + r() * 0.02, amp: 0.3, bp: 2600 + r() * 3600, q: 0.9, att: 0.001 });
  burst(x, sr, r, { t: 0.004, dec: v ? 0.075 : 0.05, amp: 0.7, bp: 3300, q: 0.6, att: 0.004 });
  modes(x, sr, [[186, 0.3, 0.05], [332, 0.14, 0.03]]);
}, 0.8);
/** One circle of the brush: a breath, not a hit. */
const swirl = mono(465, 1, (x, sr, r) => {
  for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1;
  svf(x, sr, 'bp', (t) => 2700 + 1500 * Math.sin(Math.PI * t), 0.7); svf(x, sr, 'hp', 900);
  let g = 1; for (let i = 0; i < x.length; i++) { const t = i / sr; if (i % 90 === 0) g = 0.7 + 0.6 * r(); x[i] *= Math.sin(Math.PI * clamp(t / 0.98, 0, 1)) ** 1.5 * g; }
  svf(x, sr, 'lp', 7000);
}, 0.6);
const kick = mono(466, 0.4, (x, sr, r) => {
  drop(x, sr, { f0: 118, f1: 54, fall: 0.022, dec: 0.085, amp: 1, att: 0.003 });
  burst(x, sr, r, { dec: 0.008, amp: 0.3, bp: 900, q: 0.8 }); sat(x, 1.5);
});
const tom = mono(467, 0.7, (x, sr, r) => {
  drop(x, sr, { f0: 128, f1: 92, fall: 0.05, dec: 0.17, amp: 1, att: 0.002 });
  modes(x, sr, [[147, 0.4, 0.11], [212, 0.25, 0.07], [305, 0.12, 0.04]]);
  burst(x, sr, r, { dec: 0.012, amp: 0.45, bp: 1500, q: 0.7 }); sat(x, 1.4);
});
/** Vibraphone with the motor on slow. */
const vibe = (hz: number, seed: number): Recipe => function* (sr) {
  const l = make(sr, 3.6), rr = make(sr, 3.6);
  modes(l, sr, [[hz, 1, 1.1], [hz * 3.98, 0.16, 0.3], [hz * 9.9, 0.035, 0.06], [hz * 1.0015, 0.2, 1]], 1, 0, 0.002);
  burst(l, sr, rng(seed), { dec: 0.004, amp: 0.1, bp: 1400, q: 1 });
  rr.set(l);
  for (let i = 0; i < l.length; i++) { const t = i / sr, m = 0.2 * Math.sin(TAU * 4.3 * t); l[i] *= 0.8 + m; rr[i] *= 0.8 - m * 0.8; }
  tail(l, sr, 0.5); tail(rr, sr, 0.5); norm([l, rr], 0.8);
  return { ch: [l, rr], sr };
};

/* ---------- ink ---------- */

const key = (v: number) => mono(480 + v, 0.15, (x, sr, r) => {
  const w = 1 + (r() - 0.5) * 0.2;
  // Lever, then the slug on the platen.
  burst(x, sr, r, { dec: 0.0015, amp: 0.4, bp: 2700 * w, q: 1, att: 0.0003 });
  burst(x, sr, r, { t: 0.011, dec: 0.004, amp: 1.5, bp: 3100 * w, q: 0.7, att: 0.0002 });
  modes(x, sr, [[388 * w, 0.5, 0.012], [1460 * w, 0.4, 0.009], [2890 * w, 0.3, 0.006], [5130 * w, 0.16, 0.012]], 1, 0.011, 0.0003);
  drop(x, sr, { t: 0.011, f0: 210, f1: 130, fall: 0.01, dec: 0.018, amp: 0.7 });
  sat(x, 1.5);
}, 0.8);
const uiTick = mono(485, 0.05, (x, sr, r) => {
  burst(x, sr, r, { dec: 0.0013, amp: 1, bp: 2500, q: 1, att: 0.0002 });
  modes(x, sr, [[1240, 0.35, 0.005], [470, 0.3, 0.008]]);
}, 0.6);
/** Type block dropped into the forme and planed level. */
const uiSelect = mono(486, 0.26, (x, sr, r) => {
  burst(x, sr, r, { dec: 0.003, amp: 1.2, bp: 1900, q: 0.8, att: 0.0003 });
  modes(x, sr, [[262, 0.7, 0.03], [418, 0.5, 0.022], [1105, 0.35, 0.01], [2230, 0.2, 0.006]]);
  drop(x, sr, { f0: 190, f1: 82, fall: 0.015, dec: 0.045, amp: 1 });
  sat(x, 1.8);
});
/** Carriage going home, short. */
const uiBack = mono(487, 0.26, (x, sr, r) => {
  for (let i = 0; i < 6; i++) { const t = i * 0.021 * (1 - i * 0.03); burst(x, sr, r, { t, dec: 0.0016, amp: 0.3 + i * 0.06, bp: 2600 - i * 130, q: 1.6, att: 0.0002 }); modes(x, sr, [[1750 - i * 60, 0.16, 0.004]], 1, t); }
  modes(x, sr, [[340, 0.5, 0.018], [890, 0.3, 0.01]], 1, 0.125);
  burst(x, sr, r, { t: 0.125, dec: 0.003, amp: 0.8, bp: 1500, q: 0.8 });
}, 0.75);
const platen = mono(488, 0.75, (x, sr, r) => {
  // Lever, squeeze, thunk, release.
  burst(x, sr, r, { dec: 0.003, amp: 0.5, bp: 1400, q: 1.2 });
  burst(x, sr, r, { t: 0.01, att: 0.05, dec: 0.03, amp: 0.35, bp: 420, q: 1 });
  drop(x, sr, { t: 0.09, f0: 160, f1: 58, fall: 0.02, dec: 0.1, amp: 1.2 });
  modes(x, sr, [[83, 0.6, 0.12], [137, 0.5, 0.1], [223, 0.4, 0.07], [467, 0.3, 0.035], [1180, 0.12, 0.02]], 1, 0.09);
  burst(x, sr, r, { t: 0.09, dec: 0.012, amp: 1.1, bp: 1100, q: 0.7 });
  burst(x, sr, r, { t: 0.33, att: 0.01, dec: 0.035, amp: 0.25, bp: 2600, q: 0.7 });
  sat(x, 1.8);
});
const uiStamp = mono(489, 0.36, (x, sr, r) => {
  drop(x, sr, { f0: 230, f1: 88, fall: 0.012, dec: 0.05, amp: 1.2 });
  burst(x, sr, r, { dec: 0.013, amp: 1.4, bp: 760, q: 0.7, att: 0.0008 });
  burst(x, sr, r, { t: 0.002, dec: 0.03, amp: 0.4, bp: 2600, q: 0.6, att: 0.002 });
  burst(x, sr, r, { t: 0.13, att: 0.006, dec: 0.012, amp: 0.25, bp: 1900, q: 1 });
  modes(x, sr, [[176, 0.5, 0.05], [310, 0.3, 0.03]]); sat(x, 2);
});
/** "Presents." One slam of the big press, and somewhere under it the ring bell, an octave and more down. */
const sting: Recipe = function* (sr) {
  const r = rng(493), x = make(sr, 2.6), l = make(sr, 2.6), rr = make(sr, 2.6);
  drop(x, sr, { f0: 210, f1: 52, fall: 0.022, dec: 0.09, amp: 1.3 });
  modes(x, sr, [[78, 0.6, 0.11], [131, 0.6, 0.1], [223, 0.5, 0.08], [467, 0.4, 0.04], [1180, 0.2, 0.02], [2320, 0.14, 0.012]]);
  burst(x, sr, r, { dec: 0.02, amp: 1.8, bp: 820, q: 0.6, att: 0.0006 });
  burst(x, sr, r, { dec: 0.006, amp: 1.2, lo: 2400, hi: 8000, att: 0.0003 });
  sat(x, 2.4);
  // The bed settles; paper comes off the type.
  burst(x, sr, r, { t: 0.21, att: 0.012, dec: 0.03, amp: 0.2, bp: 2900, q: 0.7 });
  modes(x, sr, [[318, 0.16, 0.03], [705, 0.1, 0.016]], 1, 0.19);
  const f = 293.66;
  for (const [m, a, d] of [[0.5, 0.34, 0.75], [1, 0.5, 0.7], [1.506, 0.24, 0.5], [2.02, 0.28, 0.42], [2.74, 0.2, 0.28], [3.41, 0.13, 0.2], [4.23, 0.09, 0.13]] as const) {
    modes(l, sr, [[f * m * 0.9984, a, d]], 1, 0, 0.003); modes(rr, sr, [[f * m * 1.0016, a, d * 0.95]], 1, 0, 0.003);
  }
  for (const ch of [l, rr]) for (let i = 0; i < ch.length; i++) ch[i] = ch[i] * 1.15 + x[i];
  hall(l, rr, sr, 1.1, 0.28, 2600);
  for (const ch of [l, rr]) { dc(ch, sr); head(ch, sr, 0.0003); tail(ch, sr, 0.5); }
  norm([l, rr], 0.9);
  return { ch: [l, rr], sr };
};
const ratchet = mono(490, 0.12, (x, sr, r) => {
  for (let i = 0; i < 2; i++) { burst(x, sr, r, { t: i * 0.036, dec: 0.002, amp: 1 - i * 0.4, bp: 2300, q: 1.3, att: 0.0002 }); modes(x, sr, [[930, 0.4, 0.007], [2140, 0.3, 0.005]], 1 - i * 0.4, i * 0.036); }
}, 0.7);
const roller = mono(491, 0.42, (x, sr, r) => {
  burst(x, sr, r, { att: 0.13, dec: 0.06, amp: 1, bp: 900, q: 0.8 });
  for (let i = 0; i < 15; i++) burst(x, sr, r, { t: 0.02 + i * 0.022, dec: 0.003, amp: 0.25, bp: 1500, q: 2 });
}, 0.7);
const paper = mono(492, 0.34, (x, sr, r) => {
  burst(x, sr, r, { att: 0.05, dec: 0.05, amp: 1, bp: 4200, q: 0.6 });
  for (let i = 0; i < 22; i++) burst(x, sr, r, { t: 0.02 + r() * 0.2, dec: 0.0015, amp: 0.7 * r(), bp: 2500 + r() * 4500, q: 1.2 });
}, 0.6);

/* ---------- the replay ---------- */

/** Everything running backwards into the punch. Ends exactly on its last sample. */
export const SWELL = 2.4;
const swell: Recipe = function* (sr) {
  const r = rng(500), l = make(sr, SWELL), rr = make(sr, SWELL);
  for (const [ch, s] of [[l, 0], [rr, 1]] as const) {
    for (let i = 0; i < 26; i++) modes(ch, sr, [[900 + 5200 * r() ** 1.6, 0.05, 0.25 + 0.45 * r()]]);
    modes(ch, sr, [[146.8, 0.4, 0.8], [220 + s, 0.35, 0.7], [311.1, 0.3, 0.6], [440 - s, 0.2, 0.5]]);
    burst(ch, sr, r, { dec: 0.33, amp: 0.55, bp: 700, q: 0.5 });
    burst(ch, sr, r, { dec: 0.16, amp: 0.5, bp: 2600, q: 0.5 });
    yield;
  }
  hall(l, rr, sr, 1.6, 0.5, 3500);
  for (const ch of [l, rr]) { tail(ch, sr, 0.5); reverse(ch); tail(ch, sr, 0.004); }
  norm([l, rr], 0.85);
  return { ch: [l, rr], sr };
};
const rumble: Recipe = function* (srFull) {
  const sr = Math.round(srFull / 4), L = 5 * sr, xf = sr, r = rng(501), out: Float32Array[] = [];
  for (let c = 0; c < 2; c++) {
    const x = new Float32Array(L + xf); for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1;
    svf(x, sr, 'lp', 130, 0.9); svf(x, sr, 'hp', 34);
    norm([x], 1);
    const y = new Float32Array(L);
    for (let i = 0; i < L; i++) { const w = i < xf ? i / xf : 1; y[i] = x[i] * Math.sqrt(w) + (i < xf ? x[L + i] * Math.sqrt(1 - w) : 0) + 0.12 * Math.sin((TAU * 49.2 * i) / sr) * (1 + 0.5 * Math.sin((TAU * 0.6 * i) / sr)); }
    out.push(y);
  }
  norm(out, 0.7);
  return { ch: out, sr };
};

/** Impulse response of a hard hall full of coats. */
const ir: Recipe = function* (sr) {
  const r = rng(510), l = make(sr, 1.25), rr = make(sr, 1.25);
  for (const ch of [l, rr]) {
    for (let i = 0; i < ch.length; i++) { const t = i / sr; ch[i] = (r() * 2 - 1) * Math.exp(-t / 0.2) * smooth(0, 0.03, t); }
    svf(ch, sr, 'lp', (t) => 900 + 5200 * Math.exp(-t / 0.16), 0.6); svf(ch, sr, 'hp', 170);
    for (let i = 0; i < 7; i++) { const at = Math.round((0.009 + r() * 0.06) * sr); ch[at] += (r() < 0.5 ? -1 : 1) * (0.7 - i * 0.07); }
    tail(ch, sr, 0.2);
  }
  let e = 0; for (let i = 0; i < l.length; i++) e += l[i] * l[i] + rr[i] * rr[i];
  const g = 1 / Math.sqrt(e / 2); for (const ch of [l, rr]) for (let i = 0; i < ch.length; i++) ch[i] *= g;
  return { ch: [l, rr], sr };
};

export const RECIPES = {
  ui_tick: uiTick, ui_select: uiSelect, ui_back: uiBack, ui_press: platen, ui_stamp: uiStamp, sting, key0: key(0), key1: key(1), key2: key(2),
  jab0: blow(0, 0), jab1: blow(0, 1), jab2: blow(0, 2), cross0: blow(1, 0), cross1: blow(1, 1), hook0: blow(2, 0), hook1: blow(2, 1),
  upper0: blow(3, 0), upper1: blow(3, 1), body0: blow(4, 0), body1: blow(4, 1),
  glove0: glove(0), glove1: glove(1), glove2: glove(2), crush, guardbreak, sub, crack, snap, lock, half,
  swish0: swish(0), swish1: swish(1), swish2: swish(2), swish3: swish(3), swish4: swish(4),
  tch0: tch(0), tch1: tch(1), tch2: tch(2), tch3: tch(3), huh0: huh(0), huh1: huh(1), huh2: huh(2), hup, pant,
  shuffle0: shuffle(0), shuffle1: shuffle(1), shuffle2: shuffle(2), shuffle3: shuffle(3), squeak, thump, creak0: creak(0), creak1: creak(1),
  bell, clapper, stomp, ref1: ref(1), ref2: ref(2), ref3: ref(3), ref4: ref(4), ref5: ref(5), ref6: ref(6), ref7: ref(7), ref8: ref(8), ref9: ref(9), ref10: ref(10),
  heart, ringing, flash, tick0: tick(0), tick1: tick(1), glass,
  murmur, excited, ooh0: ooh(0), ooh1: ooh(1), ohh, roar,
  shout0: shout(0), shout1: shout(1), shout2: shout(2), shout3: shout(3), shout4: shout(4), shout5: shout(5), claps,
  bassA: bass(55, 450), bassE: bass(82.41, 451), bassB: bass(123.47, 452), ride, hat, brush0: brush(0), brush1: brush(1), swirl, kick, tom,
  vibeA: vibe(220, 470), vibeB: vibe(440, 471),
  ratchet, roller, paper, swell, rumble, ir,
} satisfies Record<string, Recipe>;
export type SoundId = keyof typeof RECIPES;
export const ALL = Object.keys(RECIPES) as SoundId[];

/** What each part of the evening needs first. Everything else follows when the queue is idle. */
export const GROUPS = {
  ui: ['ui_tick', 'ui_select', 'ui_back', 'ui_press', 'ui_stamp', 'sting', 'key0', 'key1', 'key2'],
  band: ['ir', 'bassA', 'bassE', 'bassB', 'brush0', 'brush1', 'swirl', 'ride', 'hat', 'kick', 'tom', 'vibeA', 'vibeB'],
  gloves: ['jab0', 'cross0', 'hook0', 'upper0', 'body0', 'glove0', 'tch0', 'swish0', 'swish1', 'swish2', 'swish3', 'swish4', 'lock', 'tick0', 'tick1', 'snap', 'half', 'glass', 'bell', 'sub', 'crack',
    'tch1', 'tch2', 'tch3', 'glove1', 'glove2', 'jab1', 'jab2', 'cross1', 'hook1', 'upper1', 'body1', 'crush', 'guardbreak', 'huh0', 'huh1', 'huh2', 'hup', 'pant', 'heart', 'ringing'],
  hall: ['murmur', 'shuffle0', 'shuffle1', 'shuffle2', 'shuffle3', 'squeak', 'thump', 'creak0', 'creak1', 'ohh', 'ooh0', 'ooh1', 'roar', 'flash', 'clapper', 'stomp', 'excited',
    'ref1', 'ref2', 'ref3', 'ref4', 'ref5', 'ref6', 'ref7', 'ref8', 'ref9', 'ref10', 'claps', 'shout0', 'shout1', 'shout2', 'shout3', 'shout4', 'shout5'],
  replay: ['swell', 'rumble'],
  press: ['ratchet', 'roller', 'paper'],
} as const satisfies Record<string, readonly SoundId[]>;
export type Group = keyof typeof GROUPS;
