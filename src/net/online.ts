import type { NetProfile, NetStatus, OnlineMatch } from '../contracts';
import { Phase, TPS, cloneState, createFight, type InputMask, type Side, type SimEvent, type SimState } from '../sim';
import { encodePacket, fightConfig, packState, unpackState, type Control, type Packet } from './codec';
import { MAX_PREDICT, Rollback } from './rollback';
import { now, type Session, type SessionClient } from './session';

const MS = 1000 / TPS;
/** If nobody calls advance() for this long (hidden tab, loading, replay) the match keeps its own time. */
const ORPHAN_AFTER = 250;
const LOAD_LIMIT = 90_000;
const MAX_RESYNCS = 8;
/** How long a rematch offer stands, and how long a finished fight nobody disposed keeps the line open. */
const ANSWER_LIMIT = 60_000, LINGER_LIMIT = 240_000;

/** Input delay in frames. 2 to 3 is home; more only when the line is so long that prediction alone would stall. */
export const delayFor = (rtt: number, wobble = 0): number => {
  if (rtt < 90 && wobble < 30) return 2;
  return Math.min(7, Math.max(3, Math.ceil((rtt / 2 + wobble) / MS) + 2 - MAX_PREDICT));
};

export interface NetStats { frame: number; confirmed: number; rollbacks: number; resimulated: number; deepest: number; stalledMs: number; resyncs: number; delay: number; rtt: number; kind: string; checkFrame: number; checkHash: number }

export class NetMatch implements OnlineMatch, SessionClient {
  readonly mySide: Side;
  readonly remote: NetProfile;
  rtt = 0;
  private jitter = 0;
  private rb: Rollback;
  private acc = 0;
  private rate = 1;
  private status: NetStatus = 'found';
  private detail: string | undefined;
  private subs = new Set<(s: NetStatus, detail?: string) => void>();
  private queue: SimEvent[] = [];
  /** Set once the fight is stopped by something other than the rules. */
  private stopped = false;
  private finished = false;
  private finishedAt = 0;
  private askedAt = 0;

  private ready = false;
  private theyReady = false;
  private running = false;
  private born = now();
  private lastRun = 0;
  private calledAt = 0;

  private lastSent = -1e9;
  private ack = 0;
  private hisStamp = 0;
  private hisStampAt = 0;
  private myLead = 0;
  private hisLead = 0;
  private stalled = 0;

  private epoch = 0;
  private hisEpoch = 0;
  private hisCheck: { frame: number; hash: number } | null = null;
  private mismatch = false;
  private lastSync = -1e9;
  private resyncs = 0;

  private wantAgain = false;
  private theyWantAgain = false;
  private lastAgain = -1e9;
  private handed = false;
  private again: Promise<OnlineMatch | null> | null = null;
  private resolveAgain: ((m: OnlineMatch | null) => void) | null = null;

  constructor(private session: Session, private game = 0) {
    // Corners swap on every rematch.
    const red = session.bond.red === (game % 2 === 0);
    this.mySide = red ? 0 : 1;
    this.remote = session.bond.remote;
    const { me, remote } = session.bond;
    this.rb = new Rollback(createFight(red ? fightConfig(me, remote) : fightConfig(remote, me)), this.mySide);
    session.client = this;
  }

  get prev(): SimState { return this.rb.prev; }
  get cur(): SimState { return this.rb.cur; }
  get stats(): NetStats {
    return {
      ...this.rb.stats, frame: this.rb.frame, confirmed: this.rb.confirmed, stalledMs: Math.round(this.stalled), resyncs: this.resyncs,
      delay: this.rb.delay, rtt: Math.round(this.rtt), kind: this.session.kind, checkFrame: this.rb.checked, checkHash: this.rb.hashes.get(this.rb.checked) ?? 0,
    };
  }
  /** Fingerprint of a confirmed checkpoint, if we still remember it. */
  hashAt(frame: number): number | undefined { return this.rb.hashes.get(frame); }

  /* ---------- time ---------- */

  advance(dt: number, input: () => InputMask): { alpha: number; events: SimEvent[] } {
    const t = now();
    this.calledAt = t;
    this.ready = true;
    // The shell clamps dt after a hitch; the other man's clock did not stop, so ours may not either.
    const gap = this.lastRun ? (t - this.lastRun) / 1000 : 0;
    this.run(gap > dt + 0.03 ? gap : dt, input);
    const events = this.queue; this.queue = [];
    return { alpha: Math.min(1, this.acc), events };
  }

  private run(dt: number, input: () => InputMask) {
    const t = now();
    this.lastRun = t;
    if (this.stopped) { this.acc = 1; return; }
    if (!this.running) {
      if (this.ready && this.theyReady) { this.running = true; this.say('playing'); }
      else { this.acc = 0; this.transmit(false); return; }
    }
    this.pace();
    this.rb.settle();
    this.acc = Math.min(this.acc + dt * TPS * this.rate, 40);
    let pressed = false;
    while (this.acc >= 1) {
      if (!this.rb.canStep) { this.stalled += (this.acc - 1) * MS; this.acc = 1; break; }
      this.acc -= 1;
      this.rb.tick(() => { const m = input(); if (m) pressed = true; return m; });
      this.rb.settle();
    }
    this.gather(this.rb.collect());
    this.transmit(pressed);
  }

  private gather(ev: SimEvent[]) {
    for (const e of ev) {
      if (e.k === 'over') { this.finished = true; this.finishedAt = now(); }
      this.queue.push(e);
    }
    // Nobody was looking. Do not greet them with a minute of thuds; keep what changes the screen.
    if (this.queue.length > 24) {
      const old = this.rb.frame - 30;
      this.queue = this.queue.filter((e) => e.tick > old || e.k === 'over' || e.k === 'corner' || e.k === 'bell' || e.k === 'down' || e.k === 'up');
    }
  }

  /** The side that is ahead waits for the other, a few percent at a time, so nobody sees it. */
  private pace() {
    this.rb.delay = this.wantDelay();
    const ahead = (this.myLead - this.hisLead) / 2;
    this.rate = ahead > 0.6 ? 1 - Math.min(0.08, (ahead - 0.6) * 0.02)
      : ahead < -6 ? 1.5
      : ahead < -0.6 ? 1 + Math.min(0.03, (-ahead - 0.6) * 0.01) : 1;
  }
  private wantDelay(): number {
    // What prediction has to cover: half the round trip, its jitter, and the time a routine packet waits for its turn.
    const w = this.jitter * 0.6 + this.session.sendEvery - 15, d = delayFor(this.rtt, w), have = this.rb.delay;
    // Coming down needs clear air, or it would flap with every wobble of the line.
    return d >= have ? d : delayFor(this.rtt * 1.25 + 8, w * 1.25 + 4) < have ? d : have;
  }

  /* ---------- wire ---------- */

  private transmit(urgent: boolean) {
    const t = now(), since = t - this.lastSent, every = this.session.sendEvery;
    // On a slow-lane link only a press is worth a packet of its own.
    if (since < (urgent ? Math.min(every, 14) : every) - 2) return;
    this.lastSent = t;
    this.session.send(this.packet());
    if (this.mySide === 0) this.offerSync(t);
  }
  private packet(): Uint8Array {
    const t = now(), rb = this.rb;
    return encodePacket({
      game: this.game & 255, epoch: this.epoch, ready: this.ready, frame: rb.frame, ack: rb.theirHead,
      start: this.ack, inputs: rb.unacked(this.ack),
      stamp: Math.floor(t) >>> 0, echo: this.hisStamp, hold: this.hisStamp ? Math.floor(t - this.hisStampAt) : 0,
      lead: this.myLead, checkFrame: rb.hashes.has(rb.checked) ? rb.checked : 0, checkHash: rb.hashes.get(rb.checked) ?? 0,
    });
  }

  onPacket(p: Packet): void {
    if (p.game === ((this.game + 1) & 255) && this.finished) { this.theyWantAgain = true; this.tryAgain(); return; }
    if (p.game !== (this.game & 255) || this.stopped) return;
    const t = now(), rb = this.rb;
    if (p.ready) this.theyReady = true;
    if (p.stamp) { this.hisStamp = p.stamp; this.hisStampAt = t; }
    if (p.echo) {
      const r = t - p.echo - p.hold;
      if (r >= -2 && r < 5000 && this.rtt) this.jitter += (Math.abs(r - this.rtt) - this.jitter) * 0.05;
      if (r >= -2 && r < 5000) this.rtt = this.rtt ? this.rtt + (Math.max(1, r) - this.rtt) * 0.1 : Math.max(1, r);
    }
    if (p.ack <= rb.mineHead && p.ack > this.ack) this.ack = p.ack;
    if (this.running) {
      const lead = rb.frame - (p.frame + this.rtt / 2 / MS);
      if (Math.abs(lead) < 600) this.myLead += (lead - this.myLead) * 0.08;
      if (Math.abs(p.lead) < 600) this.hisLead = p.lead;
    }
    rb.receive(p.start, p.inputs);
    this.hisEpoch = p.epoch;
    if (p.checkFrame && p.epoch === this.epoch) this.hisCheck = { frame: p.checkFrame, hash: p.checkHash };
    this.compare();
  }

  /* ---------- are we watching the same fight ---------- */

  private compare() {
    const c = this.hisCheck;
    if (!c || this.mismatch) return;
    const mine = this.rb.hashes.get(c.frame);
    if (mine === undefined) return;
    this.hisCheck = null;
    if (mine === c.hash) return;
    this.mismatch = true;
    this.badFrame = c.frame; this.badHash = mine;
    if (this.mySide === 0) { this.epoch = (this.epoch + 1) & 255; this.lastSync = -1e9; this.countResync(); }
  }
  private badFrame = 0;
  private badHash = 0;

  private countResync() {
    if (++this.resyncs > MAX_RESYNCS) this.stop(null, 'error', 'The two of you are not seeing the same fight.', 'desync');
  }

  /** Red's version is the official one. Offered until blue's packets carry the new epoch. */
  private offerSync(t: number) {
    if (!this.mismatch) return;
    if (this.hisEpoch === this.epoch) { this.mismatch = false; return; }
    if (t - this.lastSync < Math.max(200, this.rtt * 1.2)) return;
    this.lastSync = t;
    const s = this.rb.snapshot();
    this.session.control({ t: 'sync', game: this.game, epoch: this.epoch, frame: s.tick, check: this.badFrame, hash: this.badHash, state: packState(s) });
  }

  private onSync(m: Extract<Control, { t: 'sync' }>) {
    if (this.mySide !== 1 || m.game !== this.game || m.epoch !== ((this.epoch + 1) & 255) || this.stopped) return;
    // Red may not rewrite a fight we agree about: he must name a frame where our own record differs from his.
    const mine = this.rb.hashes.get(m.check);
    if (!this.mismatch && (mine === undefined || mine === m.hash)) return;
    if (!this.rb.reaches(m.frame)) return;
    const s = unpackState(m.state, this.rb.cur, m.frame);
    if (!s) return;
    this.rb.adopt(s);
    this.epoch = m.epoch;
    this.mismatch = false; this.hisCheck = null;
    this.countResync();
  }

  /* ---------- session ---------- */

  onControl(m: Control): void {
    if (m.t === 'sync') this.onSync(m);
    else if (m.t === 'again' && m.game === this.game + 1) {
      if (!this.theyWantAgain) { this.theyWantAgain = true; if (!this.wantAgain) this.say('waiting', 'They want it again.'); }
      this.tryAgain();
    } else if (m.t === 'bye') {
      this.session.end();
      if (this.finished || this.stopped) this.gone('They left.');
      else if (m.why === 'walkover') this.walkover(false, 'You dropped. They get the walkover.');
      else this.walkover(true, 'They walked out. It is yours.');
    }
  }

  onTick(): void {
    const t = now();
    if (this.finished && !this.handed && t - Math.max(this.finishedAt, this.askedAt) > (this.wantAgain ? ANSWER_LIMIT : LINGER_LIMIT)) { this.session.bye('left'); this.gone('No answer.'); return; }
    if (this.wantAgain && !this.handed && t - this.lastAgain > 400) { this.lastAgain = t; this.session.control({ t: 'again', game: this.game + 1 }); }
    if (this.running && !this.stopped && t - this.calledAt > ORPHAN_AFTER) {
      this.run(Math.min(1, (t - this.lastRun) / 1000), () => 0);
    } else {
      if (!this.running && t - this.born > LOAD_LIMIT) { this.session.bye('left'); this.walkover(true, 'They never came out of the dressing room.'); return; }
      this.transmit(false);
    }
  }

  onSilence(silent: boolean): void {
    if (this.stopped || this.finished) return;
    if (silent) this.say('reconnecting', 'Lost them. Holding the ring.');
    else this.say(this.running ? 'playing' : 'found');
  }

  onDead(mine: boolean): void {
    if (this.finished || this.stopped) return this.gone('They left.');
    if (mine) this.walkover(false, 'You dropped. They get the walkover.');
    else this.walkover(true, 'They dropped. You win by walkover.');
  }

  /** He left after the result was in. That is only news to somebody who asked for another; anyone else is still watching the replay. */
  private gone(detail: string) { this.resolveAgain?.(null); this.resolveAgain = null; if (this.wantAgain && !this.handed) this.say('lost', detail); }
  private walkover(iWin: boolean, detail: string) { this.stop(iWin ? this.mySide : ((1 - this.mySide) as Side), 'lost', detail, 'walkover'); }

  /** End it from outside the rules. The state says OVER so that everything downstream reaches its result screen. */
  private stop(winner: Side | null, status: NetStatus, detail: string, why: string) {
    if (this.stopped) return;
    this.rb.settle();
    // He may have seen the final bell a few frames before us. Play out what is already on record before awarding anything.
    while (this.rb.frame < this.rb.theirHead && this.rb.cur.phase !== Phase.OVER) { this.rb.tick(() => 0); this.rb.settle(); }
    if (this.rb.cur.phase === Phase.OVER) { // it had just ended by itself
      this.gather(this.rb.collect(true));
      this.stopped = true;
      this.session.bye('left');
      return this.gone(detail);
    }
    this.gather(this.rb.collect());
    this.stopped = this.finished = true;
    const s = cloneState(this.rb.cur);
    s.phase = Phase.OVER; s.pt = 0; s.count = null; s.winner = winner; s.method = winner === null ? 'DRAW' : 'DEC';
    this.rb.prev = cloneState(s); this.rb.cur = s;
    this.queue.push({ id: `${s.tick}:over:${why}`, tick: s.tick, k: 'over', winner, method: s.method });
    this.session.bye(winner === this.mySide ? 'walkover' : 'left');
    this.resolveAgain?.(null); this.resolveAgain = null;
    this.say(status, detail);
  }

  onStatus(cb: (s: NetStatus, detail?: string) => void): () => void {
    this.subs.add(cb);
    cb(this.status, this.detail);
    return () => { this.subs.delete(cb); };
  }
  private say(s: NetStatus, detail?: string) {
    if (s === this.status && detail === this.detail) return;
    this.status = s; this.detail = detail;
    for (const cb of [...this.subs]) cb(s, detail);
  }

  /* ---------- once more ---------- */

  /** null if they leave, or already have. Call it before dispose(): disposing hangs up. */
  rematch(): Promise<OnlineMatch | null> {
    if (this.again) return this.again;
    if (this.session.isDead || !this.finished) return Promise.resolve(null);
    this.wantAgain = true; this.askedAt = now();
    this.again = new Promise((res) => { this.resolveAgain = res; });
    if (!this.theyWantAgain) this.say('waiting', 'Asking for another.');
    this.tryAgain();
    return this.again;
  }
  private tryAgain() {
    if (!this.wantAgain || !this.theyWantAgain || this.handed) return;
    this.handed = true;
    this.session.control({ t: 'again', game: this.game + 1 });
    const next = new NetMatch(this.session, this.game + 1);
    next.rtt = this.rtt;
    this.say('found');
    this.resolveAgain?.(next); this.resolveAgain = null;
  }

  dispose(): void {
    this.subs.clear();
    if (this.handed || this.session.isDead) return;
    // Whatever he has not seen yet decides his result screen; make sure it arrives before the goodbye.
    this.session.send(this.packet(), true);
    this.stopped = true;
    this.session.bye('left');
    this.resolveAgain?.(null); this.resolveAgain = null;
  }
}
