import type { InputMask } from '../sim';

/** One pair of hands per device, so one small hub: the HUD listens here to put ink under the thumb and to pick its hints. */
export type Device = 'keyboard' | 'touch' | 'gamepad';
export interface Echo { bit: InputMask; x0: number; y0: number; x: number; y: number }

const subs = new Set<(e: Echo) => void>();
export const hands = {
  device: (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'touch' : 'keyboard') as Device,
  /** The gym is showing one gesture at a time: the HUD keeps its own hints to itself. */
  coached: false,
  onEcho(cb: (e: Echo) => void): () => void { subs.add(cb); return () => { subs.delete(cb); }; },
  echo(e: Echo): void { for (const s of subs) s(e); },
};
