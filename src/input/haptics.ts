import { BODY, type Side, type SimEvent } from '../sim';

const PATTERN = {
  /** my glove meets something */
  touch: 8, land: 18, blind: [28, 24, 60],
  /** something meets me */
  blocked: 10, hurt: 45, crushed: [70, 20, 40],
  read: [10, 30, 10], bite: [8, 22, 8],
  down: [140, 60, 220], count: 14, right: 16, wrong: [50, 30, 50], up: [20, 40, 20, 40, 40], tick: 6,
} satisfies Record<string, number | number[]>;
export type Buzz = keyof typeof PATTERN;

let on = true;
export const setHaptics = (v: boolean): void => { on = v; };

export function buzz(kind: Buzz): void {
  if (!on || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  // Chrome refuses (and logs) before the first touch.
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  navigator.vibrate(PATTERN[kind]);
}

/** One buzz per frame: the most important thing that happened. */
export function buzzEvents(events: SimEvent[], me: Side): void {
  let best: Buzz | null = null, rank = 0;
  for (const e of events) {
    let k: Buzz | null = null, r = 0;
    if (e.k === 'down') { k = 'down'; r = 9; }
    else if (e.k === 'recall' && e.side === me) { k = e.ok ? 'right' : 'wrong'; r = 8; }
    else if (e.k === 'up' && e.side === me) { k = 'up'; r = 8; }
    else if (e.k === 'count') { k = 'count'; r = 3; }
    else if (e.k === 'hit' && e.side === me) { k = e.result === 'block' ? 'touch' : e.bits >= 3.4 ? 'blind' : 'land'; r = e.result === 'block' ? 1 : 5; }
    else if (e.k === 'hit') { k = e.result === 'block' ? 'blocked' : e.result === 'crush' ? 'crushed' : 'hurt'; r = e.result === 'block' ? 2 : e.punch === BODY ? 5 : 6; }
    else if (e.k === 'miss' && e.side !== me) { k = 'read'; r = 4; }
    else if (e.k === 'feint' && e.side === me && e.bit) { k = 'bite'; r = 4; }
    if (k && r > rank) { best = k; rank = r; }
  }
  if (best) buzz(best);
}
