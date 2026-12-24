import { IN, Phase, cloneState, step, type InputMask, type Side, type SimEvent, type SimState } from '../sim';
import { INPUT_BITS, MAX_HISTORY, hashOf } from './codec';

/** Frames we dare to guess before standing still and waiting for him. */
export const MAX_PREDICT = 10;
export const CHECK_EVERY = 30;
const RING = 64;
const HIST = 512;
const EDGES = INPUT_BITS & ~IN.GUARD;

/**
 * When may an event leave the simulation?
 *
 * Frames are simulated on a guess about the other man and simulated again when the truth arrives, so an event can
 * appear, disappear, or appear late. Ids are stable (tick:kind:side), each id leaves at most once, and:
 *
 *  now       throw, feint, evade, ropes, recall, cornerPick. The motion is already on screen and most are the direct answer
 *            to a button. We never guess his button presses, so these are nearly always true. If a correction
 *            erases one, a whoosh was heard and nothing more.
 *  settled   hit, miss. A thud that did not happen is a lie, but a thud 100 ms late is worse. It leaves when its
 *            frame is confirmed or once it has survived SETTLE frames of corrections. The hit-stop is state, not an
 *            event, so the picture never waits.
 *  confirmed down, count, up, bell, corner, over. These change screens, scores and careers. They leave only when both
 *            inputs for the frame are known and nothing can take them back.
 */
const SETTLE = 4;
const NOW = new Set<SimEvent['k']>(['throw', 'feint', 'evade', 'ropes', 'recall', 'cornerPick']);
const SETTLED = new Set<SimEvent['k']>(['hit', 'miss']);

/** The GGPO part, with no idea that networks exist. Frame n is the step from tick n to n + 1. */
export class Rollback {
  cur: SimState;
  prev: SimState;
  delay = 2;
  /** Next frame for which we have no input, ours and his. */
  mineHead = 0;
  theirHead = 0;
  readonly hashes = new Map<number, number>();
  /** Latest confirmed checkpoint frame. */
  checked = 0;
  stats = { rollbacks: 0, resimulated: 0, deepest: 0 };

  private ring: SimState[] = new Array(RING);
  private evs: SimEvent[][] = Array.from({ length: RING }, () => []);
  private mine = new Uint16Array(HIST);
  private theirs = new Uint16Array(HIST);
  private guess = new Uint16Array(HIST);
  private firstBad = Infinity;
  private carry = 0;
  private flushed = 0;
  private emitted = new Map<string, number>();

  constructor(start: SimState, private side: Side) {
    this.cur = start;
    this.prev = cloneState(start);
  }

  get frame(): number { return this.cur.tick; }
  /** Frames below this can never change again. */
  get confirmed(): number { return Math.min(this.theirHead, this.frame); }
  get canStep(): boolean { return this.frame - this.theirHead < MAX_PREDICT; }

  /** One new frame. `sample` is called exactly once. */
  tick(sample: () => InputMask): void {
    const at = this.frame + this.delay, m = (sample() & INPUT_BITS) | this.carry;
    // The delay just shrank: this slot is already on the wire. Keep the presses for the next one.
    if (this.mineHead > at) this.carry = m & EDGES;
    else {
      while (this.mineHead < at) this.pushMine(this.mineHead ? this.mine[(this.mineHead - 1) % HIST] & IN.GUARD : 0);
      this.pushMine(m);
      this.carry = 0;
    }
    this.simulate();
  }
  private pushMine(m: number) { this.mine[this.mineHead++ % HIST] = m; }

  private simulate() {
    const f = this.frame, i = f % HIST;
    const his = f < this.theirHead ? this.theirs[i] : this.theirHead ? this.theirs[(this.theirHead - 1) % HIST] & IN.GUARD : 0;
    this.guess[i] = his;
    this.prev = this.ring[f % RING] = cloneState(this.cur);
    const out: SimEvent[] = (this.evs[f % RING] = []);
    if (this.side === 0) step(this.cur, this.mine[i], his, out);
    else step(this.cur, his, this.mine[i], out);
  }

  /** His inputs, as he sent them. First word wins; gaps and nonsense are ignored. */
  receive(start: number, inputs: number[]): void {
    if (start > this.theirHead) return;
    for (let k = this.theirHead - start; k < inputs.length; k++) {
      const f = this.theirHead;
      if (f >= this.frame + MAX_HISTORY) return;
      const v = inputs[k] & INPUT_BITS;
      this.theirs[f % HIST] = v;
      if (f < this.frame && this.guess[f % HIST] !== v && f < this.firstBad) this.firstBad = f;
      this.theirHead++;
    }
  }

  /** Our inputs he has not acknowledged. */
  unacked(ack: number): number[] {
    const out: number[] = [];
    for (let f = ack; f < this.mineHead && out.length < MAX_HISTORY; f++) out.push(this.mine[f % HIST]);
    return out;
  }

  /** Rewrite the recent past if we guessed wrong, then take fingerprints of what became certain. */
  settle(): void {
    if (this.firstBad < this.frame) {
      const now = this.frame, from = this.firstBad;
      this.rewind(this.ring[from % RING], now);
      this.stats.rollbacks++; this.stats.resimulated += now - from;
      this.stats.deepest = Math.max(this.stats.deepest, now - from);
    }
    this.firstBad = Infinity;
    for (let c = this.checked + CHECK_EVERY; c <= this.confirmed; c += CHECK_EVERY) {
      const s = c === this.frame ? this.cur : this.ring[c % RING];
      this.checked = c;
      if (s?.tick !== c) continue;
      this.hashes.set(c, hashOf(s));
      this.hashes.delete(c - CHECK_EVERY * 20);
    }
  }
  private rewind(to: SimState, now: number) {
    this.cur = cloneState(to);
    this.prev = to;
    while (this.frame < now) this.simulate();
  }

  /** Newest state both sides must agree on. */
  snapshot(): SimState { const c = this.confirmed; return c === this.frame ? this.cur : this.ring[c % RING]; }

  /** Could a snapshot of this frame be replayed up to now? */
  reaches(frame: number): boolean { return frame > this.frame - RING + 4 && frame <= this.mineHead && frame <= this.frame + MAX_HISTORY; }

  /** Throw our past away and take his. */
  adopt(s: SimState): void {
    const now = Math.max(this.frame, s.tick);
    // Whatever we were sure of before the snapshot still happened on this screen.
    this.collectInto(this.pending, s.tick);
    // His record may already be past a final bell that never rang in ours.
    if (s.phase === Phase.OVER && s.method && !this.rang) { this.rang = true; this.pending.push({ id: `${s.tick}:over:-1`, tick: s.tick, k: 'over', winner: s.winner, method: s.method }); }
    this.flushed = Math.max(this.flushed, s.tick);
    this.theirHead = Math.max(this.theirHead, s.tick);
    this.rewind(s, now);
    this.firstBad = Infinity;
    this.hashes.clear();
    this.checked = s.tick - (s.tick % CHECK_EVERY);
  }
  private pending: SimEvent[] = [];
  private rang = false;

  /** Events that may be shown now, oldest first. See the policy above. `force`: the fight was stopped, nothing more will arrive. */
  collect(force = false): SimEvent[] {
    const out = this.pending; this.pending = [];
    this.collectInto(out, force ? this.frame : this.confirmed);
    return out;
  }
  private collectInto(out: SimEvent[], sure: number) {
    const from = Math.max(this.flushed, this.frame - RING + 1);
    for (let f = from; f < this.frame; f++) {
      for (const e of this.evs[f % RING]) {
        if (this.emitted.has(e.id)) continue;
        if (f < sure || NOW.has(e.k) || (SETTLED.has(e.k) && this.frame - f > SETTLE)) {
          this.emitted.set(e.id, f);
          if (e.k === 'over') { if (this.rang) continue; this.rang = true; }
          out.push(e);
        }
      }
    }
    this.flushed = Math.max(this.flushed, Math.min(sure, this.frame));
    if (this.emitted.size > 64) for (const [id, f] of this.emitted) if (f < this.flushed - RING) this.emitted.delete(id);
  }
}
