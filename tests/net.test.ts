import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NetProfile, OnlineMatch } from '../src/contracts';
import { IN, Phase, cloneState, createFight, step, type InputMask, type SimEvent, type SimState } from '../src/sim';
import { decodeControl, decodePacket, encodeControl, encodePacket, fightConfig, hashOf, packState, simHash, unpackState } from '../src/net/codec';
import { ALPHABET, cleanCode, makeCode, makeLobby } from '../src/net/lobby';
import { LoopNet, type LoopOptions } from '../src/net/loopback';
import { Deframer, frame } from '../src/net/mqtt';
import { NetMatch } from '../src/net/online';
import { cleanLook, cleanName, cleanProfile } from '../src/net/profile';
import { MAX_PREDICT, Rollback } from '../src/net/rollback';

const look = cleanLook({});
const who = (name: string, southpaw = false): NetProfile => ({ name, look, southpaw });
const rng = (seed: number) => { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };
const entry = (net: LoopNet, exclusive = true) => { const t = net.transport(exclusive); return [{ kind: 'loop' as const, load: async () => t, headStart: 0, commitAfter: 0 }]; };
const FRAME = 1000 / 60;
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Presses anything, any time. */
const chaos = (seed: number) => { const r = rng(seed); let g = 0; return (): InputMask => { if (r() < 0.03) g ^= IN.GUARD; return g | (r() < 0.15 ? 1 << Math.floor(r() * 15) : 0); }; };
/** Combinations, feints, slips, a corner pick, and an honest try at the count. */
const boxer = (seed: number, m: () => OnlineMatch) => {
  const r = rng(seed); let wait = 30, g = 0;
  return (): InputMask => {
    const s = m().cur, me = m().mySide!;
    if (s.phase === Phase.CORNER) return s.pt > 60 ? IN.WATER << Math.floor(r() * 4) : 0;
    if (s.phase === Phase.COUNT) return s.count!.side === me && s.count!.t % 12 === 0 && s.count!.t > 110 ? (r() < 0.85 ? 1 << s.count!.seq[s.count!.pos] : 1) : 0;
    if (g > 0) { g--; return IN.GUARD; }
    if (--wait > 0) return 0;
    wait = 6 + Math.floor(r() * 26);
    const x = r();
    if (x < 0.62) { if (r() < 0.12) g = 3; return 1 << (r() < 0.45 ? 0 : 1 + Math.floor(r() * 4)); }
    if (x < 0.85) return IN.SLIP_L << Math.floor(r() * 4);
    g = 10 + Math.floor(r() * 25); return IN.GUARD;
  };
};

/** Edit the fight behind the net code's back: the present and every snapshot, or the next rollback would heal it. */
const doctor = (m: NetMatch, f: (s: SimState) => void) => {
  const rb = (m as unknown as { rb: { cur: SimState; ring: SimState[] } }).rb;
  for (const s of new Set([rb.cur, ...rb.ring])) if (s) f(s);
};

/** One clean punch from the end, and he has forgotten everything he learned about it. */
const nearlyOut = (s: SimState) => { const f = s.f[1]; f.chin = 0.5; f.mind.c0.fill(0); f.mind.c1.fill(0); f.mind.c2.fill(0); s.f[0].gas = 100; };

async function pair(opt: Partial<LoopOptions>) {
  const net = new LoopNet(opt);
  const A = makeLobby({ transports: entry(net) }), B = makeLobby({ transports: entry(net) });
  const hosting = A.host(who('Ann', true)); await run(3000);
  const h = await hosting;
  const joining = B.join(h.code.toLowerCase(), who('Bo')); await run(6000);
  return { net, a: (await h.match) as NetMatch, b: (await joining) as NetMatch };
}

/** Drives both sides like two rAF loops that are not in step, and records every checkpoint and event. */
class Ring {
  hashes = [new Map<number, number>(), new Map<number, number>()];
  events: SimEvent[][] = [[], []];
  worstMs = 0;
  /** Every final input, by side of the ring, for the oracle. */
  inputs: [number[], number[]] = [[], []];
  constructor(public m: [NetMatch, NetMatch], public inp: [() => InputMask, () => InputMask]) {}
  async play(frames: number, each?: (i: number) => void) {
    for (let i = 0; i < frames; i++) {
      each?.(i);
      for (const k of [0, 1] as const) {
        const real = process.hrtime.bigint();
        const r = this.m[k].advance(FRAME / 1000, this.inp[k]);
        this.worstMs = Math.max(this.worstMs, Number(process.hrtime.bigint() - real) / 1e6);
        expect(r.alpha).toBeGreaterThanOrEqual(0); expect(r.alpha).toBeLessThanOrEqual(1);
        this.events[k].push(...r.events);
        const s = this.m[k].stats;
        if (s.checkFrame) this.hashes[k].set(s.checkFrame, s.checkHash);
        const rb = (this.m[k] as unknown as { rb: { mine: Uint16Array; mineHead: number } }).rb, list = this.inputs[this.m[k].mySide];
        while (list.length < rb.mineHead) list.push(rb.mine[list.length % 512]);
        await run(k === 0 ? 5 : FRAME - 5);
      }
    }
  }
  common() { return [...this.hashes[0].keys()].filter((f) => this.hashes[1].has(f)); }
  agree() { const c = this.common(); expect(c.length).toBeGreaterThan(0); for (const f of c) expect(`${f}:${this.hashes[1].get(f)}`).toBe(`${f}:${this.hashes[0].get(f)}`); return c; }
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); });

describe('rollback over a bad line', () => {
  const lines: [string, Partial<LoopOptions>][] = [
    ['40 ms', { latency: 40 }],
    ['90 ms, jitter, 10% loss, reorder, duplicates', { latency: 90, jitter: 40, loss: 0.1, reorder: 0.1, duplicate: 0.05 }],
    ['250 ms, jitter, 10% loss, reorder', { latency: 250, jitter: 50, loss: 0.1, reorder: 0.1 }],
  ];
  for (const [name, opt] of lines) for (const style of ['chaos', 'boxer'] as const) {
    it(`${name}: ${style} ends in the same state on both sides, and in the state a single machine reaches`, async () => {
      const { a, b } = await pair({ ...opt, seed: 7 });
      expect(a.mySide).not.toBe(b.mySide);
      expect(a.remote.name).toBe('Bo'); expect(b.remote.southpaw).toBe(true);
      const ring = new Ring([a, b], style === 'chaos' ? [chaos(3), chaos(4)] : [boxer(5, () => a), boxer(6, () => b)]);
      await ring.play(6000);
      const checks = ring.agree();
      expect(checks.length).toBeGreaterThan(100);
      // The oracle: no network, just the inputs.
      const red = a.mySide === 0 ? who('Ann', true) : who('Bo'), blue = a.mySide === 0 ? who('Bo') : who('Ann', true);
      const s = createFight(fightConfig(red, blue)), truth: SimEvent[] = [];
      const last = Math.max(...checks);
      while (s.tick < last) { step(s, ring.inputs[0][s.tick], ring.inputs[1][s.tick], truth); if (ring.hashes[0].has(s.tick)) expect(hashOf(s)).toBe(ring.hashes[0].get(s.tick)); }
      // Every event at most once; the ones that change a career are exactly the true ones, in order.
      for (const k of [0, 1] as const) {
        const ids = ring.events[k].map((e) => e.id);
        expect(new Set(ids).size).toBe(ids.length);
        const heavy = (l: SimEvent[]) => l.filter((e) => e.tick <= last - 60 && ['down', 'count', 'up', 'bell', 'corner', 'over'].includes(e.k)).map((e) => JSON.stringify(e));
        expect(heavy(ring.events[k])).toEqual(heavy(truth));
        const hits = truth.filter((e) => e.k === 'hit' && e.tick <= last - 60), got = new Set(ids);
        expect(hits.filter((e) => !got.has(e.id)).length).toBe(0);
      }
      const st = a.stats;
      console.log(`${name} ${style}: frame ${st.frame}, rtt ${st.rtt}, delay ${st.delay}, rollbacks ${st.rollbacks}, deepest ${st.deepest}, stalled ${st.stalledMs} ms, worst advance ${ring.worstMs.toFixed(2)} ms, phase ${a.cur.phase}`);
      expect(st.resyncs).toBe(0);
      a.dispose(); b.dispose();
    }, 60_000);
  }

  it('the two clocks converge and the pace stays close to real time', async () => {
    const { a, b } = await pair({ latency: 60, jitter: 10 });
    const ring = new Ring([a, b], [chaos(1), chaos(2)]);
    await ring.play(60);
    await ring.play(600, (i) => { if (i < 40) a.advance(0.02, () => 0); }); // Ann's clock runs hot for a moment
    const f0 = a.cur.tick; await ring.play(1200);
    expect(Math.abs(a.cur.tick - b.cur.tick)).toBeLessThanOrEqual(3);
    expect(a.cur.tick - f0).toBeGreaterThan(1150);
  });

  it('a corrupted state is noticed and red puts it right', async () => {
    for (const victim of [0, 1]) {
      const { a, b } = await pair({ latency: 60, jitter: 20, loss: 0.1, seed: 11 + victim });
      const ring = new Ring([a, b], [boxer(8, () => a), boxer(9, () => b)]);
      await ring.play(400);
      doctor(ring.m[victim], (s) => { s.f[1].chinCap -= 7; s.f[0].mind.c0[2] += 1; });
      await ring.play(200);
      ring.hashes.forEach((h) => h.clear());
      await ring.play(1500);
      ring.agree();
      expect(a.stats.resyncs).toBe(1); expect(b.stats.resyncs).toBe(1);
      a.dispose(); b.dispose();
    }
  }, 30_000);

  it('a resync that lands after the final bell still rings it, once', () => {
    const cfg = { ...fightConfig(who('a'), who('b')), noIntro: true, rounds: 1, roundTicks: 100 };
    const blue = new Rollback(createFight(cfg), 1), red = createFight(cfg);
    for (let i = 0; i < 95; i++) { blue.receive(i, [0]); blue.tick(() => 0); blue.settle(); }
    for (let i = 0; i < 105; i++) step(red, 0, 0);
    expect(red.phase).toBe(Phase.OVER);
    blue.collect(); blue.adopt(cloneState(red));
    for (let i = 105; i < 130; i++) { blue.receive(i, [0]); blue.tick(() => 0); blue.settle(); }
    expect(blue.collect().filter((e) => e.k === 'over').length).toBe(1);
    expect(hashOf(blue.cur)).not.toBe(0);
  });

  it('costs little', () => {
    vi.useRealTimers();
    const mk = () => createFight(fightConfig(who('a'), who('b')));
    const s = mk(), i0 = chaos(1), i1 = chaos(2), N = 20000;
    let t = performance.now(); for (let i = 0; i < N; i++) step(s, i0(), i1(), []); const stepUs = ((performance.now() - t) / N) * 1000;
    t = performance.now(); for (let i = 0; i < N; i++) cloneState(s); const cloneUs = ((performance.now() - t) / N) * 1000;
    t = performance.now(); for (let i = 0; i < 500; i++) hashOf(s); const hashUs = ((performance.now() - t) / 500) * 1000;
    // Worst case: every frame rewrites the ten before it.
    const rb = new Rollback(mk(), 0); let worst = 0, sum = 0; const M = 3000;
    for (let f = 0; f < MAX_PREDICT; f++) rb.tick(i0);
    for (let f = 0; f < M; f++) {
      rb.receive(f, [i1() | 1 << (f % 5)]);
      const q = performance.now(); rb.settle(); rb.tick(i0); rb.collect(); const d = performance.now() - q;
      sum += d; if (f > 200) worst = Math.max(worst, d);
    }
    console.log(`step ${stepUs.toFixed(1)} us, clone ${cloneUs.toFixed(1)} us, hash ${hashUs.toFixed(0)} us, full ${MAX_PREDICT}-frame rollback + tick mean ${(sum / M * 1000).toFixed(0)} us, worst ${worst.toFixed(2)} ms (${rb.stats.rollbacks} rollbacks)`);
    expect(sum / M).toBeLessThan(4);
  });
});

describe('hostile input', () => {
  it('profiles are rebuilt, clamped and trimmed', () => {
    expect(cleanName('  \u202eevil\u0000\n name that goes on forever ')).toBe('evil name that g');
    expect(cleanName({})).toBe('Nobody'); expect(cleanName('   ')).toBe('Nobody'); expect(cleanName('👊'.repeat(20)).length).toBe(16);
    const l = cleanLook({ skin: 1e9, mass: NaN, hair: '__proto__', beard: '2', trunks: { tone: -4, pattern: 'x' }, extra: 1 });
    expect(l).toMatchObject({ skin: 0.85, mass: 0, hair: 'crop', beard: 0, trunks: { tone: 0, pattern: 'plain' } });
    expect('extra' in l).toBe(false);
    expect(cleanProfile({ southpaw: 'yes' }).southpaw).toBe(false); expect(cleanProfile(null).name).toBe('Nobody'); expect(cleanProfile({ southpaw: true }).southpaw).toBe(true);
  });

  it('snapshots only pass if this fight could be in them', () => {
    const mk = () => { const s = createFight(fightConfig(who('a'), who('b'))), x = chaos(5), y = chaos(6); for (let i = 0; i < 3000; i++) step(s, x(), y()); return s; };
    const s = mk(), wire = () => JSON.parse(JSON.stringify(packState(s)));
    expect(hashOf(unpackState(wire(), s, s.tick))).toBe(hashOf(s));
    const bad: ((w: ReturnType<typeof wire>) => void)[] = [
      (w) => { w.f[0].act = 77; }, (w) => { w.f[0].punch = 1.5; }, (w) => { w.f[1].mind.c2.length = 3; }, (w) => { w.f[1].chin = 1e6; }, (w) => { w.tick++; },
      (w) => { w.f[0].body.power = 50; }, (w) => { w.f = 3; }, (w) => { delete w.f[0].gas; }, (w) => { w.count = { side: 0 }; }, (w) => { w.f[0].mind.c0[0] = null; },
      (w) => { w.f[0].thrown = Array(5000).fill(0); }, (w) => { w.rounds = 99; }, (w) => { w.winner = 'me'; }, (w) => { w.f[0].last = 40; },
    ];
    bad.forEach((f, i) => { const w = wire(); f(w); expect(unpackState(w, s, s.tick), `case ${i}`).toBeNull(); });
  });

  it('garbage, replays and lies on the wire change nothing', async () => {
    const { net, a, b } = await pair({ latency: 40, seed: 3 });
    const ring = new Ring([a, b], [boxer(1, () => a), boxer(2, () => b)]);
    await ring.play(100);
    const r = rng(99), link = net.links[0], good = encodePacket({ game: 0, epoch: 0, ready: true, frame: 4e9, ack: 4e9, start: 0, inputs: Array(64).fill(1), stamp: 4e9, echo: 4e9, hold: 0, lead: -1e9, checkFrame: 0, checkHash: 0 });
    const state = JSON.parse(JSON.stringify(b.cur)); state.f[0].chin = 1;
    const lies = [
      good, new Uint8Array(0), new Uint8Array(40000), good.slice(0, 20), new Uint8Array([1]),
      new TextEncoder().encode('{"t":"sync"}'), new TextEncoder().encode('{'), new TextEncoder().encode('{"t":"bye"}'), new TextEncoder().encode('[]'),
      encodeControl({ t: 'sync', game: 0, epoch: 1, frame: b.cur.tick, check: 30, hash: 5, state: null }),
      encodeControl({ t: 'sync', game: 0, epoch: 9, frame: b.cur.tick, check: 60, hash: 5, state }),
      encodeControl({ t: 'again', game: 1 }), encodeControl({ t: 'hello', v: 1, sim: 1, id: '0'.repeat(16), nonce: 1, me: null }),
    ];
    await ring.play(1200, () => { for (let i = 0; i < 3; i++) {
      const junk = Uint8Array.from({ length: Math.floor(r() * 80) }, () => r() * 256); if (r() < 0.5) junk[0] = 1;
      link.send(junk); link.send(lies[Math.floor(r() * lies.length)]);
    } });
    ring.agree();
    expect(a.stats.frame).toBeGreaterThan(1150); expect(b.stats.resyncs).toBe(0);
  }, 30_000);

  it('packets survive the trip and odd sizes do not', () => {
    const p = { game: 3, epoch: 2, ready: true, frame: 70000, ack: 69990, start: 69980, inputs: [0, 512, 0x7fff], stamp: 123456, echo: 654321, hold: 12, lead: -3.5, checkFrame: 60, checkHash: 0xdeadbeef };
    expect(decodePacket(encodePacket(p))).toEqual(p);
    expect(decodePacket(encodePacket(p).slice(1))).toBeNull();
    expect(decodeControl(encodeControl({ t: 'back', sid: 'zz' }))).toBeNull();
  });
});

describe('lobby', () => {
  it('codes are unambiguous and forgiving to type', () => {
    for (let i = 0; i < 200; i++) expect(cleanCode(makeCode())).not.toBeNull();
    expect(ALPHABET).not.toMatch(/[01OILSZQ258BG6]/);
    expect(cleanCode(' acd-ef ')).toBe('ACDEF'); expect(cleanCode('ACDE0')).toBeNull(); expect(cleanCode('ACDEFF')).toBeNull();
  });

  it('an empty room says so, a cancelled host leaves, a bad code is refused', async () => {
    const net = new LoopNet(), L = makeLobby({ transports: entry(net) }), M = makeLobby({ transports: entry(net) });
    const e = L.join('ACDEF', who('x')).catch((x) => x.code); await run(20_000); expect(await e).toBe('nobody');
    expect(await L.join('?', who('x')).catch((x) => x.code)).toBe('code');
    const hp = L.host(who('x')); await run(500); const h = await hp; h.cancel();
    expect(await h.match.catch((x) => x.code)).toBe('cancelled');
    const j = M.join(h.code, who('y')).catch((x) => x.code); await run(20_000); expect(await j).toBe('nobody');
  });

  it('a third person is turned away', async () => {
    const net = new LoopNet(), [A, B, C] = [0, 1, 2].map(() => makeLobby({ transports: entry(net, false) }));
    const hp = A.host(who('a')); await run(500); const h = await hp;
    const res = [B.join(h.code, who('b')), C.join(h.code, who('c'))].map((p) => p.then(() => 'in', (x) => x.code)); await run(20_000);
    const got = await Promise.all(res);
    expect(got.filter((x) => x === 'in').length).toBe(1);
  });

  for (const exclusive of [true, false]) it(`quick match pairs everyone who shows up at once (${exclusive ? 'claimed slots' : 'shared topic'})`, async () => {
    for (const n of [2, 4, 7]) {
      const net = new LoopNet({ latency: 50, jitter: 60, seed: n * 13 });
      const q = Array.from({ length: n }, (_, i) => makeLobby({ transports: entry(net, exclusive) }).quick(who(`p${i}`)));
      const got: (NetMatch | null)[] = Array(n).fill(null);
      q.forEach((x, i) => void x.match.then((m) => { got[i] = m as NetMatch; }, () => {}));
      await run(60_000);
      const names = got.flatMap((m, i) => (m ? [[`p${i}`, m.remote.name].sort().join()] : []));
      expect(names.length).toBe(n - (n % 2));
      for (const x of names) expect(names.filter((y) => y === x).length).toBe(2);
      q.forEach((x) => x.cancel()); got.forEach((m) => m?.dispose()); await run(2000);
    }
  }, 60_000);

  it('quick match steps over a ghost, finds people in other slots, and cancel frees the slot', async () => {
    const net = new LoopNet(), ghost = net.transport();
    const tag = `q1-${simHash().toString(16).padStart(8, '0')}`;
    const g = ghost.listen(`${tag}-0`, () => {}, new AbortController().signal); await run(500);
    const a = makeLobby({ transports: entry(net) }).quick(who('a')); await run(8000); // ends up in slot 1
    (await g).close();
    const gone = makeLobby({ transports: entry(net) }).quick(who('z')); await run(300); gone.cancel(); await run(300);
    expect(await gone.match.catch((x) => x.code)).toBe('cancelled');
    const b = makeLobby({ transports: entry(net) }).quick(who('b')); await run(25_000); // takes slot 0; a comes down to look
    expect((await a.match).remote.name).toBe('b'); expect((await b.match).remote.name).toBe('a');
  });
});

describe('when it goes wrong', () => {
  const track = (m: OnlineMatch) => { const l: string[] = []; m.onStatus((s) => l.push(s)); return l; };

  it('a dropped line is found again and the fight goes on', async () => {
    const { net, a, b } = await pair({ latency: 40 });
    const sa = track(a), ring = new Ring([a, b], [boxer(1, () => a), boxer(2, () => b)]);
    await ring.play(300);
    net.cut = true; net.links.forEach((l) => l.sever()); await ring.play(200); net.cut = false;
    await ring.play(900);
    ring.agree();
    expect(sa.join()).toBe('found,playing,reconnecting,playing');
    expect(a.cur.tick).toBeGreaterThan(900);
  });

  it('eight seconds of silence is a walkover, and the one with no line out knows it was him', async () => {
    const { net, a, b } = await pair({ latency: 40 });
    const ring = new Ring([a, b], [() => 0, () => 0]); await ring.play(200);
    const sa = track(a);
    b.dispose = () => {}; (b as unknown as { session: { end(): void } }).session.end(); // his phone died: no goodbye
    for (let i = 0; i < 620; i++) { ring.events[0].push(...a.advance(FRAME / 1000, () => 0).events); await run(FRAME); }
    expect(sa.at(-1)).toBe('lost');
    expect(a.cur.phase).toBe(Phase.OVER); expect(a.cur.winner).toBe(a.mySide);
    expect(ring.events[0].filter((e) => e.k === 'over').length).toBe(1);
    expect(await a.rematch()).toBeNull();
    void net;

    const p = await pair({ latency: 40, seed: 5 });
    const r2 = new Ring([p.a, p.b], [() => 0, () => 0]); await r2.play(200);
    p.net.cut = true; p.net.links.forEach((l) => l.sever()); await r2.play(700);
    expect(p.a.cur.winner).toBe(p.b.mySide); // offline as far as he can tell
  });

  it('leaving hands over the fight at once', async () => {
    const { a, b } = await pair({ latency: 40 });
    const ring = new Ring([a, b], [() => 0, () => 0]); await ring.play(200);
    const sb = track(b); a.dispose(); await run(200); b.advance(0.016, () => 0);
    expect(sb.at(-1)).toBe('lost'); expect(b.cur.winner).toBe(b.mySide);
  });

  it('a hidden tab keeps boxing, badly, and a frozen one catches up', async () => {
    const { a, b } = await pair({ latency: 40 });
    const ring = new Ring([a, b], [() => 0, boxer(2, () => b)]); await ring.play(200);
    const f = b.cur.tick;
    for (let i = 0; i < 600; i++) { b.advance(FRAME / 1000, ring.inp[1]); await run(FRAME); } // Ann never calls advance
    expect(b.cur.tick - f).toBeGreaterThan(560);
    await ring.play(300); ring.agree();
  });

  it('rematch: both say yes, corners swap; one leaves, the other gets null', async () => {
    const { a, b } = await pair({ latency: 40, loss: 0.1 });
    const ring = new Ring([a, b], [() => 0, () => 0]); await ring.play(200);
    for (const m of [a, b]) doctor(m, nearlyOut);
    for (let i = 0; i < 3000 && a.cur.phase !== Phase.OVER; i++) { ring.inp = [a, b].map((m) => () => (m.mySide === 0 && i % 60 === 0 ? 2 : 0)) as typeof ring.inp; await ring.play(1); }
    await ring.play(120);
    expect(ring.events.map((l) => l.filter((e) => e.k === 'over').length)).toEqual([1, 1]);
    const ra = a.rematch(); await run(500);
    const rb = b.rematch(); await run(1500);
    const [na, nb] = (await Promise.all([ra, rb])) as [NetMatch, NetMatch];
    expect(na.mySide).toBe(b.mySide); expect(nb.mySide).toBe(a.mySide);
    a.dispose(); b.dispose(); // the old fight is torn down; the line must survive
    const next = new Ring([na, nb], [chaos(1), chaos(2)]); await next.play(600); next.agree();
    expect(na.cur.tick).toBeGreaterThan(550);
    // Second fight ends too. This time Bo goes home while Ann is still watching the replay.
    for (const m of [na, nb]) doctor(m, nearlyOut);
    const s = track(na); next.inp = [() => 0, () => 0];
    for (let i = 0; i < 3000 && na.cur.phase !== Phase.OVER; i++) { next.inp = [na, nb].map((m) => () => (m.mySide === 0 && i % 60 === 0 ? 2 : 0)) as typeof next.inp; await next.play(1); }
    await next.play(60); expect(next.events.map((l) => l.filter((e) => e.k === 'over').length)).toEqual([1, 1]); nb.dispose(); await next.play(60);
    expect(na.cur.phase).toBe(Phase.OVER); expect(s).not.toContain('lost');
    expect(await na.rematch()).toBeNull();
  }, 30_000);

  it('an unanswered rematch offer runs out', async () => {
    const { a, b } = await pair({ latency: 40 });
    const ring = new Ring([a, b], [() => 0, () => 0]); await ring.play(200);
    for (const m of [a, b]) doctor(m, (s) => { nearlyOut(s); s.f[1].kdsRound = 2; });
    for (let i = 0; i < 600 && a.cur.phase !== Phase.OVER; i++) { ring.inp = [a, b].map((m) => () => (m.mySide === 0 && i % 60 === 0 ? 2 : 0)) as typeof ring.inp; await ring.play(1); }
    await ring.play(60); expect(a.cur.method).toBe('TKO');
    const r = a.rematch(); await run(61_000); expect(await r).toBeNull();
  });
});

describe('mqtt', () => {
  it('reassembles packets however the socket cuts them', () => {
    const got: [number, number][] = [], big = new Uint8Array(300).fill(9);
    const d = new Deframer((h, b) => got.push([h, b.length]), () => { throw new Error('bad'); });
    const all = [...frame(0x30, big), ...frame(0xd0, new Uint8Array(0)), ...frame(0x30, big.slice(0, 5))];
    for (let i = 0; i < all.length; i += 7) d.push(new Uint8Array(all.slice(i, i + 7)));
    expect(got).toEqual([[0x30, 300], [0xd0, 0], [0x30, 5]]);
  });
});
