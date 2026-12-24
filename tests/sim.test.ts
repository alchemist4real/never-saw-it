import { describe, expect, it } from 'vitest';
import {
  Act, BODY, CROSS, HOOK, IN, JAB, PLAYER_BODY, PLAYER_MIND, Phase, UPPER, beliefAbout, cloneState, createFight, log2, punchBit, step,
  type Punch, type SimEvent, type SimState,
} from '../src/sim';

const spec = { id: 'x', body: PLAYER_BODY, mind: PLAYER_MIND };
const mk = () => createFight({ specs: [spec, spec], noIntro: true });
const run = (s: SimState, n: number, a = 0, b = 0) => {
  const ev: SimEvent[] = [];
  for (let i = 0; i < n; i++) step(s, i === 0 ? a : a & IN.GUARD, i === 0 ? b : b & IN.GUARD, ev);
  return ev;
};
const hit = (ev: SimEvent[]) => ev.find((e) => e.k === 'hit') as Extract<SimEvent, { k: 'hit' }> | undefined;

describe('sim', () => {
  it('log2 matches Math.log2', () => {
    for (let x = 0.001; x <= 1; x += 0.0137) expect(log2(x)).toBeCloseTo(Math.log2(x), 6);
  });

  it('selling the jab makes the hook hurt', () => {
    const cold = mk();
    const coldHook = hit(run(cold, 60, punchBit(HOOK)))!;
    const s = mk();
    let reads = 0;
    for (let i = 0; i < 5; i++) reads += run(s, 70, IN.JAB).filter((e) => e.k === 'miss' && e.how === 'read').length;
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(beliefAbout(s.f[1], s.f[0])[JAB]).toBeGreaterThan(0.6);
    const h = hit(run(s, 60, punchBit(HOOK)))!;
    expect(h.result).toBe('clean');
    expect(h.top).toBe(JAB);
    expect(h.dmg).toBeGreaterThan(coldHook.dmg * 1.8);
  });

  it('a feint only bites if he believes it, and then the other punch lands harder', () => {
    const feint = (s: SimState, p: Punch) => {
      const ev: SimEvent[] = [];
      step(s, punchBit(p), 0, ev);
      for (let i = 0; i < 3; i++) step(s, 0, 0, ev);
      step(s, IN.GUARD, 0, ev);
      return ev.find((e) => e.k === 'feint') as Extract<SimEvent, { k: 'feint' }>;
    };
    expect(feint(mk(), UPPER).bit).toBe(false);
    const s = mk();
    for (let i = 0; i < 4; i++) run(s, 70, IN.JAB);
    expect(feint(s, JAB).bit).toBe(true);
    const ev = run(s, 8);
    ev.push(...run(s, 50, punchBit(CROSS)));
    expect(hit(ev)!.wrongWay).toBe(true);
  });

  it('defence table: pull eats the cross, slip eats the hook, pull beats body', () => {
    const t = (p: Punch, ev: number, lead: number) => {
      const s = mk(); const out: SimEvent[] = [];
      for (let i = 0; i < 60; i++) step(s, i === 0 ? punchBit(p) : 0, i === lead ? ev : 0, out);
      return hit(out)?.result ?? 'miss';
    };
    expect(t(CROSS, IN.PULL, 8)).toBe('crush');
    expect(t(HOOK, IN.SLIP_L, 8)).toBe('crush');
    expect(t(BODY, IN.PULL, 8)).toBe('miss');
    expect(t(CROSS, IN.SLIP_R, 8)).toBe('miss');
  });

  it('the count: remember what hit you and you rise', () => {
    const s = mk(); s.f[1].chin = 3;
    run(s, 40, IN.JAB); run(s, 80, punchBit(CROSS));
    expect(s.phase).toBe(Phase.COUNT);
    const c = s.count!;
    while (c.t < 110) step(s, 0, 0);
    for (const p of c.seq) step(s, 0, punchBit(p));
    expect(s.phase).toBe(Phase.FIGHT);
    expect(s.f[1].chin).toBeGreaterThan(40);
    const s2 = mk(); s2.f[1].chin = 1; run(s2, 700, punchBit(HOOK));
    expect(s2.phase).toBe(Phase.OVER); expect(s2.method).toBe('KO');
  });

  it('is deterministic and snapshot-safe', () => {
    let r = 12345; const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const bits = [0, 1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 512, 1 << 10, 1 << 12];
    const inputs = Array.from({ length: 20000 }, () => [0, 1].map(() => (rnd() < 0.12 ? bits[(rnd() * bits.length) | 0] : 0)));
    const a = mk(); let snap: SimState | null = null;
    inputs.forEach(([x, y], i) => { if (i === 700) snap = cloneState(a); step(a, x, y); });
    const b = snap!; inputs.slice(700).forEach(([x, y]) => step(b, x, y));
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(a.f[0].act).not.toBe(Act.WINDUP);
  });
});
