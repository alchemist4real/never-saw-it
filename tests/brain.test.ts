import { describe, expect, it } from 'vitest';
import type { ShadowData } from '../src/contracts';
import {
  GYM_PARTNER, ROSTER, ShadowRecorder, decodeShadow, encodeShadow, insight, insightAboutHim, mergeShadow, shadowOpponent,
} from '../src/brain';
import { Fighter, type Plan } from '../src/brain/brain';
import { temper } from '../src/brain/roster';
import { HOOK, IN, PLAYER_BODY, PLAYER_MIND, Phase, UPPER, createFight, observe, punchBit, step, type Punch, type SimEvent } from '../src/sim';
import { PLAYER, bout, player } from '../tools/balance';

const spec = { id: 'x', body: PLAYER_BODY, mind: PLAYER_MIND };
const silent: Plan = { open() {} };

function record(name = 'Mallory'): ShadowData {
  const o = ROSTER[4], s = createFight({ specs: [PLAYER, o.spec] }), a = player('sharp')(5), b = o.makeBrain(6), rec = new ShadowRecorder(0);
  while (s.phase !== Phase.OVER) {
    const events: SimEvent[] = [];
    step(s, a.think(s, 0), b.think(s, 1), events);
    const f = { prev: s, cur: s, alpha: 0, events, dt: 1 / 60, mySide: 0 as const };
    rec.frame(f); rec.frame(f); // rollback may show the same events twice
  }
  const d = rec.finish(name, o.look);
  expect(d.c2.reduce((x, y) => x + y, 0)).toBe(s.f[0].nThrown);
  return d;
}

describe('roster', () => {
  it('is eight distinct people and a pad man, with complete copy in house style', () => {
    expect(ROSTER).toHaveLength(8);
    expect(new Set(ROSTER.map((o) => o.spec.id)).size).toBe(8);
    expect(ROSTER.filter((o) => o.look.frame === 'f').length).toBeGreaterThanOrEqual(2);
    for (const o of [...ROSTER, GYM_PARTNER]) {
      expect(o.headlineWin).toHaveLength(3); expect(o.headlineLose).toHaveLength(3);
      for (const t of [o.tagline, o.scouting, o.win, o.lose, ...o.headlineWin, ...o.headlineLose]) { expect(t.length).toBeGreaterThan(3); expect(t).not.toMatch(/[!\u2013\u2014]/); }
    }
  });
  it('fights identically from the same seeds', () => {
    const go = () => JSON.stringify(bout([PLAYER, ROSTER[7].spec], [player('sharp')(3), ROSTER[7].makeBrain(4)]).s);
    expect(go()).toBe(go());
  });
});

describe('fairness', () => {
  it('nobody moves before their reaction time', () => {
    for (const p of [HOOK, UPPER] as Punch[]) {
      const s = createFight({ specs: [spec, spec], noIntro: true });
      // Slow fists, so that there is time to see them at all.
      s.f[0].body.speed = 0.6;
      const b = new Fighter(1, temper({ react: 18, jitter: 0, evade: 1, err: 0, guess: 0 }), silent);
      let thrown = -1, evades = 0;
      for (let i = 0; i < 3000 && s.phase === Phase.FIGHT; i++) {
        const ev: SimEvent[] = [];
        step(s, i % 90 === 0 ? punchBit(p) : 0, b.think(s, 1), ev);
        for (const e of ev) {
          if (e.k === 'throw' && e.side === 0) thrown = e.tick;
          if (e.k === 'evade' && e.side === 1) { evades++; expect(e.tick - thrown).toBeGreaterThanOrEqual(18); }
        }
      }
      expect(evades).toBeGreaterThan(3);
    }
  });
});

describe('shadow', () => {
  it('survives the link', () => {
    const d = mergeShadow(record('Zoë'), record('Zoë')), code = encodeShadow(d), back = decodeShadow(code)!;
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/); expect(code.length).toBeLessThan(200);
    expect(back.name).toBe('Zoë'); expect(back.fights).toBe(2); expect(back.look.hair).toBe(d.look.hair);
    expect(back.gap).toBeCloseTo(d.gap, 0);
    expect(encodeShadow(back)).toBe(code);
    // The favourite stays the favourite.
    const fav = (c: number[]) => c.indexOf(Math.max(...c));
    expect(fav(back.c2)).toBe(fav(d.c2));
    const o = shadowOpponent(back);
    expect(bout([PLAYER, o.spec], [player('liar')(1), o.makeBrain(2)]).s.phase).toBe(Phase.OVER);
  });
  it('refuses anything that is not exactly a shadow', () => {
    const code = encodeShadow(record());
    expect(decodeShadow('')).toBeNull(); expect(decodeShadow('<script>')).toBeNull(); expect(decodeShadow('A'.repeat(180))).toBeNull();
    expect(decodeShadow(`${code}AAAA`)).toBeNull(); expect(decodeShadow(code.slice(0, -4))).toBeNull(); expect(decodeShadow('A'.repeat(1e6))).toBeNull();
    expect(decodeShadow(null as unknown as string)).toBeNull();
    for (let i = 0; i < code.length; i++) {
      const x = decodeShadow(code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1));
      // The last character may carry unused bits. Anything accepted must be the same shadow.
      if (x) expect(encodeShadow(x)).toBe(code);
    }
  });
  it('cleans names', () => {
    const d = { ...record(), name: ' <b>\u202eEvil\u0000\n Name that goes on and on ' }, n = decodeShadow(encodeShadow(d))!.name;
    expect(n).not.toMatch(/[<>\u202e\n\u0000]/); expect(n.length).toBeLessThanOrEqual(16);
    expect(decodeShadow(encodeShadow({ ...d, name: '字'.repeat(16) }))).not.toBeNull();
    expect(decodeShadow(encodeShadow({ ...d, name: '' }))!.name).toBe('Somebody');
  });
});

describe('insight', () => {
  it('says what the tables say', () => {
    const s = createFight({ specs: [spec, spec], noIntro: true });
    expect(insight(s, 0)[0]).toMatch(/nothing on you/);
    for (let i = 0; i < 12; i++) observe(s.f[1].mind, 0, 0, HOOK, 1);
    expect(insight(s, 0)).toContain('He is certain you hook after two jabs.');
    expect(insight(s, 0).some((l) => /no idea about your (jab|cross|uppercut|body shot)/.test(l))).toBe(true);
    for (let i = 0; i < 12; i++) observe(s.f[0].mind, 5, 5, 4, 1);
    expect(insightAboutHim(s, 0, 'f')).toContain('Your body is certain she opens with the body shot.');
    for (const l of [...insight(s, 0, 'n'), ...insightAboutHim(s, 0, 'n')]) expect(l).not.toMatch(/\b(he|she) /i);
  });
});

describe('input contract', () => {
  it('a brain only ever presses real buttons', () => {
    const all = Object.values(IN).reduce((a, b) => a | b, 0);
    for (const o of ROSTER) {
      const s = createFight({ specs: [PLAYER, o.spec] }), a = player('sharp')(8), b = o.makeBrain(9);
      for (let i = 0; i < 6000 && s.phase !== Phase.OVER; i++) {
        const x = a.think(s, 0), y = b.think(s, 1);
        expect(y & ~all).toBe(0); expect(Number.isInteger(y)).toBe(true);
        step(s, x, y);
      }
    }
  });
});
