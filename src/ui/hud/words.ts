import { IN, Phase, isTired, onRopes, type Punch, type Side, type SimEvent, type SimState } from '../../sim';
import { foe } from '../kit/foe';

/** Ringside copy. Short, because it is read between two punches. */
export const SHORT: Record<Punch, string> = { 0: 'JAB', 1: 'CROSS', 2: 'HOOK', 3: 'UPPERCUT', 4: 'BODY' };
const A: Record<Punch, string> = { 0: 'the jab', 1: 'the cross', 2: 'the hook', 3: 'the uppercut', 4: 'the body shot' };
export const pct = (p: number) => `${Math.round(p * 100)}%`;
export const ORD = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

export const surname = (name: string): string => {
  const w = name.trim().split(/\s+/);
  return Array.from((w[w.length - 1] || 'YOU').toUpperCase()).slice(0, 12).join('');
};

/** `big` crosses the whole screen. `rank` decides who speaks when two things happen in one frame. */
export interface Call { word: string; line?: string; big?: boolean; rank: number; tear?: boolean; ms?: number }

export function callFor(e: SimEvent, me: Side, s: SimState): Call | null {
  const c = lineFor(e, me, s);
  return c && { ...c, word: foe(c.word), line: c.line && foe(c.line) };
}

function lineFor(e: SimEvent, me: Side, s: SimState): Call | null {
  if (e.k === 'hit' && e.side === me) {
    if (e.result === 'block') return { word: 'HE HALF KNEW', rank: 2 };
    const wrong = e.top !== e.punch && e.topP > e.p;
    const line = wrong ? `He was ${pct(e.topP)} sure of ${A[e.top]}.` : undefined;
    if (e.bits >= 4.3) return { word: 'NEVER SAW IT', line, big: true, rank: 9, tear: wrong, ms: 1150 };
    if (e.wrongWay) return { word: 'HE BOUGHT IT', line: 'He moved for the other one.', rank: 7, tear: wrong };
    if (e.counter) return { word: 'COUNTERED', rank: 6, tear: wrong };
    if (e.result === 'crush') return { word: 'WALKED INTO IT', rank: 6, tear: wrong };
    if (e.bits >= 3.2) return { word: 'SAW IT LATE', line, rank: 5, tear: wrong };
    if (e.bits >= 1.8) return { word: 'HALF SAW IT', rank: 3, tear: wrong && e.topP > 0.34 };
    return null;
  }
  if (e.k === 'hit') {
    if (e.result === 'guardbreak') return { word: 'GUARD GONE', rank: 7 };
    if (e.result === 'block') return null;
    if (e.wrongWay) return { word: 'YOU BIT', rank: 7 };
    if (e.result === 'crush') return { word: 'WRONG WAY', rank: 7 };
    if (e.counter) return { word: 'HE COUNTERED', rank: 6 };
    if (e.bits >= 4.3) return { word: 'YOU NEVER SAW IT', rank: 8 };
    return null;
  }
  if (e.k === 'miss' && e.side === me) return e.how === 'read' ? { word: 'HE KNEW', rank: 6 } : { word: 'HE MOVED', rank: 4 };
  if (e.k === 'miss') return { word: e.how === 'read' ? 'YOU KNEW' : 'NOT THERE', line: s.f[me].opening > 12 ? 'Now. Hit him.' : undefined, rank: 6 };
  if (e.k === 'feint' && e.side === me) return e.bit ? { word: 'HE BIT', line: 'Now the real one.', rank: 5 } : null;
  if (e.k === 'feint') return e.bit ? { word: 'YOU BIT', rank: 5 } : null;
  if (e.k === 'bell' && e.start) return { word: e.round === s.rounds && s.rounds > 1 ? 'LAST ROUND' : `ROUND ${ORD[e.round]?.toUpperCase() ?? e.round}`, big: true, rank: 8, ms: 1200 };
  if (e.k === 'bell') return { word: 'BELL', big: true, rank: 8, ms: 1200 };
  if (e.k === 'up') return e.side === me ? null : { word: 'HE GOT UP', rank: 6 };
  return null;
}

/** The dry line under each name. */
export function condition(s: SimState, side: Side, mine: boolean): string {
  const f = s.f[side];
  if (s.phase === Phase.COUNT && s.count?.side === side) return 'down';
  if (s.phase === Phase.OVER && f.chin <= 0) return 'out';
  if (onRopes(s, side)) return mine ? 'on the ropes, no room to pull' : 'on the ropes';
  if (f.chin < 28) return mine ? 'hold on' : 'one more';
  if (isTired(f)) return 'blowing';
  if (f.chin < 52) return 'legs are going';
  if (f.kdsRound > 0) return f.kdsRound === 1 ? 'down once' : 'down twice';
  if (f.gasCap < 72) return 'body is gone';
  if (f.chin < 78) return mine ? 'you felt that' : 'felt that';
  return 'fresh';
}

/** What the thumb, the key and the pad call each punch and each defence. */
export const HANDS = {
  punch: [
    { bit: IN.UPPER, word: 'UPPERCUT', at: 'up', key: 'I', pad: 'RB' },
    { bit: IN.CROSS, word: 'CROSS', at: 'left', key: 'K', pad: 'Y' },
    { bit: IN.JAB, word: 'JAB', at: 'mid', key: 'J', pad: 'X' },
    { bit: IN.HOOK, word: 'HOOK', at: 'right', key: 'L', pad: 'B' },
    { bit: IN.BODY, word: 'BODY', at: 'down', key: 'M', pad: 'A' },
  ],
  guard: [
    { bit: IN.PULL, word: 'PULL', at: 'up', key: 'W', pad: 'LS' },
    { bit: IN.SLIP_L, word: 'SLIP', at: 'left', key: 'A', pad: 'LS' },
    { bit: IN.GUARD, word: 'GUARD', at: 'mid', key: 'SPACE', pad: 'LT' },
    { bit: IN.SLIP_R, word: 'SLIP', at: 'right', key: 'D', pad: 'LS' },
    { bit: IN.DUCK, word: 'DUCK', at: 'down', key: 'S', pad: 'LS' },
  ],
} as const;

