import type { Brain } from '../contracts';
import {
  Act, BODY, CROSS, DEFENCE, HOOK, IN, JAB, MAX_BITS, PUNCH, Phase, T, UPPER, Verdict, beliefAbout, log2, onRopes, other, punchBit, surprise,
  type FighterState, type InputMask, type Punch, type Side, type SimState,
} from '../sim';

/** mulberry32. Every brain owns one, so a fight can be replayed from its seeds. */
export class Rng {
  private a: number;
  constructor(seed: number) { this.a = (seed ^ 0x9e3779b9) >>> 0; }
  next(): number {
    this.a = (this.a + 0x6d2b79f5) >>> 0;
    let t = this.a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  chance(p: number): boolean { return this.next() < p; }
  between(a: number, b: number): number { return a + (b - a) * this.next(); }
  int(n: number): number { return (this.next() * n) | 0; }
}

/** The nervous system: everything about a fighter that is not what he is thinking. */
export interface Temper {
  /** Ticks between something happening in front of him and his hands knowing about it. */
  react: number;
  jitter: number;
  /** Rest between exchanges, ticks. */
  tempo: [number, number];
  /** Chance of the right manual evade against a punch he saw in time, and of picking a wrong one. */
  evade: number;
  err: number;
  /** Chance of covering up against a punch he saw but did not evade. */
  guard: number;
  /** Chance of moving early, on what he thinks is coming, at the moment you usually throw. */
  guess: number;
  /** Chance of using an opening, and how long he needs to see it. */
  counter: number;
  counterLag: number;
  /** Chance of noticing that he bit on a feint and covering before the real one arrives. */
  discipline: number;
  /** Chance of carrying on with a combination after a punch that did not land. */
  stubborn: number;
  /** Starts resting below this much gas. */
  reserve: number;
  /** The Count: chance of remembering each punch, and ticks between tries. */
  memory: number;
  recall: number;
}

export const enum Got { NONE = 0, LANDED = 1, BLOCKED = 2, READ = 3, EVADED = 4 }

/** What he is thinking. Called when his hands are free. Speak through `me.say(...)`, or stay silent and rest. */
export interface Plan {
  /** A new exchange. */
  open(me: Fighter): void;
  /** His last punch has just resolved (`me.got`) and nothing else is queued. Say something to keep the combination going. */
  follow?(me: Fighter): void;
  /** Which punch into an opening? */
  counter?(me: Fighter): Punch;
  /** Rest before the next exchange. */
  rest?(me: Fighter): number;
  corner?(me: Fighter): InputMask;
  /** He has seen `p` start. Return an evade bit or GUARD to override everything, 0 to fall through to `alert`, -1 to stand there. */
  answer?(me: Fighter, p: Punch): InputMask;
  /** Chance that he moves by hand against `p`, if it is not simply his usual one. This is where each of them has a hole. */
  alert?(me: Fighter, p: Punch): number;
  /** Every free tick, before anything else. Return a mask to act on it. For fighters who live by a clock. */
  pulse?(me: Fighter): InputMask;
}

/** An evade that beats each punch, first choice first. */
export const ANSWER: readonly (readonly InputMask[])[] = [
  [IN.SLIP_L, IN.SLIP_R], [IN.SLIP_R, IN.DUCK, IN.SLIP_L], [IN.DUCK, IN.DUCK], [IN.PULL, IN.PULL], [IN.PULL, IN.PULL],
];
const EVADES = [IN.SLIP_L, IN.SLIP_R, IN.DUCK, IN.PULL];
const evadeIndex = (m: InputMask): 0 | 1 | 2 | 3 => (m === IN.SLIP_L ? 0 : m === IN.SLIP_R ? 1 : m === IN.DUCK ? 2 : 3);
const QMAX = 6;
const ANY = 7;

/**
 * An input source, exactly like a person: it is handed the state, it returns buttons.
 * What the other fighter does reaches it late (`react`). What its own body feels reaches it at once.
 */
export class Fighter implements Brain {
  readonly rng: Rng;
  readonly temper: Temper;
  s!: SimState;
  side: Side = 0;
  /** Me and him. */
  f!: FighterState;
  o!: FighterState;
  /** What his reflexes believe I throw next. Fresh whenever a Plan is asked anything. */
  readonly bel = [0, 0, 0, 0, 0];
  /** What my reflexes believe about him. Fresh on demand: `lookAtHim()`. */
  readonly his = [0, 0, 0, 0, 0];
  /** Unfrozen ticks lived. */
  now = 0;
  /** How my last punch went, what it was, and how many exchanges I have started this fight. */
  got: Got = Got.NONE;
  threw: Punch = JAB;
  /** Bits of surprise my last landed punch carried. */
  bits = 0;
  exchanges = 0;
  /** Judgement when improvising: 0 perfect, 1 poor. */
  fuzz = 0.3;
  /** Punches in the current exchange. */
  streak = 0;
  /** His combinations as I saw them: the one he is in, and the last one he finished. */
  readonly hisNow: Punch[] = [];
  readonly hisLast: Punch[] = [];
  /** Length of his average pause, start to start, and when he last started one. */
  hisGap = 70;
  hisStart = -999;
  /** The last punch that hurt me, and when. */
  hurtBy: Punch = JAB;
  hurtAt = -999;

  private readonly q = new Int8Array(QMAX);
  private readonly qw = new Int16Array(QMAX);
  private qn = 0;
  private waitUntil = 0;
  private restUntil = 40;
  private resting = false;
  private pullAt = -1;
  private pullThen = -1;
  private guardUntil = -1;
  private evadeAt = -1;
  private evadeBit: InputMask = 0;
  private seeAt = -1;
  private seeing: Punch = JAB;
  private seeContact = 0;
  private bellyfulOfFeint = -1;
  private wasOThrown = 0;
  private wasOFeints = 0;
  private wasAct: Act = Act.IDLE;
  private wasThrown = 0;
  private wasLanded = 0;
  private wasORead = 0;
  private wasChin = 100;
  private counterAt = -1;
  private hadOpening = 0;
  private guessed = -999;
  private pickAt = 0;
  private known = 0;
  private knownFor = -1;
  private tried = 0;
  private triedPos = -1;
  private recallAt = 0;
  private kds = 0;
  /** Until when he is only trying to survive: legs gone, hands up, moving on everything. */
  private shaken = -1;

  constructor(seed: number, temper: Temper, readonly plan: Plan) {
    this.rng = new Rng(seed);
    this.temper = temper;
  }

  /* ---------- the plan's vocabulary ---------- */

  /** Queue a punch. `feint` starts it and pulls it. `wait` rests that many ticks first. */
  say(p: Punch, feint = false, wait = 0): this {
    if (this.qn < QMAX) { this.q[this.qn] = p | (feint ? 8 : 0); this.qw[this.qn++] = wait; }
    return this;
  }
  /** Queue whatever he is looking for least when the moment comes. */
  improvise(wait = 0): this {
    if (this.qn < QMAX) { this.q[this.qn] = ANY; this.qw[this.qn++] = wait; }
    return this;
  }
  hush(): void { this.qn = 0; }
  get quiet(): boolean { return this.qn === 0; }
  look(): number[] { return beliefAbout(this.o, this.f, this.bel) as number[]; }
  lookAtHim(): number[] { return beliefAbout(this.f, this.o, this.his) as number[]; }
  /** His phantom: the punch he is surest of. */
  phantom(b: number[] = this.bel): Punch { let k = 0; for (let i = 1; i < 5; i++) if (b[i] > b[k]) k = i; return k as Punch; }

  /** What throwing `p` right now is worth, in chin, given what he believes. */
  worth(p: Punch): number {
    const { o, bel } = this, x = bel[p], bits = Math.min(MAX_BITS, -log2(x));
    let m = 1;
    if (o.act === Act.GUARD) m = p >= UPPER ? 1 : 0.15;
    else if (o.act === Act.IDLE || o.act === Act.REFLEX) m = x >= o.mind.spec.readAt ? -0.5 : x >= o.mind.spec.halfAt ? 0.3 : 1;
    // Body shots pay later.
    return PUNCH[p].base * surprise(bits) * m * (p === BODY ? 1.35 : 1);
  }
  /** The most damaging punch he is not looking for. `fuzz` 0 = perfect judgement. */
  sting(fuzz = 0.25, not = -1): Punch {
    this.look();
    let k: Punch = CROSS, best = -1e9;
    for (let i = 0; i < 5; i++) {
      if (i === not) continue;
      const v = this.worth(i as Punch) * (1 + fuzz * (this.rng.next() - 0.5) * 2);
      if (v > best) { best = v; k = i as Punch; }
    }
    return k;
  }

  /* ---------- the body ---------- */

  think(s: SimState, side: Side): InputMask {
    this.s = s; this.side = side; this.f = s.f[side]; this.o = s.f[other(side)];
    switch (s.phase) {
      case Phase.INTRO: this.reset(); return IN.READY;
      case Phase.FIGHT: return s.freeze > 0 ? (this.guardUntil > this.now ? IN.GUARD : 0) : this.fight();
      case Phase.COUNT: this.reset(); return s.count && s.count.side === side ? this.remember(s) : 0;
      case Phase.CORNER: this.reset(); return this.sitDown(s);
      default: return 0;
    }
  }

  private reset(): void {
    const { f, o } = this;
    this.qn = 0; this.pullAt = this.evadeAt = this.seeAt = this.guardUntil = this.counterAt = this.bellyfulOfFeint = -1;
    this.wasOThrown = o.nThrown; this.wasOFeints = o.nFeints;
    this.wasAct = f.act; this.wasThrown = f.nThrown; this.wasLanded = f.nLanded; this.wasORead = o.nRead; this.wasChin = f.chin;
    this.resting = false; this.restUntil = this.now + 30 + this.rng.int(30);
    this.streak = 0; this.hisNow.length = 0;
    if (this.s.phase !== Phase.CORNER) this.pickAt = 0;
  }

  private senses(): void {
    const { f, o, now, temper } = this;
    // Him, starting something.
    if (o.nThrown !== this.wasOThrown) {
      this.wasOThrown = o.nThrown;
      this.seeAt = now + Math.max(8, Math.round(temper.react + (this.rng.next() - 0.5) * 2 * temper.jitter));
      this.seeing = o.punch; this.seeContact = now + o.dur - o.t;
      if (now - this.hisStart > 54) {
        if (this.hisStart > 0 && now - this.hisStart < 200) this.hisGap += (now - this.hisStart - this.hisGap) * 0.25;
        this.hisLast.length = 0;
        for (let i = 0; i < this.hisNow.length; i++) this.hisLast.push(this.hisNow[i]);
        this.hisNow.length = 0;
      }
      this.hisStart = now;
      if (this.hisNow.length >= 4) this.hisNow.shift();
      this.hisNow.push(o.punch);
    }
    if (o.nFeints !== this.wasOFeints) {
      this.wasOFeints = o.nFeints; this.hisNow.pop();
      if (f.act === Act.REFLEX && this.rng.chance(temper.discipline)) this.bellyfulOfFeint = now + Math.round(temper.react * 0.8);
    }
    // Me, being hit.
    if (f.act === Act.STUN && (this.wasAct !== Act.STUN || f.chin < this.wasChin - 0.5)) {
      this.hurtBy = o.punch; this.hurtAt = now; this.qn = 0; this.evadeAt = this.seeAt = -1; this.pullAt = -1;
    }
    this.wasChin = f.chin;
    // My own punch, finishing.
    if (f.nThrown !== this.wasThrown) { this.wasThrown = f.nThrown; this.wasLanded = f.nLanded; this.wasORead = o.nRead; this.threw = f.punch; }
    if (this.wasAct === Act.WINDUP && f.act === Act.RECOVER) {
      this.got = f.nLanded !== this.wasLanded ? Got.LANDED : o.nRead !== this.wasORead ? Got.READ : o.opening > 0 ? Got.EVADED : Got.BLOCKED;
      this.bits = f.punchBits;
      if (this.got !== Got.LANDED && !this.rng.chance(temper.stubborn)) this.qn = 0;
      if (this.qn === 0 && f.gas > temper.reserve * 0.6 && this.streak < 5) { this.look(); this.plan.follow?.(this); }
    }
    this.wasAct = f.act;
  }

  private fight(): InputMask {
    const now = ++this.now;
    if (this.f.kds !== this.kds) { this.kds = this.f.kds; this.shaken = now + 420; }
    this.senses();
    const { f, o, temper, rng } = this;
    const act = f.act;

    // Pull the punch.
    if (act === Act.WINDUP) {
      if (this.pullAt >= 0 && f.t >= this.pullAt) { this.pullAt = -1; return IN.GUARD; }
      return 0;
    }
    if (act === Act.STUN || act === Act.CINEMATIC || act === Act.DOWN) return 0;

    const hands = act === Act.IDLE || act === Act.GUARD;
    const canMove = hands || act === Act.REFLEX;

    if (this.seeAt >= 0 && now >= this.seeAt) { this.seeAt = -1; if (canMove || act === Act.RECOVER) this.react(this.seeing, this.seeContact); }
    if (this.bellyfulOfFeint >= 0 && now >= this.bellyfulOfFeint) { this.bellyfulOfFeint = -1; if (act === Act.REFLEX) this.guardUntil = now + 22; }
    if (this.evadeAt >= 0 && now >= this.evadeAt) {
      this.evadeAt = -1;
      if (canMove || act === Act.RECOVER) return this.evadeBit;
    }

    // An opening is felt, not seen: short lag.
    if (f.opening > 0 && this.hadOpening === 0 && rng.chance(temper.counter)) this.counterAt = now + temper.counterLag + rng.int(4);
    this.hadOpening = f.opening;
    if (this.counterAt >= 0 && now >= this.counterAt) {
      if (f.opening > 0 && hands && f.gas > 8) {
        this.counterAt = -1; this.qn = 0; this.look(); this.streak = 1; this.guardUntil = -1; this.resting = false;
        const p = this.plan.counter ? this.plan.counter(this) : this.sting(0.2);
        return punchBit(p);
      }
      if (f.opening === 0) this.counterAt = -1;
    }

    if (hands && this.plan.pulse) { const m = this.plan.pulse(this); if (m) return m; }

    // Something left to say.
    if (this.qn > 0) {
      if (now < this.waitUntil) return this.guardUntil > now ? IN.GUARD : 0;
      if (act === Act.EVADE || act === Act.REFLEX) return 0;
      const w = this.qw[0];
      if (w > 0) { this.qw[0] = 0; this.waitUntil = now + w; return 0; }
      const x = this.q[0];
      if (act === Act.RECOVER && ((x & 7) === f.punch || f.t + 1 < f.dur * T.chainAt)) return 0;
      const p = (x & 7) === ANY ? this.sting(this.fuzz, f.punch) : ((x & 7) as Punch);
      this.shift(); this.streak++; this.guardUntil = -1;
      if (x & 8) this.pullAt = 3 + rng.int(3);
      return punchBit(p);
    }
    if (!hands) return this.guardUntil > now ? IN.GUARD : 0;

    // Between exchanges.
    if (!this.resting) {
      this.resting = true; this.streak = 0;
      let r = this.plan.rest ? this.plan.rest(this) : rng.between(temper.tempo[0], temper.tempo[1]);
      if (f.gas < temper.reserve) r += (temper.reserve - f.gas) * 2.2;
      if (now < this.shaken) r *= 1.7;
      this.restUntil = now + r;
      // Hurt and in front of him: cover, sometimes.
      if (f.chin < 26 && rng.chance(temper.guard)) this.guardUntil = Math.max(this.guardUntil, now + 26);
    }
    // Moving early, on what he thinks he knows.
    if (temper.guess > 0 && now - this.guessed > 40 && now - this.hisStart > this.hisGap - 9 && now - this.hisStart < this.hisGap && o.act === Act.IDLE) {
      this.guessed = now;
      const b = this.lookAtHim(), k = this.phantom(b);
      if (b[k] > 0.4 && b[k] < f.mind.spec.readAt && rng.chance(temper.guess)) return this.pick(k);
    }
    if (now >= this.restUntil && !(this.guardUntil > now)) {
      this.resting = false; this.exchanges++; this.look();
      this.plan.open(this);
      if (this.qn > 0) return this.fightOn();
    }
    return this.guardUntil > now ? IN.GUARD : 0;
  }

  /** First punch of an exchange leaves on the tick it was decided. */
  private fightOn(): InputMask {
    const w = this.qw[0];
    if (w > 0) { this.qw[0] = 0; this.waitUntil = this.now + w; return 0; }
    const x = this.q[0]; this.shift(); this.streak++;
    if (x & 8) this.pullAt = 3 + this.rng.int(3);
    return punchBit((x & 7) === ANY ? this.sting(this.fuzz) : ((x & 7) as Punch));
  }

  private shift(): void {
    this.qn--;
    for (let i = 0; i < this.qn; i++) { this.q[i] = this.q[i + 1]; this.qw[i] = this.qw[i + 1]; }
  }

  private pick(p: Punch): InputMask {
    const a = ANSWER[p];
    let m = a[this.rng.int(a.length)];
    // The ropes take the pull away. Cover, or slip out against what can be slipped.
    if (m === IN.PULL && onRopes(this.s, this.side)) m = p === UPPER ? IN.SLIP_L : 0;
    return m;
  }

  private react(p: Punch, contact: number): void {
    const { f, temper, rng, now } = this;
    const left = contact - now;
    if (left < 1) return;
    const custom = this.plan.answer?.(this, p) ?? 0;
    // His body has it already.
    if (!custom && f.act === Act.REFLEX && f.reflexPunch === p && f.verdict === Verdict.READ) return;
    if (custom < 0) return;
    if (custom === IN.GUARD) { this.guardUntil = contact + 3; return; }
    let m = custom;
    if (!m && rng.chance((this.plan.alert ? this.plan.alert(this, p) : temper.evade) + (now < this.shaken ? 0.22 : 0))) m = rng.chance(temper.err) ? EVADES[rng.int(4)] : this.pick(p);
    if (m) {
      if (left <= T.evadeFrom && DEFENCE[evadeIndex(m)][p] === 'E') return; // too late to matter
      this.evadeBit = m; this.evadeAt = now + Math.max(0, left - 14);
    } else if (rng.chance(temper.guard)) this.guardUntil = contact + 3;
  }

  /* ---------- the canvas and the stool ---------- */

  private remember(s: SimState): InputMask {
    const c = s.count!, { rng, temper, f } = this;
    if (this.knownFor !== s.lastKd!.tick) {
      this.knownFor = s.lastKd!.tick; this.known = 0; this.triedPos = -1;
      // You cannot recall what you never saw: the more surprising the punch, the less of it is left.
      const last = c.seq.length - 1;
      for (let i = 0; i <= last; i++) {
        let m = temper.memory - 0.07 * (f.kds - 1);
        if (i === last) m -= 0.07 * Math.max(0, s.lastKd!.bits - 1.5);
        if (rng.chance(m)) this.known |= 1 << i;
      }
      this.recallAt = T.countGrace + 10 + rng.int(40);
    }
    if (c.t < this.recallAt) return 0;
    this.recallAt = c.t + temper.recall + rng.int(18);
    if (this.triedPos !== c.pos) { this.triedPos = c.pos; this.tried = 0; }
    if (this.known & (1 << c.pos)) return punchBit(c.seq[c.pos]);
    let p = rng.int(5);
    while (this.tried & (1 << p)) p = (p + 1) % 5;
    this.tried |= 1 << p;
    return punchBit(p as Punch);
  }

  private sitDown(s: SimState): InputMask {
    if (this.pickAt === 0) this.pickAt = 60 + this.rng.int(110);
    if (s.pt < this.pickAt) return 0;
    this.pickAt = s.pt + 60;
    const { f, o } = this;
    if (this.plan.corner) { const m = this.plan.corner(this); if (m) return m; }
    if (f.chinCap < 62) return IN.CUTMAN;
    if (f.gasCap < 68) return IN.WATER;
    return o.nRead + f.nLanded * 0.2 > 9 ? IN.BURN : IN.STUDY;
  }
}

export { BODY, CROSS, HOOK, JAB, UPPER };
