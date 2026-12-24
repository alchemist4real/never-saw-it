/**
 * Headless ring. Synthetic players against the roster, and a play-by-play printer to read fights by eye.
 *   node tools/run.mjs balance            the table
 *   node tools/run.mjs balance watch <player> <opponent#> [seed]
 */
import type { Brain, Opponent } from '../src/contracts';
import { ANSWER, Fighter, Got, Rng, type Plan, type Temper } from '../src/brain/brain';
import { ROSTER } from '../src/brain/roster';
import {
  Act, BODY, CROSS, HOOK, IN, JAB, PLAYER_BODY, PLAYER_MIND, PUNCH_NAMES, Phase, TPS, UPPER, createFight, punchBit, step,
  type FighterSpec, type InputMask, type Punch, type Side, type SimEvent, type SimState,
} from '../src/sim';

/* ---------- synthetic players ---------- */

/** A person with ordinary hands: 250 ms, some wrong answers, fair memory. */
export const HUMAN: Temper = {
  react: 15, jitter: 4, tempo: [30, 58], evade: 0.3, err: 0.2, guard: 0.15, guess: 0, counter: 0.6, counterLag: 10,
  discipline: 0, stubborn: 0.6, reserve: 25, memory: 0.8, recall: 36,
};
/** The same person after a few evenings. */
export const SHARP: Temper = { ...HUMAN, react: 14, jitter: 3, evade: 0.62, err: 0.1, counter: 0.85, counterLag: 8, memory: 0.85, recall: 32 };

/** Mashes. Never thinks. Remembers the count about as well as anyone. */
class Raw implements Brain {
  private rng: Rng;
  private count: Fighter;
  constructor(seed: number, private press: (r: Rng, s: SimState, me: Side) => InputMask) {
    this.rng = new Rng(seed); this.count = new Fighter(seed + 1, HUMAN, new Generic());
  }
  think(s: SimState, me: Side): InputMask {
    return s.phase === Phase.FIGHT ? this.press(this.rng, s, me) : this.count.think(s, me);
  }
}

/** Sell the jab until the phantom is solid. Break it with something else. Sell it again. */
export class Generic implements Plan {
  protected sold = 0;
  constructor(private feint = 0) {}
  open(me: Fighter) {
    if (this.sold >= 2 && (me.bel[JAB] >= 0.6 || this.sold >= 5)) {
      this.sold = 0;
      if (me.rng.chance(this.feint)) me.say(JAB, true);
      me.improvise();
    } else { this.sold++; me.say(JAB); }
  }
  follow(me: Fighter) { if (me.got === Got.LANDED && me.threw !== JAB && me.streak < 3 && me.rng.chance(0.5)) me.improvise(); }
}

class PatternPlan implements Plan {
  private i = 0;
  constructor(private seq: Punch[]) {}
  open(me: Fighter) { me.say(this.seq[this.i++ % this.seq.length]); }
}

/* One per opponent: what a player does once he has worked the opponent out. */

/** Okoro: he always goes jab, jab, cross, hook. One duck beats the end of it. */
class VsHonest extends Generic {
  constructor() { super(0.4); }
  answer(_: Fighter, p: Punch) { return p === CROSS ? IN.SLIP_R : p === HOOK ? IN.DUCK : 0; }
}
/** Varas: teach her only punches you can pull away from. */
class VsEcho implements Plan {
  open(me: Fighter) { me.say(me.bel[BODY] < me.bel[UPPER] ? BODY : UPPER); }
  counter(me: Fighter): Punch { return me.bel[BODY] < me.bel[UPPER] ? BODY : UPPER; }
  answer(_: Fighter, p: Punch) { return p === BODY || p === UPPER ? IN.PULL : 0; }
}
/** Drury: never the same punch twice, and what hurt you is coming back. */
class VsFresh implements Plan {
  private last: Punch = JAB;
  private pick(): Punch { return (this.last = this.last === HOOK ? CROSS : HOOK); }
  open(me: Fighter) { me.say(this.pick()); if (me.rng.chance(0.5)) me.say(this.pick()); }
  follow(me: Fighter) { if (me.got === Got.LANDED && me.streak < 3) me.say(this.pick()); }
  counter() { return this.pick(); }
  answer(me: Fighter, p: Punch) { return p === me.hurtBy && me.rng.chance(0.8) ? ANSWER[p][0] : 0; }
}
/** Kesti: all five, round and round. He sees five equal columns. */
class VsLedger implements Plan {
  private i = 0;
  private pick(): Punch { return ([JAB, HOOK, CROSS, BODY, UPPER] as const)[this.i++ % 5]; }
  open(me: Fighter) { me.say(this.pick()); if (me.rng.chance(0.6)) me.say(this.pick()); }
  counter() { return this.pick(); }
}
/** Stanca: sell between beats, and save the lie for the moment before one. She is already leaving when it lands. */
class VsClock extends Generic {
  private armed = false;
  open(me: Fighter) {
    if (this.sold >= 2 && (me.bel[JAB] >= 0.6 || this.sold >= 5)) { this.armed = true; this.sold = 0; return; }
    if (!this.armed) { this.sold++; me.say(JAB); }
  }
  pulse(me: Fighter): InputMask {
    // One reaction-sized wobble around the right moment on the clock.
    const to = me.s.clock % TPS;
    if (!this.armed || to > 17 || to < 5 || !me.rng.chance(0.25)) return 0;
    this.armed = false;
    return punchBit(me.sting(0.3));
  }
}
/** Achterberg: sell the jab once, properly. Never throw it again, only show it. */
class VsArchive implements Plan {
  private jabs = 0;
  open(me: Fighter) {
    if (this.jabs < 8) { this.jabs++; me.say(JAB); return; }
    if (me.rng.chance(0.85)) me.say(JAB, true);
    me.improvise();
  }
}
/** Marchetti: same beginning, new ending. */
class VsStory implements Plan {
  private i = 0;
  open(me: Fighter) { me.say(this.i++ & 1 ? BODY : JAB).improvise(); if (me.rng.chance(0.6)) me.improvise(); }
}

export type PlayerName = 'random' | 'spamJab' | 'spamCross' | 'spamHook' | 'spamUpper' | 'spamBody' | 'pattern' | 'turtle' | 'liar' | 'sharp' | 'exploit' | 'author';
const spam = (p: Punch) => (seed: number) => new Raw(seed, (r) => (r.chance(0.3) ? punchBit(p) : 0));
const human = (plan: () => Plan, t = HUMAN, fuzz = 0.45) => (seed: number) => { const f = new Fighter(seed, t, plan()); f.fuzz = fuzz; return f; };
const EXPLOITS: (() => Plan)[] = [
  () => new VsHonest(), () => new VsEcho(), () => new VsFresh(), () => new VsClock(),
  () => new VsLedger(), () => new VsArchive(), () => new VsStory(), () => new Generic(0.5),
];

export function player(name: PlayerName, versus = 7): (seed: number) => Brain {
  switch (name) {
    case 'random': return (seed) => new Raw(seed, (r) => (r.chance(0.07) ? (r.chance(0.82) ? 1 << r.int(5) : IN.SLIP_L << r.int(4)) : 0));
    case 'spamJab': return spam(JAB);
    case 'spamCross': return spam(CROSS);
    case 'spamHook': return spam(HOOK);
    case 'spamUpper': return spam(UPPER);
    case 'spamBody': return spam(BODY);
    case 'pattern': return human(() => new PatternPlan([JAB, JAB, CROSS, JAB, HOOK]));
    case 'turtle': return (seed) => new Raw(seed, (r, s, me) => (s.f[me].act === Act.GUARD && s.f[me].t > 90 && r.chance(0.03) ? 1 << r.int(3) : IN.GUARD));
    case 'liar': return human(() => new Generic());
    case 'sharp': return human(() => new Generic(0.4), SHARP, 0.25);
    case 'exploit': return human(EXPLOITS[versus], versus === 7 ? SHARP : HUMAN);
    case 'author': return ROSTER[7].makeBrain;
  }
}

/* ---------- the ring ---------- */

export interface Bout { s: SimState; winner: Side | null; ko: boolean; kds: number; kdA: number; kdB: number; firstKd: number; events: SimEvent[]; ticks: number }
export const PLAYER: FighterSpec = { id: 'player', body: PLAYER_BODY, mind: PLAYER_MIND };

export function bout(specs: [FighterSpec, FighterSpec], brains: [Brain, Brain], keep = false): Bout {
  const s = createFight({ specs }), all: SimEvent[] = [];
  let ev: SimEvent[] = [], fightTicks = 0, firstKd = -1;
  for (let i = 0; i < 60 * 60 * 8 && s.phase !== Phase.OVER; i++) {
    const a = brains[0].think(s, 0), b = brains[1].think(s, 1);
    if (s.phase === Phase.FIGHT) fightTicks++;
    ev = keep ? all : [];
    const n = ev.length;
    step(s, a, b, ev);
    if (firstKd < 0) for (let k = n; k < ev.length; k++) if (ev[k].k === 'down') firstKd = fightTicks / TPS;
  }
  return {
    s, winner: s.winner, ko: s.method === 'KO' || s.method === 'TKO', kds: s.f[0].kds + s.f[1].kds, kdA: s.f[1].kds, kdB: s.f[0].kds,
    firstKd, events: all, ticks: s.tick,
  };
}

export interface Tally { n: number; win: number; draw: number; ko: number; kds: number; firstKd: number; back: number; read: number; land: number }
/** `name` against roster[i], n times. Fractions. */
export function series(name: PlayerName, i: number, n: number, seed = 1, opp: Opponent = ROSTER[i]): Tally {
  const t: Tally = { n, win: 0, draw: 0, ko: 0, kds: 0, firstKd: 0, back: 0, read: 0, land: 0 }, first: number[] = [];
  const mk = player(name, i);
  for (let k = 0; k < n; k++) {
    const b = bout([PLAYER, opp.spec], [mk(seed + k * 7919), opp.makeBrain(seed + k * 104729 + 13)]);
    if (b.winner === 0) t.win++;
    if (b.winner === null) t.draw++;
    if (b.ko) t.ko++;
    t.kds += b.kds; if (b.firstKd >= 0) first.push(b.firstKd);
    if (b.winner !== null && b.s.f[b.winner].kds > 0) t.back++;
    const f = b.s.f[0]; t.land += f.nLanded / Math.max(1, f.nThrown); t.read += b.s.f[1].nRead / Math.max(1, f.nThrown);
  }
  first.sort((a, b) => a - b);
  t.firstKd = first.length ? first[first.length >> 1] : -1;
  for (const k of ['win', 'draw', 'ko', 'kds', 'back', 'read', 'land'] as const) t[k] /= n;
  return t;
}

/* ---------- ringside ---------- */

const V: Record<string, string> = { clean: 'LANDS', block: 'blocked', crush: 'WALKED ONTO IT', guardbreak: 'BREAKS THE GUARD' };
export function playByPlay(b: Bout, names: [string, string]): string {
  const out: string[] = [], hp = [100, 100], roundTicks = b.s.roundTicks;
  let bell = 0, down = 0;
  const say = (t: number, x: string) => out.push(`${Math.max(0, Math.min(roundTicks, t - bell) / TPS).toFixed(1).padStart(5)}  ${x}`);
  for (const e of b.events) {
    const who = 'side' in e ? names[e.side] : '';
    switch (e.k) {
      case 'bell': if (e.start) { bell = e.tick; out.push(`\n== ROUND ${e.round} ==`); } else say(e.tick, 'bell'); break;
      case 'feint': say(e.tick, `${who} shows the ${PUNCH_NAMES[e.punch]}${e.bit ? ' and he BITES' : ''}`); break;
      case 'miss': say(e.tick, `${who} ${PUNCH_NAMES[e.punch]} ${e.how === 'read' ? 'READ' : 'evaded'}`); break;
      case 'hit': {
        hp[e.side ^ 1] -= e.dmg;
        say(e.tick, `${who} ${PUNCH_NAMES[e.punch]} ${V[e.result]} ${e.dmg.toFixed(0)}${e.result !== 'block' ? ` (${e.bits.toFixed(1)} bits; expected ${PUNCH_NAMES[e.top]} ${(e.topP * 100).toFixed(0)}%)` : ''}${e.counter ? ' counter' : ''}${e.wrongWay ? ' WRONG WAY' : ''}`);
        break;
      }
      case 'ropes': say(e.tick, `${who} on the ropes`); break;
      case 'down': down = e.tick; say(e.tick, `*** ${who} DOWN ***`); break;
      case 'recall': say(e.tick, `   count: ${who} ${PUNCH_NAMES[e.punch]} ${e.ok ? 'yes' : 'no'}`); break;
      case 'up': bell += e.tick - down; say(e.tick, `${who} is up`); break;
      case 'cornerPick': out.push(`   ${who} corner: ${e.pick === IN.WATER ? 'WATER' : e.pick === IN.CUTMAN ? 'CUTMAN' : e.pick === IN.BURN ? 'BURN THE TAPE' : 'STUDY'}`); break;
      case 'over': say(e.tick, `${e.winner === null ? 'DRAW' : `${names[e.winner]} wins`} by ${e.method}`); break;
    }
  }
  return out.join('\n');
}

/** Where the damage comes from. */
function anatomy(name: PlayerName, i: number, n: number): void {
  const bins = [0, 0, 0, 0, 0, 0], cnt = [0, 0, 0, 0, 0, 0], tag: Record<string, [number, number]> = {};
  const big: number[] = [];
  let sec = 0, thrown = 0;
  for (let k = 0; k < n; k++) {
    const b = bout([PLAYER, ROSTER[i].spec], [player(name, i)(k * 77 + 1), ROSTER[i].makeBrain(k * 131 + 5)], true);
    let start = 0;
    for (const e of b.events) {
      if (e.k === 'bell' && e.start) start = e.tick;
      if (e.k === 'throw') thrown++;
      if ((e.k === 'bell' && !e.start) || e.k === 'over') sec += (e.tick - start) / TPS;
      if (e.k !== 'hit') continue;
      const q = Math.min(5, Math.floor(e.bits)); bins[q] += e.dmg; cnt[q]++;
      if (e.bits >= 4.5 && e.result === 'clean' && e.punch >= CROSS && e.punch <= UPPER) big.push(e.dmg);
      for (const t of [`side${e.side}`, e.result, e.counter ? 'counter' : 'lead', e.wrongWay ? 'wrongway' : '-', PUNCH_NAMES[e.punch]]) { const g = (tag[t] ??= [0, 0]); g[0]++; g[1] += e.dmg; }
    }
  }
  big.sort((a, b) => a - b);
  console.log(`power, clean, 4.5+ bits: ${(big.length / n).toFixed(2)} per bout, dmg p10/50/90 ${[0.1, 0.5, 0.9].map((q) => big[Math.floor(big.length * q)]?.toFixed(0)).join('/')}`);
  const per = (x: number) => (x / n).toFixed(1);
  console.log(`${name} v ${ROSTER[i].name}: ${per(sec)}s, ${per(thrown)} thrown per bout`);
  bins.forEach((d, q) => console.log(`  ${q}-${q + 1} bits: ${per(cnt[q])} hits, ${per(d)} dmg, avg ${(d / Math.max(1, cnt[q])).toFixed(1)}`));
  for (const [t, [c, d]] of Object.entries(tag)) console.log(`  ${t.padEnd(10)} ${per(c)} hits ${per(d)} dmg avg ${(d / c).toFixed(1)}`);
}

const pc = (x: number) => `${(x * 100).toFixed(0)}%`.padStart(5);
export function main(args: string[]): void {
  if (args[0] === 'watch') {
    const i = Number(args[2] ?? 1) - 1, seed = Number(args[3] ?? 1), o = ROSTER[i];
    const b = bout([PLAYER, o.spec], [player(args[1] as PlayerName, i)(seed), o.makeBrain(seed + 1)], true);
    console.log(playByPlay(b, ['You', o.name.split(' ')[1]]));
    return;
  }
  if (args[0] === 'anatomy') { anatomy(args[1] as PlayerName, Number(args[2] ?? 1) - 1, Number(args[3] ?? 60)); return; }
  const n = Number(args[0] ?? 150);
  const who = (args[1]?.split(',') ?? ['random', 'spamJab', 'spamCross', 'spamHook', 'spamUpper', 'spamBody', 'pattern', 'turtle', 'liar', 'sharp', 'exploit']) as PlayerName[];
  const t0 = performance.now();
  for (const name of who) {
    console.log(`\n${name.padEnd(12)} win   draw  KO    kds  1stKD  comeback land read`);
    for (let i = 0; i < 8; i++) {
      const t = series(name, i, n);
      console.log(`  ${ROSTER[i].spec.id.padEnd(10)}${pc(t.win)} ${pc(t.draw)} ${pc(t.ko)} ${t.kds.toFixed(1).padStart(5)} ${t.firstKd.toFixed(0).padStart(5)}s ${pc(t.back)}   ${pc(t.land)} ${pc(t.read)}`);
    }
  }
  console.log(`\n${((performance.now() - t0) / 1000).toFixed(1)}s`);
}
