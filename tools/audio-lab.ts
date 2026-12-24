/** Listening room, and the offline renderer behind tools/render-audio.mjs. Dev only. */
import type { FrameInfo } from '../src/contracts';
import { createAudio } from '../src/audio';
import { Bank } from '../src/audio/bank';
import { Engine, REPLAY, type Scene } from '../src/audio/engine';
import type { Bus } from '../src/audio/mixer';
import { ALL, type SoundId } from '../src/audio/recipes';
import {
  Act, BODY, CROSS, HOOK, IN, JAB, OPEN, PLAYER_BODY, PLAYER_MIND, PUNCHES, Phase, UPPER, beliefAbout, createFight, punchBit, step,
  type InputMask, type Punch, type Side, type SimEvent, type SimState,
} from '../src/sim';

const lcg = (seed: number) => { let a = seed >>> 0; return () => ((a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 4294967296); };
const spec = (id: string, over: Partial<typeof PLAYER_BODY> = {}) => ({ id, body: { ...PLAYER_BODY, ...over }, mind: PLAYER_MIND });

/** What happens, frame by frame. `tick` returns the frame to hear, or null. */
interface Scenario { len: number; music?: number; start(e: Engine): void; frame?(t: number, e: Engine): FrameInfo | null }

const info = (s: SimState, events: SimEvent[], mySide: Side | null = 0): FrameInfo => ({ prev: s, cur: s, alpha: 0, events, dt: 1 / 60, mySide });

/** Somebody who sells the jab and then cashes it in. */
function seller(r: () => number) {
  let wait = 30;
  return (s: SimState, i: Side): InputMask => {
    const me = s.f[i], he = s.f[i ? 0 : 1];
    if (s.phase === Phase.COUNT && s.count!.side === i) return s.count!.t % 45 === 0 ? punchBit(s.count!.seq[s.count!.pos]) : 0;
    if (s.phase !== Phase.FIGHT || --wait > 0) return 0;
    if (me.act !== Act.IDLE && me.act !== Act.REFLEX && me.act !== Act.RECOVER) return 0;
    if (he.act === Act.WINDUP && r() < 0.35) { wait = 20; return [IN.SLIP_L, IN.SLIP_R, IN.DUCK, IN.PULL][Math.floor(r() * 4)]; }
    const b = beliefAbout(he, me);
    let top = 0; for (const p of PUNCHES) if (b[p] > b[top]) top = p;
    wait = 14 + Math.floor(r() * 46);
    if (b[top] > 0.52 && r() < 0.7) { const alt = PUNCHES.filter((p) => p !== top); return punchBit(alt[Math.floor(r() * 4)]); }
    return punchBit(r() < 0.75 ? JAB : (Math.floor(r() * 5) as Punch));
  };
}
function bout(seed: number, over: [object, object], opts: { intro?: boolean; roundTicks?: number; prep?: (s: SimState) => void } = {}, bots?: [((s: SimState, i: Side) => InputMask) | null, ((s: SimState, i: Side) => InputMask) | null]) {
  const s = createFight({ specs: [spec('a', over[0]), spec('b', over[1])], noIntro: !opts.intro, roundTicks: opts.roundTicks ?? 3600 });
  opts.prep?.(s);
  const r = lcg(seed), a = bots ? bots[0] : seller(r), b = bots ? bots[1] : seller(r);
  const log: { t: number; e: SimEvent }[] = [];
  return { s, log, tick(t: number): FrameInfo { const ev: SimEvent[] = []; step(s, a?.(s, 0) ?? 0, b?.(s, 1) ?? 0, ev); for (const e of ev) log.push({ t, e }); return info(s, ev); } };
}
let lastLog: { t: number; e: SimEvent }[] = [];

const hitEv = (side: Side, punch: Punch, result: 'clean' | 'block' | 'crush' | 'guardbreak', dmg: number, bits: number, id: number): SimEvent =>
  ({ id: `x${id}`, tick: id, k: 'hit', side, punch, result, dmg, bits, p: 2 ** -bits, top: JAB, topP: 0.8, counter: false, wrongWay: false });

function sheet(rows: [number, SimEvent[]][], len: number): Scenario {
  const s = createFight({ specs: [spec('a'), spec('b')], noIntro: true }); let i = 0;
  return { len, music: 0, start: (e) => { e.scene('fight'); e.crowd.level = 0; }, frame: (t) => { const ev: SimEvent[] = []; while (i < rows.length && rows[i][0] <= t) ev.push(...rows[i++][1]); s.tick++; s.f[0].sinceThrow = s.f[1].sinceThrow = 0; s.phase = Phase.INTRO; return info(s, ev); } };
}

const SCENARIOS: Record<string, () => Scenario> = {
  fight: () => { const b = bout(11, [{}, {}], { intro: true }); lastLog = b.log; return { len: 40, start: (e) => e.scene('fight'), frame: (t) => b.tick(t) }; },
  losing: () => { const b = bout(5, [{ power: 0.7, chin: 0.7 }, { power: 1.35 }], {}); lastLog = b.log; return { len: 40, start: (e) => e.scene('fight'), frame: (t) => b.tick(t) }; },
  /** Six jabs into his head, a hook, then more jabs and one too many. He never throws. */
  belief: () => {
    const plan: [number, InputMask][] = [[1, 0], [2.2, 1], [3.1, 1], [4, 1], [4.9, 1], [5.8, 1], [6.7, 1], [9.6, 1], [10.5, 4], [12, 1], [12.9, 1], [13.8, 1], [15, 1], [16, 2], [17, 8], [18, 16], [19, 4]];
    let i = 0;
    const b = bout(1, [{}, {}], {}, [(s) => { const t = s.tick / 60; if (i < plan.length && t >= plan[i][0]) return plan[i++][1]; return 0; }, null]); lastLog = b.log;
    return { len: 22, start: (e) => { e.scene('fight'); }, frame: (t) => b.tick(t) };
  },
  /** The same, nothing else in the room. */
  beliefsolo: () => { const s = SCENARIOS.belief(); return { ...s, music: 0, start: (e) => { e.scene('fight'); e.crowd.level = 0; } }; },
  menu: () => ({ len: 60, start: (e) => e.scene('menu') }),
  corner: () => ({ len: 16, start: (e) => { e.scene('fight'); e.scene('corner'); } }),
  replay: () => { const s = createFight({ specs: [spec('a'), spec('b')], noIntro: true }); return { len: 8, start: (e) => { e.scene('fight'); }, frame: (t, e) => { if (t > 0.6) { e.scene('replay'); } return info(s, []); } }; },
  paperwin: () => ({ len: 26, start: (e) => { e.band.won = true; e.scene('paper'); } }),
  paperlose: () => ({ len: 26, start: (e) => { e.band.won = false; e.scene('paper'); } }),
  /** Down, and the count runs out. */
  countme: () => { const b = bout(3, [{}, {}], { prep: (s) => { s.f[0].chin = 1; s.f[0].sinceHit = 0; } }, [null, (s) => (s.tick === 60 ? IN.HOOK : 0)]); lastLog = b.log; return { len: 17, start: (e) => e.scene('fight'), frame: (t) => b.tick(t) }; },
  counthim: () => { const b = bout(3, [{}, {}], { prep: (s) => { s.f[1].chin = 1; s.f[1].sinceHit = 0; } }, [(s) => (s.tick === 60 ? IN.HOOK : 0), null]); lastLog = b.log; return { len: 17, start: (e) => e.scene('fight'), frame: (t) => b.tick(t) }; },
  lastten: () => { const b = bout(8, [{}, {}], { roundTicks: 1000 }); lastLog = b.log; return { len: 19, start: (e) => e.scene('fight'), frame: (t) => b.tick(t) }; },
  /** He throws one thing until I believe it, then the other. */
  wince: () => { const sure = (s: SimState) => { for (const m of [s.f[0].mind, s.f[1].mind]) { m.c0[0] = 40; m.c2[(OPEN * 6 + OPEN) * 5] = 40; m.c1[OPEN * 5] = 40; } };
    const b = bout(2, [{}, {}], { prep: sure }, [(s) => (s.tick === 420 ? IN.HOOK : 0), (s) => (s.tick === 90 ? IN.HOOK : 0)]); lastLog = b.log; return { len: 13, start: (e) => e.scene('fight'), frame: (t) => b.tick(t) }; },
  sting: () => { let i = 0; return { len: 3.5, start: () => {}, frame: (t, e) => { if (t > 0.2 && !i++) e.ui('stamp'); return null; } }; },
  punches: () => sheet(([JAB, CROSS, HOOK, UPPER, BODY] as Punch[]).flatMap((p, k) => [[0.3 + k * 2.4, [hitEv(0, p, 'clean', 6, 2, k * 4)]], [1.1 + k * 2.4, [hitEv(0, p, 'clean', 22, 3.4, k * 4 + 1)]], [1.9 + k * 2.4, [hitEv(0, p, 'block', 5, 2, k * 4 + 2)]]] as [number, SimEvent[]][]), 12.8),
  big: () => sheet([[0.5, [hitEv(0, HOOK, 'clean', 38, 5.2, 1)]], [4, [hitEv(1, HOOK, 'clean', 38, 5.2, 2)]], [9, [hitEv(0, CROSS, 'crush', 20, 3, 3)]], [10.5, [hitEv(0, HOOK, 'guardbreak', 5, 2, 4)]], [12, [hitEv(1, BODY, 'clean', 18, 4, 5)]]], 14),
  /** Every cut between scenes, to look for clicks. */
  tour: () => { const b = bout(11, [{}, {}]); lastLog = []; const plan = ['menu', 'fight', 'corner', 'fight', 'replay', 'paper', 'menu', 'silence'] as Scene[]; let i = 0; return { len: 25, start: () => {}, frame: (t, e) => { if (i < plan.length && t >= i * 3) e.scene(plan[i++]); return t > 3 && t < 15 ? b.tick(t) : null; } }; },
  ui: () => { const list = ['tick', 'select', 'back', 'type', 'type', 'type', 'press', 'stamp'] as const; let i = 0; return { len: 5, start: () => {}, frame: (t, e) => { if (i < list.length && t > 0.2 + i * 0.55) e.ui(list[i++]); return null; } }; },
};

async function render(name: string, sr = 48000, solo?: Bus) {
  const sc = SCENARIOS[name]();
  const ctx = new OfflineAudioContext(2, Math.ceil(sc.len * sr), sr);
  const bank = new Bank(ctx, false); bank.now();
  const e = new Engine(ctx, bank, 7);
  if (sc.music !== undefined) e.setVolume(1, sc.music); else e.setVolume(1, 1);
  if (solo) for (const b of Object.keys(e.mx.bus) as Bus[]) if (b !== solo) e.mx.bus[b].gain.value = 0;
  sc.start(e);
  const locks: number[] = [];
  let n = 0, js = 0;
  const visit = async (): Promise<void> => {
    const t0 = performance.now();
    const f = sc.frame?.(ctx.currentTime, e); if (f) e.frame(f); else e.pump();
    if (n % 6 === 0) locks.push(e.belief.lock);
    js += performance.now() - t0; n++;
    const t = n / 60; if (t < sc.len - 0.01) void ctx.suspend(t).then(visit);
    await ctx.resume();
  };
  void ctx.suspend(0).then(visit);
  const w = performance.now();
  const buf = await ctx.startRendering();
  const wall = performance.now() - w;
  return { buf, load: (wall - js) / 1000 / sc.len, js: js / n, locks, log: lastLog };
}
function wav(b: AudioBuffer): Uint8Array {
  const n = b.length, c = b.numberOfChannels, d = new DataView(new ArrayBuffer(44 + n * c * 4)), s = (o: number, t: string) => { for (let i = 0; i < t.length; i++) d.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); d.setUint32(4, 36 + n * c * 4, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 3, true); d.setUint16(22, c, true);
  d.setUint32(24, b.sampleRate, true); d.setUint32(28, b.sampleRate * c * 4, true); d.setUint16(32, c * 4, true); d.setUint16(34, 32, true); s(36, 'data'); d.setUint32(40, n * c * 4, true);
  const chs = Array.from({ length: c }, (_, k) => b.getChannelData(k)); let o = 44;
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) { d.setFloat32(o, chs[k][i], true); o += 4; }
  return new Uint8Array(d.buffer);
}
/** Static gain of the master chain, for COMP_TRIM; and the pitch of every tuned buffer. */
async function calibrate() {
  const out: Record<string, number> = {};
  for (const db of [-50, -30, -20, -12, -6, 0]) {
    const ctx = new OfflineAudioContext(2, 96000, 48000), bank = new Bank(ctx, false), e = new Engine(ctx, bank, 1), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 500; g.gain.value = 10 ** (db / 20); o.connect(g).connect(e.mx.bus.ui); o.start();
    const d = (await ctx.startRendering()).getChannelData(0); let m = 0; for (let i = 72000; i < 96000; i++) m = Math.max(m, Math.abs(d[i]));
    out[db] = +(20 * Math.log10(m)).toFixed(2);
  }
  return out;
}
/** What does the desk cost before anybody plays it? */
async function cost() {
  const run = async (strip: (e: Engine) => void, scene: Scene = 'fight') => {
    let best = 1e9;
    for (let k = 0; k < 3; k++) {
      const ctx = new OfflineAudioContext(2, 48000 * 20, 48000), bank = new Bank(ctx, false); bank.now(['ir', 'murmur', 'excited']);
      const e = new Engine(ctx, bank, 1); e.scene(scene); strip(e); if (scene === 'fight') e.crowd.update(0, false);
      const t = performance.now(); await ctx.startRendering(); best = Math.min(best, performance.now() - t);
    }
    return +(best / 200).toFixed(2);
  };
  return { fight: await run(() => {}), noVerb: await run((e) => { e.mx.verb.disconnect(); e.mx.verb.buffer = null; }), silence: await run(() => {}, 'silence') };
}
const lab = {
  createAudio, bout: () => bout(11, [{}, {}], { intro: true }),
  cost,
  calibrate,
  names: Object.keys(SCENARIOS), replay: REPLAY,
  async render(name: string, solo?: Bus) {
    const r = await render(name, 48000, solo); const u = wav(r.buf); let s = '';
    for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
    return { wav: btoa(s), load: r.load, js: r.js, locks: r.locks, log: r.log.map(({ t, e }) => ({ t, ...e })) };
  },
};
(window as unknown as { lab: typeof lab }).lab = lab;

/* ---------- listening ---------- */

let live: { ctx: AudioContext; e: Engine; an: AnalyserNode } | null = null, raf = 0;
const $ = (id: string) => document.getElementById(id)!;
async function open() {
  if (live) return live;
  const ctx = new AudioContext(), bank = new Bank(ctx), e = new Engine(ctx, bank), an = ctx.createAnalyser(); an.fftSize = 2048;
  bank.want('ui', 'gloves', 'hall', 'band', 'replay', 'press'); e.mx.out.connect(an); await ctx.resume();
  setInterval(() => { e.pump(); $('log').textContent = bank.pending ? `building, ${bank.pending} to go` : `lock ${e.belief.lock.toFixed(2)}  heat ${e.crowd.heat.toFixed(2)}`; }, 90);
  const cv = $('scope') as HTMLCanvasElement, g = cv.getContext('2d')!, d = new Float32Array(an.fftSize);
  const draw = () => { an.getFloatTimeDomainData(d); g.clearRect(0, 0, 1200, 140); g.beginPath(); for (let i = 0; i < d.length; i++) g.lineTo((i / d.length) * 1200, 70 - d[i] * 68); g.stroke(); requestAnimationFrame(draw); }; draw();
  return (live = { ctx, e, an });
}
const button = (to: string, name: string, fn: () => void) => { const b = document.createElement('button'); b.textContent = name; b.onclick = fn; $(to).append(b); };
for (const s of ['menu', 'fight', 'corner', 'replay', 'paper', 'silence'] as Scene[]) button('scenes', s, async () => { cancelAnimationFrame(raf); (await open()).e.scene(s); });
for (const n of lab.names) button('live', n, async () => {
  const { e } = await open(); cancelAnimationFrame(raf); e.scene('silence'); const sc = SCENARIOS[n](); sc.start(e);
  const t0 = performance.now(); let k = 0;
  const go = () => { const t = (performance.now() - t0) / 1000; while (k / 60 < t) { const f = sc.frame?.(k / 60, e); if (f) e.frame(f); k++; } if (t < sc.len) raf = requestAnimationFrame(go); }; go();
});
for (const id of ALL) button('sounds', id, async () => (await open()).e.mx.play(id as SoundId, 'ui', 0.7));
