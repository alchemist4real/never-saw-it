import { IN, type InputMask } from '../sim';

/** By physical position (event.code), so AZERTY, QWERTZ and Dvorak hands land on the same punches. */
export const KEYS: Record<string, InputMask> = {
  KeyJ: IN.JAB, KeyK: IN.CROSS, KeyL: IN.HOOK, KeyI: IN.UPPER, KeyM: IN.BODY, Comma: IN.BODY,
  KeyA: IN.SLIP_L, KeyD: IN.SLIP_R, KeyS: IN.DUCK, KeyW: IN.PULL,
  // Arrows to move the head, left hand to punch.
  ArrowLeft: IN.SLIP_L, ArrowRight: IN.SLIP_R, ArrowDown: IN.DUCK, ArrowUp: IN.PULL,
  KeyZ: IN.JAB, KeyX: IN.CROSS, KeyC: IN.HOOK, KeyF: IN.UPPER, KeyV: IN.BODY,
  Numpad5: IN.JAB, Numpad4: IN.CROSS, Numpad6: IN.HOOK, Numpad8: IN.UPPER, Numpad2: IN.BODY,
  Space: IN.GUARD, Numpad0: IN.GUARD,
  Digit1: IN.WATER, Digit2: IN.CUTMAN, Digit3: IN.BURN, Digit4: IN.STUDY,
  Enter: IN.READY,
};
