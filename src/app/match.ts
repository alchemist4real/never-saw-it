import type { Brain, Match } from '../contracts';
import { TPS, cloneState, createFight, step, type FightConfig, type InputMask, type Side, type SimEvent, type SimState } from '../sim';

/** A fight simulated entirely on this device. Any side without a person is driven by a Brain. */
export class LocalMatch implements Match {
  prev: SimState;
  cur: SimState;
  private acc = 0;
  /** 1 = real time. The shell lowers it for slow motion. */
  timeScale = 1;
  constructor(cfg: FightConfig, readonly mySide: Side | null, private brains: [Brain | null, Brain | null]) {
    this.cur = createFight(cfg);
    this.prev = cloneState(this.cur);
  }
  advance(dt: number, input: () => InputMask): { alpha: number; events: SimEvent[] } {
    const events: SimEvent[] = [];
    this.acc += Math.min(dt, 0.1) * this.timeScale * TPS;
    while (this.acc >= 1) {
      this.acc -= 1;
      const mine = this.mySide === null ? 0 : input();
      const ask = (i: Side) => this.brains[i]?.think(this.cur, i) ?? (this.mySide === i ? mine : 0);
      const a = ask(0), b = ask(1);
      this.prev = cloneState(this.cur);
      step(this.cur, a, b, events);
    }
    return { alpha: this.acc, events };
  }
  dispose(): void {}
}
