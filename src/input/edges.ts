import { IN, type InputMask } from '../sim';

const DEFENCE = IN.SLIP_L | IN.SLIP_R | IN.DUCK | IN.PULL;
const PUNCHES = IN.JAB | IN.CROSS | IN.HOOK | IN.UPPER | IN.BODY;

/**
 * What the sim eats: one mask per tick. Edges queue up and leave one per tick, in the order the
 * hands made them, so two flicks inside one slow frame are two punches and not a coin toss.
 */
export class Edges {
  private q: { m: InputMask; t: number }[] = [];
  private injected: InputMask = 0;
  private level = new Set<string>();
  /** Guard went up since the last sample, even if it is down again. */
  private rose = false;
  /** ...and it had been let go first: the sim must see the gap to see the edge. */
  private gap = false;
  private regrip = false;

  push(m: InputMask, t: number): void {
    this.q.push({ m, t });
    if (this.q.length > 4) this.q.shift();
  }
  inject(m: InputMask): void { this.injected |= m; }

  /** Guard can be held by several things at once (key, thumb, trigger). */
  guard(who: string, on: boolean): void {
    if (on === this.level.has(who)) return;
    if (on) {
      if (this.level.size === 0) { this.rose = true; if (this.gap) this.regrip = true; }
      this.level.add(who);
    } else {
      this.level.delete(who);
      if (this.level.size === 0) this.gap = true;
    }
  }

  take(now: number): InputMask {
    let m = this.injected;
    this.injected = 0;
    while (this.q.length && now - this.q[0].t > 400) this.q.shift();
    const e = this.q.shift();
    if (e) {
      m |= e.m;
      // A slip and a punch together (keyboard chords, sticks): the sim would drop the punch. Let it follow a tick later.
      if ((e.m & DEFENCE) && (e.m & PUNCHES)) { m &= ~PUNCHES; this.q.unshift({ m: e.m & PUNCHES, t: e.t }); }
    }
    if (this.regrip) this.regrip = false; // this tick is the gap
    else {
      if (this.level.size > 0 || this.rose) m |= IN.GUARD;
      this.rose = false;
    }
    this.gap = false;
    return m;
  }

  clear(): void {
    this.q.length = 0; this.injected = 0; this.level.clear(); this.rose = this.gap = this.regrip = false;
  }
}
