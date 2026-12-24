import { describe, expect, it } from 'vitest';
import { createGym } from '../src/gym/script';
import { Act, IN, Phase, beliefAbout, type SimEvent } from '../src/sim';

/** A stranger: reads the demo, does it after `react` seconds, sometimes does something else entirely. */
function student(lesson: 1 | 2, react = 0.55, silly = 0, seed = 5) {
  let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const g = createGym(false, lesson), all: SimEvent[] = [], titles: string[] = [];
  let wait = react, seen = -1, clock = 0, hold = 0;
  while (clock < 150 && g.match.cur.phase !== Phase.OVER) {
    const dt = 1 / 60; clock += dt;
    let press = 0;
    const s = g.match.cur, step = g.current();
    if (g.version !== seen) { seen = g.version; wait = react; titles.push(step.title); }
    if ((wait -= dt) <= 0 && s.phase === Phase.FIGHT && step.demo) {
      if (step.title === 'Now touch guard.') { hold = 6; wait = 9; }
      else { press = rnd() < silly ? [IN.JAB, IN.CROSS, IN.HOOK, IN.UPPER, IN.BODY, IN.DUCK][(rnd() * 6) | 0] : step.demo.bit; wait = react + rnd() * 0.5; }
    }
    if (s.phase === Phase.COUNT && s.count?.side === 0 && s.count.t > 110 && (wait -= dt) <= 0) { press = 1 << s.count.seq[s.count.pos]; wait = 0.5; }
    if (hold > 0) { hold--; press |= IN.GUARD; }
    let first = true;
    const a = g.match.advance(dt, () => { const m = first ? press : press & IN.GUARD; first = false; return m; });
    all.push(...a.events);
    g.onFrame({ prev: g.match.prev, cur: g.match.cur, alpha: a.alpha, events: a.events, dt, mySide: 0 });
  }
  return { g, clock, all, titles };
}

describe('the gym', () => {
  it('a stranger knocks him out inside 40 seconds, and it says never saw it', () => {
    const { g, clock, all, titles } = student(1);
    expect(g.match.cur.phase).toBe(Phase.OVER);
    expect(g.match.cur.method).toBe('KO');
    expect(g.match.cur.winner).toBe(0);
    expect(clock).toBeLessThan(20);
    expect(titles).toEqual(['Throw the jab.', 'Again.', 'Again.', 'He is sure now.', 'Now lie to him.', '']);
    const kd = all.find((e) => e.k === 'down')!;
    expect(kd.k === 'down' && kd.kd.bits).toBeGreaterThanOrEqual(4.3);
    expect(kd.k === 'down' && kd.kd.top).toBe(0);
    expect(kd.k === 'down' && Math.round(kd.kd.topP * 100)).toBe(81);
    expect(all.filter((e) => e.k === 'miss' && e.how === 'read').length).toBe(1);
  });
  it('mashing every which way still gets there', () => {
    for (let i = 1; i <= 40; i++) {
      const { g, clock } = student(1, 0.12 + (i % 5) * 0.2, 0.5, i * 77);
      expect(g.match.cur.method).toBe('KO');
      expect(g.match.cur.winner).toBe(0);
      expect(clock).toBeLessThan(45);
    }
  });
  it('mashing only the jab does not win', () => {
    const g = createGym(false, 1);
    for (let i = 0; i < 1800; i++) { const a = g.match.advance(1 / 60, () => IN.JAB); g.onFrame({ prev: g.match.prev, cur: g.match.cur, alpha: 0, events: a.events, dt: 1 / 60, mySide: 0 }); }
    expect(g.match.cur.phase).toBe(Phase.FIGHT);
    expect(g.current().line).toBe('Anything but the jab.');
    expect(beliefAbout(g.match.cur.f[1], g.match.cur.f[0])[0]).toBeGreaterThan(0.8);
  });
  it('lesson two teaches the feint, the read, the duck, the count, and ends in a knockout', () => {
    const { g, clock, all, titles } = student(2);
    expect(titles).toEqual(expect.arrayContaining(['He expects the cross.', 'He bit.', 'Now he lies to you.', 'Your head moved by itself.', 'Here comes the hook.', 'Now hit him.', 'One day you go down.', 'He expects the jab.']));
    expect(all.some((e) => e.k === 'feint' && e.bit)).toBe(true);
    expect(all.some((e) => e.k === 'up' && e.side === 0)).toBe(true);
    expect(g.match.cur.winner).toBe(0);
    expect(g.match.cur.method).toBe('KO');
    expect(clock).toBeLessThan(110);
  });
  it('nobody is counted out in lesson two, and every part can be skipped', () => {
    const g = createGym(false, 2);
    const run = (sec: number) => { for (let i = 0; i < sec * 60; i++) { const a = g.match.advance(1 / 60, () => 0); g.onFrame({ prev: g.match.prev, cur: g.match.cur, alpha: 0, events: a.events, dt: 1 / 60, mySide: 0 }); } };
    run(1); g.skip(); run(1); expect(g.current().id).toBe('watch');
    g.skip(); expect(g.current().id).toBe('fall');
    run(40); expect(g.match.cur.phase).toBe(Phase.COUNT);
    expect(g.match.cur.f[0].act).toBe(Act.DOWN);
  });
});
