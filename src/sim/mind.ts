import { OPEN, PUNCHES, type FighterState, type Mind, type MindSpec, type Punch } from './types';

/** log2 for x in (0, 1], built only from + - * / so every engine agrees to the last bit. */
export function log2(x: number): number {
  let e = 0;
  while (x < 1) { x *= 2; e--; }
  while (x >= 2) { x /= 2; e++; }
  const y = (x - 1) / (x + 1);
  const z = y * y;
  const ln = 2 * y * (1 + z * (1 / 3 + z * (1 / 5 + z * (1 / 7 + z * (1 / 9 + z * (1 / 11 + z / 13))))));
  return e + ln * 1.4426950408889634;
}

export const makeMind = (spec: MindSpec): Mind => ({
  spec: { ...spec, prior: [...spec.prior] },
  c0: new Array(5).fill(0),
  c1: new Array(30).fill(0),
  c2: new Array(180).fill(0),
});

/** A pause this long and the next punch reads as an opener. */
export const OPENER_AFTER = 48;

/** Context (what he showed two ago, what he showed last), as the reader perceives it. */
export function contextOf(f: FighterState): [number, number] {
  return f.sinceThrow > OPENER_AFTER ? [OPEN, OPEN] : [f.last2, f.last];
}

/** Full distribution over the next punch. Interpolated back-off: order 2 -> 1 -> 0 -> prior. */
export function believe(m: Mind, last2: number, last: number, out: number[] = [0, 0, 0, 0, 0]): number[] {
  const { prior, back1, back2 } = m.spec;
  let n0 = 0, n1 = 0, n2 = 0, np = 0;
  const r1 = last * 5, r2 = (last2 * 6 + last) * 5;
  for (let i = 0; i < 5; i++) { n0 += m.c0[i]; np += prior[i]; n1 += m.c1[r1 + i]; n2 += m.c2[r2 + i]; }
  for (let i = 0; i < 5; i++) {
    const p0 = (m.c0[i] + prior[i]) / (n0 + np);
    const p1 = (m.c1[r1 + i] + back1 * p0) / (n1 + back1);
    out[i] = (m.c2[r2 + i] + back2 * p1) / (n2 + back2);
  }
  return out;
}

export function observe(m: Mind, last2: number, last: number, x: Punch, w: number): void {
  const k = m.spec.keep;
  const r1 = last * 5, r2 = (last2 * 6 + last) * 5;
  for (let i = 0; i < 5; i++) { m.c0[i] *= k; m.c1[r1 + i] *= k; m.c2[r2 + i] *= k; }
  m.c0[x] += w; m.c1[r1 + x] += w; m.c2[r2 + x] += w;
}

export function fade(m: Mind, by: number): void {
  for (let i = 0; i < 5; i++) m.c0[i] *= by;
  for (let i = 0; i < 30; i++) m.c1[i] *= by;
  for (let i = 0; i < 180; i++) m.c2[i] *= by;
}

export function topOf(p: number[]): Punch {
  let b: Punch = 0;
  for (const i of PUNCHES) if (p[i] > p[b]) b = i;
  return b;
}

/** What `reader` currently believes `target` will throw next. */
export const beliefAbout = (reader: FighterState, target: FighterState, out?: number[]): number[] => {
  const [a, b] = contextOf(target);
  return believe(reader.mind, a, b, out);
};
