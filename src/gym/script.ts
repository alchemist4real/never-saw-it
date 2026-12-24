import type { FrameInfo } from '../contracts';
import { LocalMatch } from '../app/match';
import {
  Act, CROSS, IN, JAB, PLAYER_BODY, PLAYER_MIND, Phase, makeMind,
  type FighterState, type InputMask, type MindSpec,
} from '../sim';

/** What the hand should do, shown as a gesture. `then` = the second half of a two-handed trick. */
export interface Demo { bit: InputMask; then?: InputMask }

export interface GymStep {
  id: string;
  title: string;
  line: string;
  /** Any of these will do. 0 = watch. */
  need: InputMask;
  demo: Demo | null;
}

export interface GymScript {
  readonly lesson: 1 | 2;
  readonly match: LocalMatch;
  /** Goes up whenever current() changes. */
  readonly version: number;
  current(): GymStep;
  onFrame(f: FrameInfo): void;
  /** Lesson 2: on to the next part. */
  skip(): void;
}

const PUNCHES = IN.JAB | IN.CROSS | IN.HOOK | IN.UPPER | IN.BODY;
const LIES = PUNCHES & ~IN.JAB;
/** A chin of glass, so the last punch of a lesson is the last punch. */
const GLASS = 0.13;
/** Sequences switched off: in here he learns one thing, and you can watch the number climb. */
const PUPIL: MindSpec = { ...PLAYER_MIND, prior: [0.25, 0.25, 0.25, 0.25, 0.25], back1: 1e6, back2: 1e6, keep: 1, learn: 0.45, readAt: 0.5, halfAt: 0.36 };
/** How much each jab teaches: 20% -> 41% -> 57% -> 81%. The third one he slips. */
const LEARN = [0.45, 0.6, 3];

const say = (id: string, title: string, line = '', need: InputMask = 0, demo: Demo | null = null): GymStep => ({ id, title, line, need, demo });

class Gym implements GymScript {
  readonly match: LocalMatch;
  version = 0;
  private step: GymStep = say('', '');
  /** Seconds in this step, wall clock. */
  private at = 0;
  private sold = 0;
  private part = 0;
  /** What the partner throws, and in how many seconds. */
  private want: InputMask = 0;
  private next: InputMask = 0;
  private wantIn = 0;
  private slow = 1;
  private held = 1;

  constructor(readonly lesson: 1 | 2, southpaw: boolean) {
    const partner = { think: () => { const m = this.want; this.want = 0; return m; } };
    this.match = new LocalMatch({
      specs: [
        { id: 'me', body: { ...PLAYER_BODY, southpaw }, mind: { ...PUPIL } },
        { id: 'partner', body: { ...PLAYER_BODY }, mind: { ...PUPIL } },
      ],
      noIntro: true, rounds: 1, roundTicks: 60 * 60 * 30,
    }, 0, [null, partner]);
    if (lesson === 1) this.go(say('jab', 'Throw the jab.', '', IN.JAB, { bit: IN.JAB })); else this.feint();
  }

  current(): GymStep { return this.step; }

  private get me(): FighterState { return this.match.cur.f[0]; }
  private get him(): FighterState { return this.match.cur.f[1]; }

  private go(s: GymStep): void { this.step = s; this.at = 0; this.version++; }
  private tell(title: string, line: string): void {
    if (this.step.title === title && this.step.line === line) return;
    this.step = { ...this.step, title, line };
    this.version++;
  }
  /** Put a thought straight into a head. */
  private think(f: FighterState, counts: number[]): void {
    f.mind = makeMind({ ...PUPIL });
    f.mind.c0 = counts.slice();
  }
  private throwIn(m: InputMask, sec: number): void { this.want = 0; this.wantIn = sec; this.next = m; }
  private pace(x: number): void { this.slow = x; }

  onFrame(f: FrameInfo): void {
    this.time(f.dt);
    const s = f.cur;

    if (s.phase === Phase.COUNT && s.count) {
      const c = s.count;
      if (c.side === 1) {
        // A beat to look at him, then out. The referee can see it too.
        if (c.t > 46) c.misses = 10;
      } else if (c.t + c.misses * 60 > 8.6 * 60) {
        // Nobody is counted out in the gym.
        c.misses = 0; c.t = 6 * 60; c.n = 6;
      }
    }
    if (this.me.gas < 45) this.me.gas = 45;
    // He is here to learn, not to be stunned.
    if (this.lesson === 1 && this.him.act === Act.STUN && this.him.dur > 8) this.him.dur = 8;

    if (this.lesson === 1) this.one(f); else this.two(f);

    // The director bends time after a perfect lie. Only ask for time when we need it, and give it back once.
    const m = this.match;
    if (this.slow < 1) m.timeScale = this.slow;
    else if (this.held < 1) m.timeScale = 1;
    this.held = this.slow;
  }

  private time(dt: number): void {
    this.at += dt;
    if (this.wantIn > 0 && this.match.cur.phase === Phase.FIGHT && (this.wantIn -= dt) <= 0) this.want = this.next;
  }

  /* ---------- lesson one: sell it, then lie ---------- */

  private one(f: FrameInfo): void {
    const id = this.step.id;
    if (id === 'sure' && this.at > 1.5) this.lie();
    this.pace((id === 'lie' || id === 'sure') && this.me.act === Act.WINDUP && this.me.punch !== JAB ? 0.3 : 1);

    for (const e of f.events) {
      if (e.k === 'down') { this.go(say('down', '', '')); continue; }
      if ((e.k !== 'hit' && e.k !== 'miss') || e.side !== 0) continue;
      if (id === 'jab' && e.punch !== JAB) {
        // Good punch, wrong lesson: he keeps no memory of it.
        this.think(this.him, [[0, LEARN[0], LEARN[0] + LEARN[1]][Math.min(2, this.sold)], 0, 0, 0, 0]);
        this.him.mind.spec.learn = LEARN[Math.min(2, this.sold)];
        this.tell(this.step.title, 'Not yet. Sell him the jab.');
      } else if (id === 'jab') {
        this.sold++;
        this.him.mind.spec.learn = LEARN[Math.min(2, this.sold)];
        if (e.k === 'miss' || this.sold >= 4) {
          this.him.body.chin = GLASS;
          this.go(say('sure', 'He is sure now.', 'Good.'));
        } else if (this.sold === 1) this.go(say('jab', 'Again.', 'Watch what he expects.', IN.JAB, { bit: IN.JAB }));
        else this.go(say('jab', 'Again.', 'He is starting to believe you.', IN.JAB, { bit: IN.JAB }));
      } else if (id === 'sure' && e.punch === JAB) this.lie();
      else if (id === 'lie' && e.punch === JAB) this.tell('He knew.', 'Anything but the jab.');
    }
  }
  private lie(): void { this.go(say('lie', 'Now lie to him.', 'Throw the hook.', LIES, { bit: IN.HOOK })); }

  /* ---------- lesson two: the feint, your own head, getting up ---------- */

  skip(): void {
    if (this.lesson === 1 || this.match.cur.phase !== Phase.FIGHT) return;
    this.want = 0; this.wantIn = 0; this.pace(1);
    [() => this.watch(), () => this.fall(), () => this.finish(), () => {}][this.part]();
  }

  private feint(line = 'Show it to him. Then take it back.'): void {
    this.part = 0;
    this.think(this.him, [0, 3, 0, 0, 0]);
    this.go(say('feint', 'He expects the cross.', line, IN.CROSS, { bit: IN.CROSS, then: IN.GUARD }));
  }
  private watch(): void {
    this.part = 1; this.sold = 0;
    this.think(this.me, [0, 0, 0, 0, 0]);
    this.go(say('watch', 'Now he lies to you.', 'Hands still. Do nothing.'));
    this.throwIn(IN.JAB, 1.3);
  }
  private duck(line = 'Get under it.'): void {
    this.think(this.me, [4, 0, 0, 0, 0]);
    this.go(say('duck', 'Here comes the hook.', line, IN.DUCK, { bit: IN.DUCK }));
    this.throwIn(IN.HOOK, 1.5);
  }
  private fall(): void {
    this.part = 2; this.sold = 0;
    this.think(this.me, [0, 0, 0, 0, 0]);
    this.go(say('fall', 'One day you go down.', 'Remember what hit you.'));
    this.throwIn(IN.JAB, 1.6);
  }
  private finish(): void {
    this.part = 3;
    this.think(this.him, [3, 0, 0, 0, 0]);
    this.him.body.chin = GLASS;
    this.go(say('finish', 'He expects the jab.', 'You know what to do.', LIES, { bit: IN.UPPER }));
  }

  private two(f: FrameInfo): void {
    const id = this.step.id, me = this.me, him = this.him;
    let pace = 1;
    if (id === 'feint' && me.act === Act.WINDUP && me.punch === CROSS && me.t < me.dur * 0.7) { pace = 0.2; this.tell('Now touch guard.', 'Before it lands.'); }
    if (id === 'bit' && him.act === Act.REFLEX) pace = 0.3;
    if (id === 'duck' && him.act === Act.WINDUP) pace = 0.32;
    if (id === 'counter' && me.opening > 0) pace = 0.4;
    if (id === 'finish' && me.act === Act.WINDUP && me.punch !== JAB) pace = 0.3;
    if (f.cur.phase === Phase.COUNT && f.cur.count?.side === 0) pace = 0.8;
    // Ducking early is a good habit. Let it be early enough.
    if (id === 'duck' && me.act === Act.EVADE && him.act === Act.WINDUP && me.t > 14) me.t = 14;
    if (id === 'told' && this.at > 2) { this.duck(); }
    // Getting up is its own moment. Nobody talks over it.
    if (id === 'rise' && this.at > 1.5) this.finish();
    if (id === 'good' && this.at > 1.1) { if (this.part === 0) this.watch(); else this.fall(); }
    if ((id === 'watch' || id === 'fall' || id === 'duck') && this.wantIn <= 0 && this.want === 0 && him.act === Act.IDLE && me.act !== Act.STUN && f.cur.phase === Phase.FIGHT) {
      this.throwIn(id === 'watch' ? IN.JAB : id === 'duck' ? IN.HOOK : [IN.JAB, IN.JAB, IN.HOOK][this.sold % 3], id === 'watch' ? 0.9 : id === 'duck' ? 1.4 : 0.35);
    }
    this.pace(pace);

    for (const e of f.events) {
      if (e.k === 'feint' && e.side === 0 && id === 'feint') {
        if (e.bit) this.go(say('bit', 'He bit.', 'Now the real one.', PUNCHES & ~IN.CROSS, { bit: IN.HOOK }));
        else this.feint('He has to believe it. The cross.');
      } else if (e.k === 'up' && e.side === 0) this.go(say('rise', '', ''));
      else if (e.k === 'down') { this.go(say('down', '', '')); if (e.side === 1) this.pace(1); }
      else if (e.k === 'hit' || e.k === 'miss') {
        const clean = e.k === 'hit' && e.result !== 'block';
        if (e.side === 0) {
          if (id === 'feint') this.feint(e.punch === CROSS ? 'Too late. Touch guard while it is on its way.' : 'The cross. Then guard.');
          else if (id === 'bit') { if (clean) this.go(say('good', 'That is a feint.', '')); else this.feint(); }
          else if (id === 'counter') this.go(say('good', clean ? 'That is a counter.' : 'Good enough.', ''));
          else if (id === 'finish' && e.punch === JAB) this.tell('He knew.', 'Anything but the jab.');
        } else {
          if (id === 'watch') {
            this.sold++;
            me.mind.spec.learn = LEARN[Math.min(2, this.sold)];
            if (e.k === 'miss' && e.how === 'read') this.go(say('told', 'Your head moved by itself.', 'It knows his jab now. He knows that too.'));
            else this.tell('Now he lies to you.', this.sold === 1 ? 'Let him have it. You are learning.' : 'Again. Hands still.');
          } else if (id === 'duck') {
            me.chin = Math.max(me.chin, 70);
            if (e.k === 'miss') this.go(say('counter', 'Now hit him.', 'He is wide open.', PUNCHES, { bit: IN.CROSS }));
            else this.duck(clean ? 'Under it. Do not trust your head.' : 'Blocked. Now go under it.');
          } else if (id === 'fall') {
            this.sold++;
            // Two jabs and your head is sure of the third. The hook is the one that does it.
            if (this.sold % 3 === 2) { this.think(me, [4, 0, 0, 0, 0]); me.body.chin = GLASS; }
          }
        }
      }
    }
    if (id === 'bit' && him.act === Act.IDLE && me.act === Act.IDLE && this.at > 0.5) this.feint('Quicker. While he is moving.');
    if (id === 'counter' && me.opening === 0 && me.act === Act.IDLE && this.at > 0.6) this.duck('Again. Then hit him.');
    if (this.step.id === 'finish') me.body.chin = 1;
  }
}

export const createGym = (southpaw: boolean, lesson: 1 | 2 = 1): GymScript => new Gym(lesson, southpaw);
