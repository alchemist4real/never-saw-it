import { IN, type InputMask } from '../sim';
import { sector, type Dir } from './gestures';

const BUTTONS: [number, InputMask][] = [
  [2, IN.JAB], [3, IN.CROSS], [1, IN.HOOK], [5, IN.UPPER], [0, IN.BODY], [7, IN.JAB], [9, IN.READY],
  [14, IN.SLIP_L], [15, IN.SLIP_R], [13, IN.DUCK], [12, IN.PULL],
];
export const STICK_EVADE: Record<Dir, InputMask> = { 0: IN.SLIP_R, 1: IN.PULL, 2: IN.SLIP_L, 3: IN.DUCK };
export const STICK_PUNCH: Record<Dir, InputMask> = { 0: IN.HOOK, 1: IN.UPPER, 2: IN.CROSS, 3: IN.BODY };

/** A stick is a flick: fires on the way out, re-arms on the way home, or when swung clearly to another direction. */
export class Stick {
  private out: -1 | Dir = -1;
  constructor(private map: Record<Dir, InputMask>) {}
  read(x: number, y: number): InputMask {
    const m = Math.hypot(x, y);
    if (m < 0.32) { this.out = -1; return 0; }
    if (m < 0.58) return 0;
    const { dir, margin } = sector(x, y, 0);
    if (dir === this.out || margin < (this.out === -1 ? 4 : 16)) return 0;
    this.out = dir;
    return this.map[dir];
  }
}

export class Pads {
  private was = 0;
  private left = new Stick(STICK_EVADE);
  private right = new Stick(STICK_PUNCH);
  private at = -1;
  guard = false;

  /** New edges since the last poll. Several ticks in one frame poll once. */
  poll(now: number): InputMask {
    if (now - this.at < 3) return 0;
    this.at = now;
    let pad: Gamepad | null = null;
    for (const p of navigator.getGamepads()) if (p && p.connected && p.buttons.length >= 10) { pad = p; break; }
    if (!pad) { this.guard = false; this.was = 0; return 0; }
    let held = 0, edge = 0;
    for (let i = 0; i < BUTTONS.length; i++) {
      const [b, m] = BUTTONS[i];
      if (pad.buttons[b]?.pressed) { held |= 1 << i; if (!(this.was & (1 << i))) edge |= m; }
    }
    this.was = held;
    edge |= this.left.read(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
    edge |= this.right.read(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
    // The analogue trigger closes late and opens later, so a trembling finger cannot feint by accident.
    this.guard = (pad.buttons[6]?.value ?? 0) > (this.guard ? 0.2 : 0.4) || !!pad.buttons[4]?.pressed;
    return edge;
  }
}
