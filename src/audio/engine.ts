import type { FrameInfo, GameAudio } from '../contracts';
import { Act, HOOK, JAB, OPEN, Phase, UPPER, Verdict, type FighterState, type Punch, type Side, type SimEvent } from '../sim/types';
import { OPENER_AFTER, believe } from '../sim/mind';
import { Band } from './band';
import type { Bank } from './bank';
import { Belief } from './belief';
import { Crowd } from './crowd';
import { clamp, lerp, rng } from './dsp';
import { Mixer } from './mixer';
import { NOTE } from './notes';
import { SWELL, type SoundId } from './recipes';

export type Scene = Parameters<GameAudio['scene']>[0];
export type UiSound = Parameters<GameAudio['ui']>[0];

/** Seconds from scene('replay') to the punch and to the photograph. Matches t2 and t3 of Replay in src/view/stage.ts. */
export const REPLAY = { impact: 2.6, flash: 2.86 } as const;

const TPS = 60;
/** Two takes of every punch; the jab gets three because you hear it most. */
const TAKES: SoundId[][] = [['jab0', 'jab1', 'jab2'], ['cross0', 'cross1'], ['hook0', 'hook1'], ['upper0', 'upper1'], ['body0', 'body1']];
const GLOVES: SoundId[] = ['glove0', 'glove1', 'glove2'], TCH: SoundId[] = ['tch0', 'tch1', 'tch2', 'tch3'], HUH: SoundId[] = ['huh0', 'huh1', 'huh2'];
const SWISH: SoundId[] = ['swish0', 'swish1', 'swish2', 'swish3', 'swish4'], FEET: SoundId[] = ['shuffle0', 'shuffle1', 'shuffle2', 'shuffle3'];
const REFS: SoundId[] = ['ref1', 'ref2', 'ref3', 'ref4', 'ref5', 'ref6', 'ref7', 'ref8', 'ref9', 'ref10'];
const LEVEL: Record<Punch, number> = { 0: 1.35, 1: 1.6, 2: 1.6, 3: 1.55, 4: 1.6 };
/** Level a shot has to reach before the hall goes quiet for it. */
const WINCE = 4.5;

export class Engine {
  readonly mx: Mixer;
  readonly band: Band;
  readonly crowd: Crowd;
  readonly belief: Belief;
  private rand: () => number;
  private sc: Scene = 'silence';
  private seen = new Set<string>();
  private lastTick = -1;
  private p = [0, 0, 0, 0, 0];
  private sucked = false; private suckEnd = 0;
  private heat = 0; private mood = 0;
  private nextHeart = 0; private nextPant = 0; private nextFoot = 0; private nextBulb = 0;
  private clappedRound = 0;
  private hurtUntil = 0;
  private replaySrc: AudioBufferSourceNode | null = null;
  private replayGain: GainNode;
  private vMaster = 1; private vMusic = 1;

  constructor(readonly ctx: BaseAudioContext, readonly bank: Bank, seed = (Math.random() * 1e9) | 0) {
    this.rand = rng(seed);
    this.mx = new Mixer(ctx, bank);
    this.crowd = new Crowd(this.mx, this.rand);
    this.belief = new Belief(this.mx, this.rand);
    this.band = new Band(this.mx, this.rand);
    this.band.onSixteenth = (at, len) => this.belief.tick(at, len);
    this.replayGain = ctx.createGain(); this.replayGain.gain.value = 0; this.replayGain.connect(this.mx.bus.head);
    this.mx.world.gain.value = 0;
    const prev = bank.onReady;
    bank.onReady = (id) => { prev?.(id); if (id === 'ir') this.mx.verb.buffer = bank.get('ir'); };
    const ir = bank.get('ir'); if (ir) this.mx.verb.buffer = ir;
  }

  /* ---------- scenes ---------- */

  scene(s: Scene): void {
    if (s === this.sc) return;
    const mx = this.mx, now = this.ctx.currentTime, was = this.sc;
    this.sc = s;
    if (was === 'replay') this.endReplay();
    if (was === 'fight') { this.belief.stop(now); this.sucked = false; mx.cut(mx.duck.gain, 1, 0.05); }
    mx.cut(mx.muffle.frequency, 20000, 0.15); mx.cut(mx.verbOut.gain, 0.5, 0.1); mx.cut(mx.crowdDuck.gain, 1, 0.1);
    mx.cut(mx.musicTone.frequency, 20000, 0.1);
    this.crowd.hush = 0;
    switch (s) {
      case 'menu':
        // The hall is somewhere downstairs.
        this.crowd.level = 0.2; this.crowd.heat = this.crowd.floor = 0.05;
        mx.cut(mx.world.gain, 0.6, 0.8); mx.cut(mx.muffle.frequency, 620, 0.2);
        this.band.start('menu'); break;
      case 'fight':
        this.crowd.level = 1; this.crowd.floor = 0.16; this.crowd.heat = Math.max(this.crowd.heat, was === 'corner' ? 0.3 : 0.38);
        mx.cut(mx.world.gain, 1, 0.05);
        this.band.start('fight'); break;
      case 'corner':
        // Head down, somebody talking close. The crowd is behind a towel.
        this.crowd.level = 0.85; this.crowd.floor = 0.1;
        // Let the bell finish first.
        mx.to(mx.world.gain, 0.5, 0.5, now + 1.5); mx.to(mx.muffle.frequency, 1100, 0.4, now + 1.5);
        this.band.start('corner'); break;
      case 'replay': this.startReplay(); break;
      case 'paper':
        this.crowd.level = 0; mx.cut(mx.world.gain, 0, 0.25); mx.choke('crowd', 0.6); mx.choke('ring', 0.2);
        this.band.start('paper'); break;
      case 'silence':
        this.crowd.level = 0; mx.cut(mx.world.gain, 0, 0.2); mx.choke('crowd', 0.5); mx.choke('ring', 0.3); mx.choke('head', 0.2);
        this.band.start('off');
    }
  }

  /** Near silence, the floor of the hall, everything running backwards into one glove. */
  private startReplay(): void {
    const mx = this.mx, now = this.ctx.currentTime, hit = now + REPLAY.impact, kd = this.koPunch;
    this.band.start('off');
    mx.choke('crowd', 0.35); mx.choke('ring', 0.15); mx.choke('head', 0.1);
    mx.cut(mx.world.gain, 0, 0.09); this.crowd.level = 0.9; this.crowd.heat = 0.2; this.crowd.hush = 1;
    const b = this.bank.get('rumble'), g = this.replayGain.gain;
    if (b) { const s = this.ctx.createBufferSource(); s.buffer = b; s.loop = true; s.connect(this.replayGain); s.start(now); this.replaySrc = s; }
    g.cancelScheduledValues(now); g.setValueAtTime(0, now); g.linearRampToValueAtTime(0.15, now + 0.7); g.linearRampToValueAtTime(0.34, hit - 0.08);
    g.setValueAtTime(0.34, hit - 0.07); g.linearRampToValueAtTime(0, hit - 0.045); g.setValueAtTime(0, hit); g.linearRampToValueAtTime(0.3, hit + 0.4); g.setTargetAtTime(0, hit + 1, 0.6);
    // A heart at half speed; one breath.
    mx.play('heart', 'head', 0.24, 0.55, 0, now + 0.25, 0, 3); mx.play('heart', 'head', 0.32, 0.52, 0, now + 1.4, 0, 3);
    mx.play('pant', 'head', 0.13, 0.55, 0, now + 0.4, 1400, 2, 1.9);
    // What he was waiting for, held; then the swell takes it.
    mx.play('glass', 'belief', 0.11, (NOTE[this.koTop] * 2) / 880, 0, now + 0.15, 0, 3); mx.play('glass', 'belief', 0.1, (NOTE[this.koTop] * 2) / 880, 0, now + 1.15, 0, 3);
    // It stops a breath early: the hole is what makes the punch.
    mx.play('swell', 'head', 0.42, 1, 0, hit - 0.075 - SWELL, 0, 3);
    mx.play(TAKES[kd][0], 'head', 1.7, 0.62, 0, hit, 0, 3); mx.play('crush', 'head', 0.8, 0.55, 0, hit, 5000, 3);
    mx.play('crack', 'head', 0.7, 0.7, 0, hit, 0, 3); mx.play('sub', 'head', 1, 0.8, 0, hit, 0, 3); mx.play('snap', 'head', 0.3, 0.5, 0, hit + 0.004, 0, 3);
    mx.play('ringing', 'head', 0.055, 1, 0, hit + 0.06, 0, 3);
    // Whip to ringside: air comes back, bulb.
    const fl = now + REPLAY.flash;
    mx.play('flash', 'head', 0.85, 1, 0.15, fl, 0, 3); mx.play('flash', 'head', 0.16, 1.13, -0.6, fl + 0.42, 0, 2);
    mx.to(mx.muffle.frequency, 500, 0.02, now + 0.3); mx.to(mx.world.gain, 0.55, 0.5, fl + 0.05); mx.to(mx.muffle.frequency, 5000, 0.9, fl + 0.1);
    this.replayLift = fl;
  }
  private replayLift = 0;
  private endReplay(): void {
    const now = this.ctx.currentTime, s = this.replaySrc;
    this.replayGain.gain.cancelScheduledValues(now); this.replayGain.gain.setTargetAtTime(0, now, 0.05);
    s?.stop(now + 0.3); this.replaySrc = null; this.replayLift = 0;
    this.mx.choke('head', 0.12); this.mx.choke('belief', 0.1);
  }
  private stungAt = -99;
  private koPunch: Punch = HOOK; private koTop: Punch = JAB;

  ui(s: UiSound): void {
    const j = 0.96 + this.rand() * 0.08;
    switch (s) {
      case 'tick': this.mx.play('ui_tick', 'ui', 0.2, j); break;
      case 'select': this.mx.play('ui_select', 'ui', 0.42, j); break;
      case 'back': this.mx.play('ui_back', 'ui', 0.32, j); break;
      case 'type': this.mx.play(this.rand() < 0.34 ? 'key0' : this.rand() < 0.5 ? 'key1' : 'key2', 'ui', 0.24 + this.rand() * 0.1, 0.94 + this.rand() * 0.12, this.rand() * 0.3 - 0.15); break;
      case 'press': this.mx.play('ui_press', 'ui', 0.6, j); break;
      case 'stamp': {
        if (this.sc === 'paper') { this.mx.play('ui_stamp', 'ui', 0.6, j); break; }
        // On its own it is the studio sting. Used again soon after, it is only a stamp.
        const t = this.ctx.currentTime;
        if (t - this.stungAt > 8) { this.mx.play('sting', 'ui', 0.95, 1, 0, 0, 0, 3); this.stungAt = t; } else this.mx.play('ui_stamp', 'ui', 0.6, j);
      }
    }
  }

  setVolume(master: number, music: number): void {
    this.vMaster = clamp(master, 0, 1); this.vMusic = clamp(music, 0, 1);
    this.mx.to(this.mx.master.gain, this.vMaster ** 2, 0.03); this.mx.to(this.mx.musicVol.gain, this.vMusic ** 2, 0.05);
  }

  /** Keep the band ahead of the clock. From frame() and from a slow timer, so menus without frames still swing. */
  pump(): void {
    const now = this.ctx.currentTime;
    this.band.pump(now);
    if (this.sc !== 'fight') {
      if (this.replayLift && now > this.replayLift) { this.replayLift = 0; this.crowd.hush = 0; this.crowd.heat = 0.95; this.crowd.floor = 0.3; }
      this.crowd.update(now, this.sc === 'corner');
    }
  }

  /* ---------- the fight ---------- */

  frame(f: FrameInfo): void {
    const now = this.ctx.currentTime, s = f.cur;
    if (s.tick < this.lastTick - 60) { this.seen.clear(); this.clappedRound = 0; this.heat = 0; this.mood = 0; this.band.won = null; }
    this.lastTick = s.tick;
    for (let i = 0; i < f.events.length; i++) {
      const e = f.events[i];
      if (this.seen.has(e.id)) continue;
      this.seen.add(e.id);
      if (this.seen.size > 200) for (const old of this.seen) { this.seen.delete(old); break; }
      // During the replay and the paper the match object may still be ticking. It has nothing to add.
      if (this.sc === 'fight' || this.sc === 'corner') this.event(e, f, now); else this.note(e, f);
    }
    if (this.sc !== 'fight') { this.pump(); return; }

    const mine: Side = f.mySide ?? 0, me = s.f[mine], he = s.f[mine === 0 ? 1 : 0], on = s.phase === Phase.FIGHT, dt = Math.min(f.dt, 0.1);
    if (f.dt === 0) { // Paused: the hall waits, nothing of the fight goes on.
      this.band.playing = false; this.belief.update(now, this.p, 1, 1, false); this.band.pump(now); this.crowd.update(now, false); return;
    }
    this.heat *= Math.exp(-dt / 5);
    this.mood += (clamp((me.chin - he.chin) / 45 + (he.kds - me.kds) * 0.3, -1, 1) - this.mood) * Math.min(1, dt * 0.8);
    const b = this.band;
    b.playing = on; b.pace = clamp(this.heat, 0, 1); b.mood = f.mySide === null ? 0 : this.mood; b.late = on && s.clock < 600 && s.clock > 0;
    this.crowd.floor = on ? 0.13 + 0.2 * b.pace + (b.late ? 0.12 : 0) : 0.13;

    // His certainty, only when a person is there to use it.
    const opener = me.sinceThrow > OPENER_AFTER;
    believe(he.mind, opener ? OPEN : me.last2, opener ? OPEN : me.last, this.p);
    this.belief.over = 1 + 0.9 * this.crowd.heat;
    const dull = he.gas < 18 ? 0.12 : 0, sp = he.mind.spec;
    this.belief.update(now, this.p, sp.readAt + dull, sp.halfAt + dull, on && f.mySide !== null && me.act !== Act.STUN && he.act !== Act.CINEMATIC && he.act !== Act.DOWN);
    b.pump(now);
    this.crowd.update(now, true);

    if (on) { this.suck(s.f[0], s.f[1], now); this.suck(s.f[1], s.f[0], now); }
    if (this.sucked && now > this.suckEnd) { this.sucked = false; this.mx.cut(this.mx.duck.gain, 1, 0.05); }

    if (on && s.clock <= 600 && this.clappedRound !== s.round && s.roundTicks > 900) {
      this.clappedRound = s.round;
      for (let i = 0; i < 6; i++) this.mx.play('clapper', 'ring', 0.62 - i * 0.02, 1 + (i & 1) * 0.03, 0.55, now + i * 0.105, 0, 3);
    }
    this.body(me, s.phase, f.mySide !== null, now, on);
    if (this.nextBulb > 0 && now > this.nextBulb) { this.nextBulb = now + 0.12 + this.rand() * 0.7; if (this.rand() < 0.75) this.bulb(now, 0.12 + this.rand() * 0.2); if (this.rand() < 0.16) this.nextBulb = 0; }
  }

  /** The air goes out of the room a tenth of a second before a punch nobody saw. */
  private suck(a: FighterState, d: FighterState, now: number): void {
    if (this.sucked || a.act !== Act.WINDUP || d.act === Act.EVADE || d.act === Act.GUARD || d.invuln > 0) return;
    if (a.punchBits + (a.wrongWay ? 1 : 0) < WINCE) return;
    const left = (a.dur - a.t) / TPS;
    if (left > 0.1 || left < 0) return;
    this.sucked = true; this.suckEnd = now + left + 0.1;
    this.mx.cut(this.mx.duck.gain, 0.03, 0.016);
  }

  /** Heart, lungs, feet. */
  private body(me: FighterState, phase: Phase, person: boolean, now: number, on: boolean): void {
    if (person && (on || phase === Phase.COUNT) && now > this.nextHeart) {
      const down = me.act === Act.DOWN, low = down ? 1 : clamp((38 - me.chin) / 32, 0, 1);
      if (low > 0) { this.mx.play('heart', 'head', 0.14 + 0.26 * low, 1 + 0.1 * low, 0, 0, 0, 2); this.nextHeart = now + (down ? 0.92 : lerp(0.84, 0.52, low)); }
      else this.nextHeart = now + 0.2;
    }
    if (person && on && now > this.nextPant) {
      const spent = clamp((34 - me.gas) / 30, 0, 1);
      if (spent > 0) { this.mx.play('pant', 'head', 0.1 + 0.26 * spent, 0.92 + 0.3 * spent, 0, 0, 0, 1); this.nextPant = now + lerp(1.5, 0.86, spent); }
      else this.nextPant = now + 0.3;
    }
    if (on && now > this.nextFoot) {
      if (this.nextFoot > 0) this.foot(0.07 + this.rand() * 0.07, this.rand() * 0.8 - 0.4);
      this.nextFoot = now + 0.22 + this.rand() * this.rand() * 1.5;
    }
  }
  private foot(v: number, pan: number): void {
    if (this.rand() < 0.07) this.mx.play('squeak', 'ring', v * 0.55, 0.9 + this.rand() * 0.25, pan, 0, 0, 0);
    this.mx.play(FEET[Math.floor(this.rand() * 4)], 'ring', v, 0.85 + this.rand() * 0.3, pan, 0, 0, 0);
  }
  private bulb(now: number, v: number): void { this.mx.play('flash', 'crowd', v, 0.9 + this.rand() * 0.25, this.rand() * 1.6 - 0.8, now, 0, 1); }

  /** Things worth remembering even when they are not heard. */
  private note(e: SimEvent, f: FrameInfo): void {
    if (e.k === 'down') { this.koPunch = e.kd.punch; this.koTop = e.kd.top; }
    if (e.k === 'over') this.band.won = f.mySide === null ? null : e.winner === null ? null : e.winner === f.mySide;
  }

  private event(e: SimEvent, f: FrameInfo, now: number): void {
    const mx = this.mx, r = this.rand, my = f.mySide;
    this.note(e, f);
    /** Where a side stands: I am in the middle of my own head, he is in front and a little off. */
    const place = (s: Side) => (my === null ? (s === 0 ? -0.3 : 0.3) : s === my ? 0 : 0.12);
    switch (e.k) {
      case 'bell':
        for (let i = 0; i < (e.start ? 1 : 3); i++) mx.play('bell', 'ring', e.start ? 0.6 : 0.52, 1, 0.3, now + i * 0.3, 0, 3);
        this.crowd.stir(e.start ? 0.3 : 0.2);
        if (e.start) this.heat = 0.25;
        break;
      case 'throw': {
        const mineThrow = e.side === my, s = f.cur.f[e.side], w = s.act === Act.WINDUP ? (s.dur - s.t) / TPS : 0.25;
        this.heat = Math.min(1, this.heat + 0.055);
        mx.play(TCH[Math.floor(r() * 4)], 'ring', (mineThrow ? 0.17 : 0.12) * (e.punch === JAB ? 0.75 : 1), (mineThrow ? 1 : 0.88) * (0.94 + r() * 0.12) * (e.punch === JAB ? 1.08 : 0.95), place(e.side), now + Math.min(0.05, w * 0.3), 0, 1);
        // The glove moves air on the way whether or not it arrives.
        mx.play(SWISH[e.punch], 'ring', mineThrow ? 0.09 : 0.13, 0.95 + r() * 0.1, this.hand(e.punch, s, mineThrow) * 0.6, now + Math.max(0, w - 0.13), 0, 0);
        if (!mineThrow) break;
        if (e.reflexed && e.verdict === Verdict.READ) this.belief.read(now, true);
        else if (e.reflexed && e.verdict === Verdict.HALF) this.belief.read(now, false);
        else if (e.verdict === Verdict.BLIND) this.belief.bend(now, w);
        break;
      }
      case 'feint':
        this.foot(0.16, place(e.side));
        if (e.side === my) { this.belief.release(now); if (e.bit) { this.belief.bit(now); this.crowd.gasp(now, 0.4); } }
        break;
      case 'hit': this.hit(e, f, now); break;
      case 'miss': {
        const hard = e.punch !== JAB, s = f.cur.f[e.side];
        mx.play(SWISH[e.punch], 'ring', hard ? 0.42 : 0.26, 0.94 + r() * 0.12, this.hand(e.punch, s, e.side === my) * 1.2, 0, 0, 1);
        this.foot(0.14, place(e.side));
        this.unsuck(0.12);
        if (e.side === my) this.belief.release(now);
        else if (my !== null) mx.play('hup', 'head', 0.16, 1, 0, now + 0.03, 0, 2);
        if (hard) { this.crowd.gasp(now, clamp(0.35 + (s.punchBits > 3 ? 0.4 : 0) + (e.how === 'evade' ? 0.25 : 0), 0, 1)); this.heat = Math.min(1, this.heat + 0.05); }
        break;
      }
      case 'evade': this.foot(e.side === my ? 0.22 : 0.15, e.evade === 0 ? -0.35 : e.evade === 1 ? 0.35 : 0); break;
      case 'ropes': mx.play(r() < 0.5 ? 'creak0' : 'creak1', 'ring', e.side === my ? 0.5 : 0.36, 0.92 + r() * 0.16, place(e.side), now + 0.08, 0, 2); this.crowd.stir(0.14); break;
      case 'down': this.down(e.side, e.side === my, now); break;
      case 'count': this.count(e.n, e.side === my, now); break;
      case 'recall':
        if (e.ok) { mx.play('vibeB', 'head', 0.3 + 0.03 * e.pos, NOTE[e.punch] / 440, 0, 0, 0, 3, 0.55); mx.play('glove1', 'head', 0.3, 1.1, 0, 0, 0, 2); }
        else { mx.play('tom', 'head', 0.5, 0.62, 0, 0, 0, 3); mx.play('half', 'head', 0.3, 0.6, 0, 0, 0, 3); }
        break;
      case 'up':
        this.crowd.hush = 0; this.crowd.heat = 0.8; this.crowd.roar(now, 0.32); mx.play('claps', 'crowd', 0.25, 1, 0.4, now + 0.5); mx.play('claps', 'crowd', 0.2, 1.07, -0.5, now + 0.9);
        mx.cut(mx.muffle.frequency, 20000, 0.5); mx.cut(mx.crowdDuck.gain, 1, 0.2); this.hurtUntil = 0; this.heat = 0.45;
        this.foot(0.3, 0);
        break;
      case 'cornerPick': if (e.side === my) mx.play('ui_stamp', 'ui', 0.6); break;
      case 'over': {
        const ko = e.method === 'KO' || e.method === 'TKO';
        this.belief.stop(now);
        this.crowd.hush = 0; mx.cut(mx.muffle.frequency, my !== null && ko && e.winner !== my ? 900 : 20000, 0.4); mx.cut(mx.crowdDuck.gain, 1, 0.1);
        this.crowd.roar(now, ko ? 0.62 : 0.36); this.crowd.heat = ko ? 1 : 0.7;
        if (ko) for (let i = 0; i < 4; i++) mx.play('bell', 'ring', 0.42, 1, 0.3, now + 0.35 + i * 0.27, 0, 3);
        this.nextBulb = now + 0.1;
        break;
      }
      default:
    }
  }

  /** Which shoulder it comes over. Mirrored when it is coming at me. */
  private hand(p: Punch, s: FighterState, mine: boolean): number {
    const lead = p === JAB || p === HOOK ? -1 : 1, stance = s.body.southpaw ? -1 : 1;
    return lead * stance * (mine ? 1 : -1) * (p === HOOK ? 0.42 : p === UPPER ? 0.12 : 0.26);
  }
  private unsuck(tc: number): void {
    if (!this.sucked) return;
    this.sucked = false; this.mx.cut(this.mx.duck.gain, 1, tc);
  }

  private hit(e: Extract<SimEvent, { k: 'hit' }>, f: FrameInfo, now: number): void {
    const mx = this.mx, r = this.rand, atMe = f.mySide !== null && e.side !== f.mySide, byMe = e.side === f.mySide;
    const s = f.cur.f[e.side], pan = this.hand(e.punch, s, !atMe) * 0.8;
    const w = clamp(e.dmg / 26, 0, 1), big = e.bits >= WINCE && e.result !== 'block', j = 0.96 + r() * 0.08;
    const take = TAKES[e.punch], id = take[Math.floor(r() * take.length)];
    this.heat = Math.min(1, this.heat + 0.05 + w * 0.2);
    // The hole closes on the same sample the glove lands.
    if (this.sucked) { this.sucked = false; mx.duck.gain.cancelScheduledValues(now); mx.duck.gain.setTargetAtTime(1, now, 0.0008); }

    if (e.result === 'block') {
      if (byMe) this.belief.release(now);
      mx.play(GLOVES[Math.floor(r() * 3)], 'ring', 0.5 + 0.4 * clamp(e.dmg / 8, 0, 1), j * (e.punch === JAB ? 1.15 : 0.92), pan, 0, atMe ? 0 : 4200, 1);
      if (atMe) mx.play('hook0', 'head', 0.1, 0.8, pan, 0, 260, 1);
      return;
    }
    const body = e.punch === 4, vol = LEVEL[e.punch] * (0.5 + 0.5 * Math.sqrt(w));
    // Light shots are dull, heavy ones open up.
    mx.play(id, 'ring', vol, j * lerp(1.07, 0.95, w), pan, 0, (e.punch === JAB ? 5600 : 3400) + 15000 * Math.max(w, e.result === 'clean' ? 0 : 0.6), 2);
    if (e.result === 'crush') mx.play('crush', 'ring', 0.62 + 0.25 * w, j, pan, 0, 0, 2);
    if (e.result === 'guardbreak') mx.play('guardbreak', 'ring', 0.85, j, pan, 0, 0, 3);
    if (w > 0.25) mx.play('sub', atMe ? 'head' : 'ring', (big ? 0.8 : 0.5) * (w - 0.1), big ? 0.94 : 1.15, 0, 0, 0, 2);
    if (e.bits > 2.8 && !body) mx.play('crack', 'ring', 0.8 * clamp((e.bits - 2.4) / 2.4, 0, 1), j, pan * 1.2, 0, 0, 2);
    if (e.counter && !body) mx.play('crack', 'ring', 0.2, 1.3, pan, now + 0.006, 0, 1);
    if (body) mx.play(HUH[Math.floor(r() * 3)], atMe ? 'head' : 'ring', 0.2 + 0.36 * w, atMe ? 0.92 : 1.02 + r() * 0.1, pan * 0.4, now + 0.055, 0, 2);
    else if (w > 0.35 && r() < 0.6) mx.play(HUH[Math.floor(r() * 3)], atMe ? 'head' : 'ring', 0.12 + 0.12 * w, 1.15, pan * 0.4, now + 0.03, 1600, 1);
    if (byMe) this.belief.snap(now, e.bits);
    if (atMe) this.hurt(w, e.bits, big, pan, now);

    // The room gives way to the punch, then answers it.
    const dip = mx.crowdDuck.gain; mx.cut(dip, 1 - 0.65 * w, 0.008); mx.to(dip, 1, 0.16, now + 0.08 + 0.12 * w);
    if (w > 0.42 || e.bits > 3.4) this.crowd.groan(now + (big ? 0.12 : 0), clamp(w * 0.7 + (e.bits - 2) * 0.12, 0, 1)); else this.crowd.stir(0.03 + w * 0.12);
    if (big || w > 0.7) { this.bulb(now + 0.1 + r() * 0.12, 0.3); if (r() < 0.5) this.bulb(now + 0.3 + r() * 0.3, 0.16); }
  }

  /** The world goes behind glass and comes back slowly. */
  private hurt(w: number, bits: number, big: boolean, pan: number, now: number): void {
    const mx = this.mx;
    mx.play('body1', 'head', 0.22 + 0.4 * w, 0.85, pan * 0.4, 0, 340, 2);
    if (!big && w < 0.42) return;
    const deep = big ? 1 : clamp((w - 0.3) * 1.2, 0.2, 0.8), hold = 0.25 + 0.5 * deep;
    this.hurtUntil = now + hold + 1.5;
    const m = mx.muffle.frequency;
    mx.to(m, lerp(1500, 330, deep), 0.012, now + 0.09); mx.to(m, 20000, 0.5 + 0.55 * deep, now + 0.09 + hold);
    mx.cut(mx.verbOut.gain, 0.12, 0.05); mx.to(mx.verbOut.gain, 0.5, 0.6, now + hold + 0.4);
    mx.cut(mx.musicTone.frequency, lerp(1500, 300, deep), 0.03); mx.to(mx.musicTone.frequency, 20000, 0.8, now + hold + 0.2);
    mx.play('ringing', 'head', (big ? 0.075 : 0.035) * (0.6 + 0.4 * deep) * (bits > 5 ? 1.2 : 1), 0.98 + this.rand() * 0.04, 0, now + 0.05, 0, 3);
    this.nextHeart = Math.min(this.nextHeart, now + 0.4);
  }

  private down(side: Side, me: boolean, now: number): void {
    const mx = this.mx;
    this.belief.stop(now); this.sucked = false; this.heat = 0.2;
    mx.play('thump', 'ring', me ? 0.85 : 0.78, 1, side === 0 ? -0.08 : 0.08, now + 0.48, 0, 3);
    if (me) mx.play('thump', 'head', 0.5, 0.8, 0, now + 0.48, 220, 3);
    mx.play('creak0', 'ring', 0.2, 1, 0.2, now + 0.9);
    this.crowd.roar(now + 0.12, 0.58);
    this.bulb(now + 0.05, 0.42); this.nextBulb = now + 0.25;
    if (me) { mx.to(mx.muffle.frequency, 480, 0.05, now + 0.3); }
  }

  /** Floor, voice, floor, voice. The hall holds its breath, then cannot. */
  private count(n: number, me: boolean, now: number): void {
    const mx = this.mx, k = n / 10;
    mx.play('stomp', me ? 'head' : 'ring', 0.4 + 0.25 * k, 1, 0.2, 0, me ? 900 + 90 * n : 0, 3);
    mx.play(REFS[clamp(n, 1, 10) - 1], me ? 'head' : 'ring', 0.4 + 0.3 * k, 1, 0.1, now + 0.045, me ? 1100 + 220 * n : 0, 3);
    if (n > 5) mx.play('tom', me ? 'head' : 'ring', 0.1 + 0.4 * (k - 0.5), 0.6 + 0.04 * n, 0, now + 0.5, 0, 2);
    this.crowd.hush = n < 8 ? 0.94 : 0.94 - (n - 7) * 0.22;
    if (n >= 7) this.crowd.heat = Math.max(this.crowd.heat, 0.2 + (n - 6) * 0.13);
    if (me) mx.to(mx.muffle.frequency, 520 + 130 * n, 0.3);
    mx.to(mx.crowdDuck.gain, n === 1 ? 0.4 : n < 8 ? 0.22 : 0.22 + 0.2 * (n - 7), 0.25);
    if (n === 1) this.nextBulb = 0;
  }

  dispose(): void {
    this.replaySrc?.stop(); this.belief.dispose(); this.crowd.dispose(); this.band.dispose(); this.mx.dispose(); this.bank.dispose(); this.seen.clear();
  }
}
