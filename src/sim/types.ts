/** Shared vocabulary. Everything here is plain data: cloneable, serialisable, deterministic. */

export const TPS = 60;

export const JAB = 0;
export const CROSS = 1;
export const HOOK = 2;
export const UPPER = 3;
export const BODY = 4;
export type Punch = 0 | 1 | 2 | 3 | 4;
export const PUNCHES: readonly Punch[] = [0, 1, 2, 3, 4];
export const PUNCH_NAMES = ['JAB', 'CROSS', 'HOOK', 'UPPERCUT', 'BODY SHOT'] as const;
/** Context symbol meaning "nothing recent: this would be an opener". */
export const OPEN = 5;

/** 0 = red corner, 1 = blue corner. */
export type Side = 0 | 1;
export const other = (s: Side): Side => (s === 0 ? 1 : 0);

/** One tick of input for one fighter, as a bitmask. Everything is an edge except GUARD (level). */
export const IN = {
  JAB: 1 << 0,
  CROSS: 1 << 1,
  HOOK: 1 << 2,
  UPPER: 1 << 3,
  BODY: 1 << 4,
  SLIP_L: 1 << 5,
  SLIP_R: 1 << 6,
  DUCK: 1 << 7,
  PULL: 1 << 8,
  GUARD: 1 << 9,
  /** Corner choices, only read in the CORNER phase. */
  WATER: 1 << 10,
  CUTMAN: 1 << 11,
  BURN: 1 << 12,
  STUDY: 1 << 13,
  /** Skip intro / ready for the bell. */
  READY: 1 << 14,
} as const;
export type InputMask = number;
export const punchBit = (p: Punch): InputMask => 1 << p;

export const SLIP_L = 0;
export const SLIP_R = 1;
export const DUCK = 2;
export const PULL = 3;
export type Evade = 0 | 1 | 2 | 3;

export const enum Act {
  IDLE = 0,
  /** Punch travelling. `t` counts up to `dur`; contact happens when t === dur. */
  WINDUP = 1,
  /** Arm coming back. No reflex, no defence until done. */
  RECOVER = 2,
  /** Punch was pulled (feint). Short. Can throw again when done. */
  FEINT = 3,
  /** Manual slip/duck/pull. `evade` says which. */
  EVADE = 4,
  /** Automatic reaction to a punch he believed in. `reflexPunch`, `verdict` say what. */
  REFLEX = 5,
  /** Hit. */
  STUN = 6,
  /** Level GUARD. */
  GUARD = 7,
  /** On the canvas (COUNT phase) or finished. */
  DOWN = 8,
  /** Getting up / arms raised / resting: no input. */
  CINEMATIC = 9,
}

export const enum Verdict { BLIND = 0, HALF = 1, READ = 2 }

export const enum Phase {
  INTRO = 0,
  FIGHT = 1,
  COUNT = 2,
  CORNER = 3,
  /** KO / TKO / decision reached. Terminal. */
  OVER = 4,
}

/** How a mind learns. This is an opponent's personality as a *reader*. */
export interface MindSpec {
  /** Prior pseudo-count weights per punch (what he expects of a stranger). */
  prior: [number, number, number, number, number];
  /** Strength of back-off into order-1 and order-2 contexts. Small = trusts sequences fast. Large = ignores them. */
  back1: number;
  back2: number;
  /** Row decay per observation (1 = never forgets). */
  keep: number;
  /** Observation weight of a real punch, and of a feint. */
  learn: number;
  learnFeint: number;
  readAt: number;
  halfAt: number;
}

export interface Mind {
  spec: MindSpec;
  c0: number[]; // 5
  c1: number[]; // 6*5  [last][x]
  c2: number[]; // 36*5 [last2*6+last][x]
}

/** Physical attributes. 1 = average. */
export interface Body {
  power: number;
  speed: number; // divides windup/recover
  chin: number; // divides head damage
  tank: number; // scales gas regen
  southpaw: boolean;
}

export interface FighterSpec {
  id: string;
  body: Body;
  mind: MindSpec;
}

export interface ThrownRecord { punch: Punch; tick: number }

export interface FighterState {
  body: Body;
  /** This fighter's model OF THE OTHER fighter. */
  mind: Mind;

  act: Act;
  t: number;
  dur: number;
  /** Punch in flight (WINDUP/RECOVER/FEINT). */
  punch: Punch;
  /** Belief the defender had in `punch` at windup start, and the resulting bits. */
  punchP: number;
  punchBits: number;
  /** What the defender believed most at windup start (for the ghost, the replay and the headline). */
  punchTop: Punch;
  punchTopP: number;
  /** Windup was thrown inside a counter window. */
  counter: boolean;
  /** Defender was already committed to a reflex for a different punch (he bit on a feint). */
  wrongWay: boolean;

  evade: Evade;
  reflexPunch: Punch;
  verdict: Verdict;

  chin: number;
  chinCap: number;
  gas: number;
  gasCap: number;
  guardWear: number;
  /** Ticks left in which my next punch is a counter. */
  opening: number;
  /** Ticks since last hit / since last spent gas. */
  sinceHit: number;
  sinceSpent: number;

  /** Buffered input. */
  buf: InputMask;
  bufT: number;
  guardHeld: boolean;

  /** Last two real punches/feints this fighter showed (contexts). 5 = OPEN. */
  last: number;
  last2: number;
  sinceThrow: number;
  /** Last real punches thrown, newest last, max 8. Used by The Count. */
  thrown: Punch[];

  kds: number;
  kdsRound: number;
  invuln: number;

  // stats
  nThrown: number;
  nLanded: number;
  nRead: number;
  nFeints: number;
  nBites: number;
  damage: number;
  bestBits: number;
  roundPts: number;
  /** Judges' card per completed round. */
  card: number[];
  corner: number; // chosen IN.* bit this corner break, 0 = none
}

export interface CountState {
  side: Side;
  /** Ticks since the knockdown. */
  t: number;
  /** Current count 0..10 */
  n: number;
  /** Sequence to remember. */
  seq: Punch[];
  pos: number;
  misses: number;
}

export interface KnockdownRecord {
  tick: number;
  by: Side;
  punch: Punch;
  p: number;
  bits: number;
  top: Punch;
  topP: number;
  counter: boolean;
  /** Winner's preceding punches, oldest first, not including `punch`. */
  setup: Punch[];
}

export type Method = 'KO' | 'TKO' | 'DEC' | 'DRAW';

export interface SimState {
  tick: number;
  phase: Phase;
  /** Ticks spent in the phase. */
  pt: number;
  round: number; // 1-based
  rounds: number;
  roundTicks: number;
  /** Ticks left in the round. */
  clock: number;
  /** Hit-stop: fighters frozen. */
  freeze: number;
  /** -100..100. Positive: red has blue going to the ropes. */
  ground: number;
  f: [FighterState, FighterState];
  count: CountState | null;
  lastKd: KnockdownRecord | null;
  winner: Side | null;
  method: Method | null;
}

export interface FightConfig {
  specs: [FighterSpec, FighterSpec];
  rounds?: number;
  roundTicks?: number;
  /** Gym mode etc. */
  noIntro?: boolean;
}

/** Everything the view, audio and HUD need to react to. `id` is stable across rollback re-simulation. */
export type SimEvent = { id: string; tick: number } & (
  | { k: 'bell'; round: number; start: boolean }
  | { k: 'throw'; side: Side; punch: Punch; p: number; bits: number; verdict: Verdict; reflexed: boolean; counter: boolean }
  | { k: 'feint'; side: Side; punch: Punch; bit: boolean }
  /** Contact resolved. side = attacker. */
  | {
      k: 'hit';
      side: Side;
      punch: Punch;
      result: 'clean' | 'block' | 'crush' | 'guardbreak';
      dmg: number;
      bits: number;
      p: number;
      top: Punch;
      topP: number;
      counter: boolean;
      wrongWay: boolean;
    }
  /** Punch hit air. how: reflex read, or manual evade. side = attacker. */
  | { k: 'miss'; side: Side; punch: Punch; how: 'read' | 'evade' }
  | { k: 'evade'; side: Side; evade: Evade }
  | { k: 'ropes'; side: Side }
  | { k: 'down'; side: Side; kd: KnockdownRecord }
  | { k: 'count'; side: Side; n: number }
  | { k: 'recall'; side: Side; ok: boolean; punch: Punch; pos: number }
  | { k: 'up'; side: Side }
  | { k: 'corner'; round: number }
  | { k: 'cornerPick'; side: Side; pick: number }
  | { k: 'over'; winner: Side | null; method: Method }
);
