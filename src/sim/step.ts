import { believe, contextOf, fade, log2, makeMind, observe, topOf } from './mind';
import { DEFENCE, GUARD_ROW, MAX_BITS, PUNCH, T, surprise } from './tables';
import {
  Act, IN, JAB, OPEN, PULL, PUNCHES, Phase, Verdict, other,
  type Evade, type FightConfig, type FighterSpec, type FighterState, type InputMask,
  type KnockdownRecord, type Method, type Punch, type Side, type SimEvent, type SimState,
} from './types';

const PUNCH_MASK = IN.JAB | IN.CROSS | IN.HOOK | IN.UPPER | IN.BODY;
const EVADE_MASK = IN.SLIP_L | IN.SLIP_R | IN.DUCK | IN.PULL;

function makeFighter(spec: FighterSpec): FighterState {
  return {
    body: { ...spec.body }, mind: makeMind(spec.mind),
    act: Act.IDLE, t: 0, dur: 0, punch: JAB, punchP: 0, punchBits: 0, punchTop: JAB, punchTopP: 0,
    counter: false, wrongWay: false, evade: 0, reflexPunch: JAB, verdict: Verdict.BLIND,
    chin: 100, chinCap: 100, gas: 100, gasCap: 100, guardWear: 0, opening: 0, sinceHit: 999, sinceSpent: 999,
    buf: 0, bufT: 0, guardHeld: false, last: OPEN, last2: OPEN, sinceThrow: 999, thrown: [],
    kds: 0, kdsRound: 0, invuln: 0,
    nThrown: 0, nLanded: 0, nRead: 0, nFeints: 0, nBites: 0, damage: 0, bestBits: 0, roundPts: 0, card: [], corner: 0,
  };
}

export function createFight(cfg: FightConfig): SimState {
  const roundTicks = cfg.roundTicks ?? 60 * 60;
  return {
    tick: 0, phase: cfg.noIntro ? Phase.FIGHT : Phase.INTRO, pt: 0, round: 1, rounds: cfg.rounds ?? 3,
    roundTicks, clock: roundTicks, freeze: 0, ground: 0,
    f: [makeFighter(cfg.specs[0]), makeFighter(cfg.specs[1])],
    count: null, lastKd: null, winner: null, method: null,
  };
}

const cloneF = (f: FighterState): FighterState => ({
  ...f, body: { ...f.body },
  mind: { spec: { ...f.mind.spec }, c0: f.mind.c0.slice(), c1: f.mind.c1.slice(), c2: f.mind.c2.slice() },
  thrown: f.thrown.slice(), card: f.card.slice(),
});
/** Cheap deep copy for rollback snapshots and view interpolation. */
export const cloneState = (s: SimState): SimState => ({
  ...s, f: [cloneF(s.f[0]), cloneF(s.f[1])],
  count: s.count ? { ...s.count, seq: s.count.seq.slice() } : null,
  lastKd: s.lastKd ? { ...s.lastKd, setup: s.lastKd.setup.slice() } : null,
});

const set = (f: FighterState, act: Act, dur: number) => { f.act = act; f.t = 0; f.dur = dur; };
const min = (a: number, b: number) => (a < b ? a : b);
const max = (a: number, b: number) => (a > b ? a : b);
const ceil = (x: number) => Math.ceil(x);

/** Is this side pinned on the ropes? */
export const onRopes = (s: SimState, side: Side): boolean => (side === 1 ? s.ground : -s.ground) >= T.ropes;
export const isTired = (f: FighterState): boolean => f.gas < T.tired;

type Emit = (k: string, side: Side | -1, e: Record<string, unknown>) => void;

/** Advance one tick. Mutates `s`. Deterministic. Events are appended to `out`. */
export function step(s: SimState, in0: InputMask, in1: InputMask, out?: SimEvent[]): void {
  s.tick++;
  const emit: Emit = (k, side, e) => {
    if (out) out.push({ id: `${s.tick}:${k}:${side}`, tick: s.tick, k, ...(side >= 0 ? { side } : {}), ...e } as unknown as SimEvent);
  };
  const ins: [InputMask, InputMask] = [in0, in1];

  // Inputs are remembered through hit-stop, so mashing during a big hit is never lost.
  for (const i of [0, 1] as Side[]) {
    const f = s.f[i];
    const press = ins[i] & (PUNCH_MASK | EVADE_MASK);
    if (press) { f.buf = press; f.bufT = T.bufferTicks; }
  }
  if (s.freeze > 0) { s.freeze--; return; }
  s.pt++;

  switch (s.phase) {
    case Phase.INTRO:
      if (s.pt >= T.introTicks || (ins[0] & ins[1] & IN.READY)) startRound(s, emit);
      return;
    case Phase.FIGHT: fight(s, ins, emit); return;
    case Phase.COUNT: count(s, ins, emit); return;
    case Phase.CORNER: corner(s, ins, emit); return;
    case Phase.OVER: return;
  }
}

function startRound(s: SimState, emit: Emit) {
  s.phase = Phase.FIGHT; s.pt = 0; s.clock = s.roundTicks; s.ground = 0;
  for (const f of s.f) {
    set(f, Act.IDLE, 0);
    f.buf = 0; f.opening = 0; f.guardWear = 0; f.kdsRound = 0; f.roundPts = 0; f.sinceThrow = 999; f.last = f.last2 = OPEN;
    f.sinceHit = 999; f.sinceSpent = 999; f.invuln = 0;
  }
  emit('bell', -1, { round: s.round, start: true });
}

/** No reflex and no defence in these. */
const busy = (f: FighterState) => f.act === Act.WINDUP || f.act === Act.RECOVER || f.act === Act.STUN || f.act === Act.FEINT || f.act === Act.CINEMATIC || f.act === Act.DOWN;

function fight(s: SimState, ins: [number, number], emit: Emit) {
  if (s.clock > 0) s.clock--;
  for (const i of [0, 1] as Side[]) {
    const f = s.f[i];
    f.t++; f.sinceHit++; f.sinceSpent++; f.sinceThrow++;
    if (f.bufT > 0 && --f.bufT === 0) f.buf = 0;
    if (f.opening > 0) f.opening--;
    if (f.invuln > 0) f.invuln--;
    if (f.guardWear > 0) f.guardWear = max(0, f.guardWear - 0.12);
    if (f.sinceSpent > T.gasDelay) f.gas = min(f.gasCap, f.gas + (f.act === Act.GUARD ? T.guardRegen : T.gasRegen) * f.body.tank);
    if (f.sinceHit > T.chinDelay) f.chin = min(f.chinCap, f.chin + T.chinRegen);
  }
  if (s.ground !== 0) s.ground *= 0.9985;

  for (const i of [0, 1] as Side[]) control(s, i, ins[i], emit);

  // Contacts are collected first so that simultaneous punches trade.
  const land: [boolean, boolean] = [false, false];
  for (const i of [0, 1] as Side[]) land[i] = s.f[i].act === Act.WINDUP && s.f[i].t >= s.f[i].dur;
  const trade = land[0] && land[1];
  for (const i of [0, 1] as Side[]) if (land[i]) contact(s, i, trade, emit);
  if (s.phase !== Phase.FIGHT) return;

  for (const f of s.f) if (f.t >= f.dur && f.act !== Act.IDLE && f.act !== Act.GUARD && f.act !== Act.WINDUP) set(f, Act.IDLE, 0);

  // The bell waits for a punch already in the air.
  if (s.clock === 0 && s.f[0].act !== Act.WINDUP && s.f[1].act !== Act.WINDUP) endRound(s, emit);
}

function control(s: SimState, i: Side, input: InputMask, emit: Emit) {
  const f = s.f[i], o = s.f[other(i)];
  const guard = (input & IN.GUARD) !== 0;
  const guardEdge = guard && !f.guardHeld;
  f.guardHeld = guard;

  // Pull the punch: the feint.
  if (f.act === Act.WINDUP && guardEdge && f.t < f.dur * T.feintUntil) {
    const bit = o.act === Act.REFLEX && o.reflexPunch === f.punch;
    if (bit) { o.t = 0; o.dur = T.biteDur; f.nBites++; }
    f.nFeints++;
    const [a, b] = contextOf(f);
    observe(o.mind, a, b, f.punch, o.mind.spec.learnFeint);
    f.last2 = b; f.last = f.punch; f.sinceThrow = 0;
    f.gas = min(f.gasCap, f.gas + PUNCH[f.punch].cost * 0.6);
    set(f, Act.FEINT, T.feintDur);
    emit('feint', i, { punch: f.punch, bit });
    return;
  }

  // Manual defence. Cancels your own reflex: your body may be wrong.
  const ev = f.buf & EVADE_MASK;
  if (ev && (f.act === Act.IDLE || f.act === Act.GUARD || f.act === Act.REFLEX)) {
    const e: Evade = ev & IN.SLIP_L ? 0 : ev & IN.SLIP_R ? 1 : ev & IN.DUCK ? 2 : 3;
    f.buf = 0;
    if (!(e === PULL && onRopes(s, i))) {
      f.evade = e; set(f, Act.EVADE, T.evadeDur);
      emit('evade', i, { evade: e });
      return;
    }
  }

  // Punch, from idle/guard, or chained out of a recovery.
  const pb = f.buf & PUNCH_MASK;
  if (pb) {
    let p: Punch = 0;
    for (const q of PUNCHES) if (pb & (1 << q)) { p = q; break; }
    const chain = f.act === Act.RECOVER && p !== f.punch && f.t >= f.dur * T.chainAt;
    if (f.act === Act.IDLE || f.act === Act.GUARD || chain) { f.buf = 0; throwPunch(s, i, p, emit); return; }
  }

  if (guard && (f.act === Act.IDLE || f.act === Act.REFLEX)) set(f, Act.GUARD, 0);
  else if (!guard && f.act === Act.GUARD) set(f, Act.IDLE, 0);
}

function throwPunch(s: SimState, i: Side, p: Punch, emit: Emit) {
  const f = s.f[i], o = s.f[other(i)], d = PUNCH[p];
  const tired = isTired(f);
  f.punch = p;
  f.counter = f.opening > 0;
  f.opening = 0;
  const [a, b] = contextOf(f);
  const bel = believe(o.mind, a, b);
  const top = topOf(bel);
  f.punchP = bel[p]; f.punchTop = top; f.punchTopP = bel[top];
  f.punchBits = min(MAX_BITS, -log2(bel[p]));
  f.wrongWay = o.act === Act.REFLEX && o.reflexPunch !== p;
  const w = max(6, ceil((d.windup * (tired ? 1.35 : 1) * (f.counter ? 0.8 : 1)) / f.body.speed));
  set(f, Act.WINDUP, w);
  f.gas = max(0, f.gas - d.cost); f.sinceSpent = 0;
  f.nThrown++;

  // Does his body already know this one?
  let v: Verdict = Verdict.BLIND;
  const sp = o.mind.spec, dull = isTired(o) ? 0.12 : 0;
  if (bel[p] >= sp.readAt + dull) v = Verdict.READ;
  else if (bel[p] >= sp.halfAt + dull) v = Verdict.HALF;
  const reflexed = v !== Verdict.BLIND && o.act === Act.IDLE;
  if (reflexed) { o.reflexPunch = p; o.verdict = v; set(o, Act.REFLEX, w + 6); }
  emit('throw', i, { punch: p, p: bel[p], bits: f.punchBits, verdict: v, reflexed, counter: f.counter });
}

function contact(s: SimState, i: Side, trade: boolean, emit: Emit) {
  const j = other(i), f = s.f[i], o = s.f[j], p = f.punch, d = PUNCH[p];
  const rec = max(5, ceil((d.recover * (isTired(f) ? 1.25 : 1)) / f.body.speed));

  // The defender learns whatever happens next.
  const [a, b] = contextOf(f);
  observe(o.mind, a, b, p, o.mind.spec.learn);
  const setup = f.thrown.slice();
  f.thrown.push(p); if (f.thrown.length > 8) f.thrown.shift();
  f.last2 = b; f.last = p; f.sinceThrow = 0;

  let res: 'E' | 'B' | 'H' | 'C' = 'H';
  let how: 'read' | 'evade' = 'evade';
  let absorb = 0.2;
  if (o.invuln > 0) res = 'E';
  else if (o.act === Act.EVADE && o.t >= T.evadeFrom && o.t <= T.evadeTo) res = DEFENCE[o.evade][p];
  else if (o.act === Act.GUARD) res = GUARD_ROW[p];
  else if (o.act === Act.REFLEX && o.reflexPunch === p && !f.wrongWay) {
    if (o.verdict === Verdict.READ) { res = 'E'; how = 'read'; } else { res = 'B'; absorb = 0.36; }
  }

  if (res === 'E') {
    const jab = p === JAB;
    if (how === 'read') { o.opening = jab ? T.openReadJab : T.openRead; o.nRead++; set(o, Act.IDLE, 0); }
    else if (o.act === Act.EVADE) {
      o.opening = T.openEvade; o.t = max(o.t, T.evadeDur - 5);
      if (o.evade <= 1) s.ground *= 0.55; // slipping circles you off the ropes
    }
    set(f, Act.RECOVER, rec + (jab ? T.readPenaltyJab : T.readPenalty));
    emit('miss', i, { punch: p, how });
    return;
  }

  const wasPunching = o.act === Act.WINDUP || o.act === Act.RECOVER;
  const counter = f.counter || (o.act === Act.WINDUP && !trade);
  let bits = f.punchBits;
  if (f.wrongWay) bits = min(MAX_BITS, bits + 1);
  if (counter && wasPunching) bits = max(bits, 2);
  let dmg = (d.base * f.body.power * surprise(bits)) / o.body.chin;
  if (counter) dmg *= 1.3;
  if (f.wrongWay) dmg *= 1.2;
  if (isTired(f)) dmg *= 0.7;
  if (res === 'C') dmg *= 1.4;
  let result: 'clean' | 'block' | 'crush' | 'guardbreak' = res === 'C' ? 'crush' : 'clean';
  const dir = i === 0 ? 1 : -1;
  const wasRopes = onRopes(s, j);

  if (res === 'B') {
    result = 'block'; dmg *= absorb;
    if (o.act === Act.GUARD) {
      o.guardWear += d.base * 2.1; o.gas = max(0, o.gas - d.base * 0.35);
      if (o.guardWear >= 100) { result = 'guardbreak'; o.guardWear = 0; set(o, Act.STUN, 44); }
    }
    s.ground += dir * 3;
  } else {
    f.nLanded++; f.damage += dmg;
    f.bestBits = max(f.bestBits, bits);
    s.ground += dir * (4 + min(18, dmg * 0.6));
    // A trade does not cancel the other man's punch: he has already thrown it.
    if (!(trade && o.act === Act.WINDUP)) set(o, Act.STUN, ceil(min(32, 9 + dmg * 0.6)));
    o.opening = 0; o.buf = 0;
  }
  s.ground = max(-100, min(100, s.ground));
  if (!wasRopes && onRopes(s, j)) emit('ropes', j, {});

  o.sinceHit = 0;
  o.chin -= dmg;
  o.chinCap = max(35, o.chinCap - dmg * 0.4);
  if (p === 4 && res !== 'B') { o.gasCap = max(35, o.gasCap - dmg * 1.1); o.gas = min(o.gasCap, max(0, o.gas - dmg * 1.6)); }
  f.roundPts += res === 'B' ? dmg * 0.5 : 2 + dmg;
  set(f, Act.RECOVER, rec);
  s.freeze = max(s.freeze, res === 'B' ? 1 : ceil(d.stop + min(9, dmg / 5)));
  emit('hit', i, { punch: p, result, dmg, bits, p: f.punchP, top: f.punchTop, topP: f.punchTopP, counter, wrongWay: f.wrongWay });

  if (o.chin <= 0 && s.phase === Phase.FIGHT) {
    const kd: KnockdownRecord = { tick: s.tick, by: i, punch: p, p: f.punchP, bits, top: f.punchTop, topP: f.punchTopP, counter, setup };
    s.lastKd = kd;
    o.chin = 0; o.kds++; o.kdsRound++; f.roundPts += 40;
    set(o, Act.DOWN, 1e9); set(f, Act.CINEMATIC, 1e9);
    s.freeze = 14;
    emit('down', j, { kd });
    if (o.kdsRound >= 3) { finish(s, i, 'TKO', emit); return; }
    const n = min(min(2 + o.kds, 5), f.thrown.length);
    s.phase = Phase.COUNT; s.pt = 0;
    s.count = { side: j, t: 0, n: 0, seq: f.thrown.slice(f.thrown.length - n), pos: 0, misses: 0 };
  }
}

function count(s: SimState, ins: [number, number], emit: Emit) {
  const c = s.count!, o = s.f[c.side], w = s.f[other(c.side)];
  c.t++;
  const n = min(10, Math.floor((c.t + c.misses * 60) / 60));
  if (n > c.n) { c.n = n; emit('count', c.side, { n }); }
  if (c.n >= 10) { finish(s, other(c.side), 'KO', emit); return; }
  if (c.t < T.countGrace) { o.buf = 0; return; }
  const pb = ins[c.side] & PUNCH_MASK;
  if (!pb) return;
  let p: Punch = 0;
  for (const q of PUNCHES) if (pb & (1 << q)) { p = q; break; }
  const ok = p === c.seq[c.pos];
  emit('recall', c.side, { ok, punch: p, pos: c.pos });
  if (!ok) { c.misses++; return; }
  if (++c.pos < c.seq.length) return;

  // Up. And he will not fall for that one again.
  let a: number = OPEN, b: number = OPEN;
  for (const q of c.seq) { observe(o.mind, a, b, q, o.mind.spec.learn); a = b; b = q; }
  o.chinCap = max(35, o.chinCap - 8);
  o.chin = min(o.chinCap, 62 - 12 * (o.kds - 1));
  o.gas = max(o.gas, min(o.gasCap, 50));
  set(o, Act.CINEMATIC, 55); set(w, Act.CINEMATIC, 55);
  for (const f of s.f) { f.buf = 0; f.opening = 0; f.sinceThrow = 999; f.last = f.last2 = OPEN; f.sinceHit = 0; }
  o.invuln = 75;
  s.ground *= 0.4;
  s.count = null; s.phase = Phase.FIGHT; s.pt = 0;
  emit('up', c.side, {});
}

function endRound(s: SimState, emit: Emit) {
  emit('bell', -1, { round: s.round, start: false });
  const [a, b] = s.f;
  const d = a.roundPts - b.roundPts;
  let ca = 10, cb = 10;
  if (d > 4) cb = 9; else if (d < -4) ca = 9;
  ca = max(7, ca - a.kdsRound); cb = max(7, cb - b.kdsRound);
  a.card.push(ca); b.card.push(cb);
  if (s.round >= s.rounds) {
    let sa = 0, sb = 0;
    for (const x of a.card) sa += x;
    for (const x of b.card) sb += x;
    if (sa === sb) finish(s, null, 'DRAW', emit);
    else finish(s, sa > sb ? 0 : 1, 'DEC', emit);
    return;
  }
  for (const f of s.f) { set(f, Act.CINEMATIC, 1e9); f.corner = 0; f.buf = 0; }
  s.phase = Phase.CORNER; s.pt = 0;
  emit('corner', -1, { round: s.round });
}

const PICKS = IN.WATER | IN.CUTMAN | IN.BURN | IN.STUDY;

function corner(s: SimState, ins: [number, number], emit: Emit) {
  for (const i of [0, 1] as Side[]) {
    const pick = ins[i] & PICKS, f = s.f[i];
    if (!pick || f.corner) continue;
    const one = pick & -pick;
    f.corner = one;
    emit('cornerPick', i, { pick: one });
  }
  if (!((s.f[0].corner && s.f[1].corner && s.pt >= T.cornerMin) || s.pt >= T.cornerMax)) return;
  for (const i of [0, 1] as Side[]) {
    const f = s.f[i], o = s.f[other(i)];
    f.chinCap = min(100, f.chinCap + 10);
    f.gasCap = min(100, f.gasCap + 10);
    if (f.corner === IN.WATER) f.gasCap = min(110, f.gasCap + 30);
    if (f.corner === IN.CUTMAN) f.chinCap = min(100, f.chinCap + 25);
    if (f.corner === IN.BURN) fade(o.mind, 0.08);
    if (f.corner === IN.STUDY) { f.mind.spec.learn *= 1.4; f.mind.spec.readAt -= 0.04; f.mind.spec.halfAt -= 0.02; }
    f.chin = min(f.chinCap, f.chin + (f.corner === IN.CUTMAN ? 45 : 22));
    f.gas = f.gasCap;
  }
  s.round++;
  startRound(s, emit);
}

function finish(s: SimState, winner: Side | null, method: Method, emit: Emit) {
  s.phase = Phase.OVER; s.pt = 0; s.winner = winner; s.method = method; s.count = null;
  for (const i of [0, 1] as Side[]) {
    const f = s.f[i];
    if (method === 'KO' || method === 'TKO') set(f, i === winner ? Act.CINEMATIC : Act.DOWN, 1e9);
    else set(f, Act.CINEMATIC, 1e9);
  }
  emit('over', -1, { winner, method });
}

