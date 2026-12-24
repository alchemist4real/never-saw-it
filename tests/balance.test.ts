import { describe, expect, it } from 'vitest';
import { GYM_PARTNER, ROSTER } from '../src/brain';
import { Act, CROSS, Phase, UPPER, createFight, step } from '../src/sim';
import { PLAYER, bout, player, series, type PlayerName } from '../tools/balance';

// Seeded, so these are exact. The margins are for whoever tunes next.
const N = 100;
const win = (p: PlayerName, i: number, n = N) => series(p, i, n).win;
const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;

describe('balance', { timeout: 120_000 }, () => {
  it('one punch, thrown forever, beats nobody after the first fight', () => {
    for (const p of ['spamJab', 'spamCross', 'spamHook', 'spamUpper', 'spamBody'] as const) for (let i = 1; i < 8; i++) expect(win(p, i, 13), `${p} v ${i + 1}`).toBeLessThanOrEqual(0.08);
  });
  it('hiding behind the gloves loses to everyone', () => {
    for (let i = 0; i < 8; i++) expect(win('turtle', i, 13)).toBeLessThanOrEqual(0.08);
  });
  it('mashing is a coin toss with Okoro and hopeless on the main card', () => {
    const r = win('random', 0, 300);
    expect(r).toBeGreaterThan(0.42); expect(r).toBeLessThan(0.68);
    for (let i = 3; i < 8; i++) expect(win('random', i, 60), ROSTER[i].name).toBeLessThan(0.16);
  });
  it('a liar beats a masher', () => {
    let w = 0;
    for (let k = 0; k < N; k++) if (bout([PLAYER, PLAYER], [player('liar')(k * 31 + 1), player('random')(k * 17 + 2)]).winner === 0) w++;
    expect(w / N).toBeGreaterThan(0.75);
  });
  it('working a man out pays: each has a hole that the generic lie does not find', () => {
    for (let i = 1; i < 7; i++) {
      const plan = win('liar', i, 200), hole = win('exploit', i, 200);
      expect(hole - plan, `${ROSTER[i].name}: ${plan} -> ${hole}`).toBeGreaterThan(i === 1 ? 0.02 : 0.08);
    }
  });
  it('the champion can be had, by somebody who lies well and moves', () => {
    const w = win('sharp', 7, 300);
    expect(w).toBeGreaterThan(0.25); expect(w).toBeLessThan(0.5);
    expect(win('liar', 7)).toBeLessThan(0.15);
  });
  it('has the shape of a fight', () => {
    const t = [2, 3, 4, 5, 6, 7].flatMap((i) => (['liar', 'exploit'] as const).map((p) => series(p, i, 60)));
    const ko = mean(t.map((x) => x.ko)), kds = mean(t.map((x) => x.kds)), first = mean(t.map((x) => x.firstKd)), back = mean(t.map((x) => x.back));
    expect(ko).toBeGreaterThan(0.6); expect(ko).toBeLessThan(0.93);
    expect(kds).toBeGreaterThan(1.5); expect(kds).toBeLessThan(4);
    expect(first).toBeGreaterThan(25); expect(first).toBeLessThan(75);
    expect(back).toBeGreaterThan(0.15); // winners who had been on the floor themselves
  });
  it('a believed lie is a car crash, and nobody is ever locked out', () => {
    const big: number[] = [];
    let longest = 0;
    for (let k = 0; k < 80; k++) {
      const o = ROSTER[k % 8], s = createFight({ specs: [PLAYER, o.spec] }), a = player('sharp')(k), b = o.makeBrain(k), run = [0, 0];
      while (s.phase !== Phase.OVER) {
        const ev: Parameters<typeof step>[3] = [];
        step(s, a.think(s, 0), b.think(s, 1), ev);
        for (const e of ev!) if (e.k === 'hit' && e.result === 'clean' && e.bits >= 4.5 && e.punch >= CROSS && e.punch <= UPPER) big.push(e.dmg);
        for (const j of [0, 1]) { run[j] = s.phase === Phase.FIGHT && s.f[j].act === Act.STUN ? run[j] + 1 : 0; longest = Math.max(longest, run[j]); }
      }
    }
    big.sort((x, y) => x - y);
    const mid = big[big.length >> 1];
    expect(mid).toBeGreaterThan(30); expect(mid).toBeLessThan(60);
    expect(longest).toBeLessThan(120);
  });
  it('the pad man goes over inside forty seconds', () => {
    const t = series('liar', 0, 40, 1, GYM_PARTNER);
    expect(t.win).toBe(1); expect(t.firstKd).toBeLessThan(25);
  });
});
