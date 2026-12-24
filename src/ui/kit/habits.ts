import type { ShadowData } from '../../contracts';
import { OPEN } from '../../sim';

const NOUN = ['jab', 'cross', 'hook', 'uppercut', 'body shot'];
const PLURAL = ['jabs', 'crosses', 'hooks', 'uppercuts', 'body shots'];
const DO = ['jab', 'throw the cross', 'hook', 'throw the uppercut', 'go to the body'];
const DEF = ['', 'slip left', 'slip right', 'duck', 'pull back', 'cover up'];
const often = (p: number) => (p > 0.88 ? 'Every time.' : p > 0.7 ? `${Math.round(p * 10)} times in ten.` : p > 0.5 ? 'More often than not.' : 'It is your favourite.');

export interface Habit { text: string; rate: string; strength: number }

/** The sentences a cornerman would write about you, strongest first. Built only from what was counted. */
export function habits(d: ShadowData): Habit[] {
  const out: Habit[] = [];
  for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) {
    const row = d.c2.slice((a * 6 + b) * 5, (a * 6 + b) * 5 + 5), n = row.reduce((x, y) => x + y, 0);
    if (n < 5) continue;
    const top = row.indexOf(Math.max(...row)), p = row[top] / n;
    if (p < 0.42) continue;
    const when = b === OPEN ? (a === OPEN ? 'You start with' : '') : a === OPEN ? `After one ${NOUN[b]}` : a === b ? `After two ${PLURAL[a]}` : `After ${NOUN[a]}, ${NOUN[b]}`;
    if (!when) continue;
    out.push({ text: b === OPEN ? `You start with the ${NOUN[top]}.` : `${when} you ${DO[top]}.`, rate: often(p), strength: p * Math.log2(n + 1) });
  }
  out.sort((x, y) => y.strength - x.strength);
  // One sentence about hands is a pattern, six are a spreadsheet.
  const kept = out.slice(0, 3);
  let best: Habit | null = null;
  for (let i = 0; i < 5; i++) {
    const row = d.def.slice(i * 6, i * 6 + 6), n = row.reduce((x, y) => x + y, 0);
    if (n < 5) continue;
    let k = 1; for (let j = 2; j < 6; j++) if (row[j] > row[k]) k = j;
    const p = row[k] / n, s = p * Math.log2(n + 1);
    if (p > 0.34 && (!best || s > best.strength)) best = { text: `When the ${NOUN[i]} comes you ${DEF[k]}.`, rate: often(p), strength: s };
  }
  if (best) kept.push(best);
  if (d.fights > 1) kept.push(d.feint < 0.06 ? { text: 'You almost never feint.', rate: 'They noticed.', strength: 0 } : { text: `You feint one punch in ${Math.max(2, Math.round(1 / d.feint))}.`, rate: 'Good.', strength: 0 });
  return kept;
}
