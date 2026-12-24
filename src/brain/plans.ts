import { TPS, Act, BODY, CROSS, HOOK, IN, JAB, UPPER, punchBit, type InputMask, type Punch } from '../sim';
import { Got, type Fighter, type Plan } from './brain';

/** 1. One combination, forever. Your reflexes will know it by heart in twenty seconds. */
export class Honest implements Plan {
  private i = 0;
  open(me: Fighter) {
    if (this.i++ % 3 < 2) me.say(JAB); else me.say(CROSS).say(HOOK);
  }
  counter(): Punch { return CROSS; }
}

/** 2. Says what you said. */
export class Echo implements Plan {
  private silence = 0;
  open(me: Fighter) {
    const heard = me.hisNow.length && me.now - me.hisStart > 30 ? me.hisNow : me.hisLast;
    if (heard.length === 0) {
      // Nothing to repeat. She waits, and it is a long wait.
      if (++this.silence > 2) { this.silence = 0; me.say(JAB); }
      return;
    }
    this.silence = 0;
    for (let i = 0; i < heard.length; i++) me.say(heard[i]);
  }
  counter(me: Fighter): Punch { return me.o.punch === JAB ? CROSS : me.o.punch; }
}

/** 3. If it worked, it is the only punch in the world. If it did not, it never existed. */
export class Fresh implements Plan {
  private love: Punch = CROSS;
  open(me: Fighter) {
    if (me.got === Got.LANDED && me.bits < 4.5) this.love = me.threw;
    else if (me.got !== Got.NONE) this.love = me.sting(0.6, me.threw);
    if (me.rng.chance(0.3)) me.say(JAB);
    me.say(this.love);
  }
  follow(me: Fighter) {
    if (me.got === Got.LANDED && me.threw !== JAB && me.streak < 3 && me.rng.chance(0.55)) me.say(me.threw === HOOK ? CROSS : HOOK);
  }
  counter(me: Fighter): Punch { return me.sting(0.4); }
  /** He watches for the punch he saw last. Anything else is news to him. */
  alert(me: Fighter, p: Punch): number { const h = me.hisNow, l = me.hisLast; return p === (h.length > 1 ? h[h.length - 2] : l[l.length - 1]) ? 0.85 : 0.25; }
}

/** 4. One punch a second, on the second: she keeps time by the round clock. Every twelfth beat comes early. */
export class Clock implements Plan {
  private last = -1;
  private broke = -1;
  open() { /* she does not open, she strikes */ }
  rest() { return 1e9; }
  pulse(me: Fighter): InputMask {
    const c = me.s.clock, to = c % TPS;
    const gone = Math.floor((me.s.roundTicks - c) / TPS), beat = gone % 12;
    if (me.f.gas < 16 && beat % 4 < 2) return 0;
    if (beat === 10 && to <= 30 && this.broke !== gone) {
      // The break: half a beat early, and nothing she has been showing you.
      this.broke = this.last = gone + 1;
      if (me.rng.chance(0.4)) me.say(JAB, true);
      me.improvise().improvise();
      return 0;
    }
    if (gone === this.last || to < TPS - 16 || gone === 0) return 0;
    this.last = gone;
    if (beat % 4 === 3) { me.say(CROSS).say(HOOK); return 0; }
    return punchBit(beat % 4 === 1 ? BODY : JAB);
  }
  counter(me: Fighter): Punch { return me.sting(0.2); }
  /** Between beats she sees everything. On the way to her own beat she only hears the count. */
  alert(me: Fighter): number { return me.s.clock % TPS < 12 ? 0 : 0.88; }
}

/** 5. Keeps his own books balanced too: the punch he throws next is the one he owes. */
export class Ledger implements Plan {
  private readonly owed = [0.2, 0.1, 0.3, 0, 0.15];
  private due(me: Fighter, not = -1): Punch {
    let k = 0, best = -1;
    for (let i = 0; i < 5; i++) {
      this.owed[i] += 0.2;
      const v = this.owed[i] + me.rng.next() * 0.22;
      if (i !== not && v > best) { best = v; k = i; }
    }
    this.owed[k] = 0;
    return k as Punch;
  }
  open(me: Fighter) {
    const a = this.due(me);
    me.say(a);
    if (me.rng.chance(0.6)) me.say(this.due(me, a));
  }
  counter(me: Fighter): Punch { return me.sting(0.15); }
  /** Overspent punches are expected. A level book tells him nothing. */
  alert(me: Fighter, p: Punch): number { return me.lookAtHim()[p] > 0.21 ? 0.8 : 0.25; }
}

/** 6. Spends the first round making deposits. Then he comes to collect. */
export class Archive implements Plan {
  private paid = 0;
  /** What has worked on you, all night. */
  private readonly file = [0, 0, 0, 0, 0];
  open(me: Fighter) {
    this.note(me);
    const b = me.bel, collecting = me.s.round > 1 || this.paid > 7;
    if (!collecting || (b[JAB] < 0.42 && me.rng.chance(0.75))) {
      this.paid++; me.say(JAB);
      if (me.rng.chance(0.3)) me.say(me.rng.chance(0.5) ? BODY : CROSS);
      return;
    }
    if (me.rng.chance(0.3) && b[me.phantom()] > 0.3) me.say(me.phantom(), true);
    me.improvise();
    if (me.rng.chance(0.4)) me.improvise();
  }
  follow(me: Fighter) {
    this.note(me);
    if (me.got === Got.LANDED && me.streak < 4 && me.rng.chance(0.55)) me.say(this.best(me));
  }
  private note(me: Fighter) { if (me.got === Got.LANDED) this.file[me.threw] += me.bits; }
  private best(me: Fighter): Punch {
    let k: Punch = me.sting(0.3, me.threw), v = 0;
    for (let i = 0; i < 5; i++) if (i !== me.threw && me.bel[i] < 0.27 && this.file[i] > v) { v = this.file[i]; k = i as Punch; }
    return k;
  }
  counter(me: Fighter): Punch { return me.sting(0.12); }
  corner(me: Fighter): InputMask { return me.f.chinCap < 58 ? IN.CUTMAN : IN.STUDY; }
  /** Slow to be surprised, unless his body is already busy with something from the files. */
  alert(me: Fighter): number { return me.f.act === Act.REFLEX ? 0 : 0.58; }
}

/** 7. Tells a three-beat story twice, word for word. The third time it ends differently. */
export class Raconteur implements Plan {
  private readonly tale: Punch[] = [JAB, JAB, CROSS];
  private telling = 0;
  private told = false;
  private fresh(me: Fighter) {
    const r = me.rng, t = this.tale;
    t[0] = r.chance(0.7) ? JAB : BODY;
    t[1] = r.chance(0.5) ? CROSS : r.chance(0.5) || t[0] === BODY ? HOOK : BODY;
    t[2] = t[1] === HOOK ? (r.chance(0.6) ? CROSS : UPPER) : r.chance(0.6) ? HOOK : UPPER;
  }
  open(me: Fighter) {
    // Told or interrupted, it counts as told: you heard the beginning.
    if (this.told && ++this.telling > 2) { this.telling = 0; this.fresh(me); }
    this.told = true;
    const t = this.tale;
    if (this.telling < 2) me.say(t[0]).say(t[1]).say(t[2]);
    else me.say(t[0], me.rng.chance(0.35)).say(t[1]).improvise();
  }
  counter(me: Fighter): Punch { return me.sting(0.1); }
  corner(me: Fighter): InputMask { return me.f.chinCap < 60 ? IN.CUTMAN : me.f.gasCap < 70 ? IN.WATER : IN.BURN; }
  /** She listens hard to beginnings. By the second punch she is finishing the sentence for you. */
  alert(me: Fighter): number { return me.hisNow.length < 2 ? 0.85 : me.hisNow.length === 2 ? 0.25 : 0.05; }
}

/** 8. Everything you know about him, he told you. */
export class Author implements Plan {
  private sold = 0;
  private want = 2;
  private bait: Punch = JAB;
  open(me: Fighter) {
    const k = me.phantom(), r = me.rng;
    if (me.bel[k] > 0.5 && this.sold >= this.want) {
      // You are looking at one punch. Show it to you, or do not bother.
      if (r.chance(0.5)) me.say(k, true);
      me.improvise();
      if (r.chance(0.65)) me.improvise();
      this.sold = 0; this.want = 1 + r.int(3);
      this.bait = r.chance(0.65) ? JAB : r.chance(0.5) ? BODY : CROSS;
      return;
    }
    this.sold++;
    me.say(this.bait);
    if (r.chance(0.35)) me.improvise();
  }
  follow(me: Fighter) {
    if (me.got === Got.LANDED && me.threw !== JAB && me.streak < 4 && me.rng.chance(0.6)) me.improvise();
  }
  counter(me: Fighter): Punch { return me.sting(0.08); }
  corner(me: Fighter): InputMask {
    if (me.f.chinCap < 60) return IN.CUTMAN;
    if (me.f.gasCap < 66) return IN.WATER;
    return me.f.nLanded < me.o.nLanded ? IN.BURN : IN.STUDY;
  }
}

/** The gym. One slow jab now and then. */
export class Pads implements Plan {
  open(me: Fighter) { me.say(JAB); }
  counter(): Punch { return JAB; }
}
