import type { Body, Evade, MindSpec, Punch } from './types';

export interface PunchDef { windup: number; recover: number; cost: number; base: number; stop: number }
export const PUNCH: Record<Punch, PunchDef> = {
  0: { windup: 12, recover: 11, cost: 3, base: 4.5, stop: 2 },
  1: { windup: 18, recover: 17, cost: 8, base: 9.5, stop: 4 },
  2: { windup: 20, recover: 18, cost: 8, base: 10.5, stop: 5 },
  3: { windup: 23, recover: 21, cost: 10, base: 12, stop: 6 },
  4: { windup: 19, recover: 16, cost: 7, base: 6, stop: 4 },
};

export type Outcome = 'E' | 'B' | 'H' | 'C'; // evade, block, hit, crush
/** [evade][punch]; index 4 = GUARD */
const SLIP: Outcome[] = ['E', 'E', 'C', 'B', 'H'];
const DUCK: Outcome[] = ['B', 'E', 'E', 'C', 'H'];
const PULL: Outcome[] = ['H', 'C', 'B', 'E', 'E'];
export const DEFENCE: Record<Evade, Outcome[]> = { 0: SLIP, 1: SLIP, 2: DUCK, 3: PULL };
export const GUARD_ROW: Outcome[] = ['B', 'B', 'B', 'H', 'H'];

export const T = {
  evadeDur: 24, evadeFrom: 2, evadeTo: 18,
  feintDur: 7, feintUntil: 0.7, biteDur: 26,
  bufferTicks: 10,
  /** Fraction of recovery after which a different punch may be chained. */
  chainAt: 0.5,
  openRead: 32, openReadJab: 15, openEvade: 42, readPenalty: 10, readPenaltyJab: 3,
  gasRegen: 16 / 60, gasDelay: 26, guardRegen: 6 / 60,
  chinRegen: 2.6 / 60, chinDelay: 150,
  tired: 18,
  ropes: 80,
  cornerMax: 60 * 20, cornerMin: 45,
  countGrace: 105,
  introTicks: 150,
};

/** Damage multiplier from surprise. */
export const surprise = (bits: number): number => 0.28 + 0.125 * bits * bits;
export const MAX_BITS = 5.6;

export const PLAYER_BODY: Body = { power: 1, speed: 1, chin: 1, tank: 1, southpaw: false };
export const PLAYER_MIND: MindSpec = {
  prior: [0.75, 0.45, 0.4, 0.2, 0.25],
  back1: 1.3, back2: 1.1, keep: 0.9, learn: 1, learnFeint: 0.55, readAt: 0.5, halfAt: 0.27,
};
