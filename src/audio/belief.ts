import { clamp, smooth } from './dsp';
import type { Mixer } from './mixer';
import { NOTE } from './notes';

/**
 * The sound of being believed.
 *
 * Five quiet bowed notes, one per punch. While he does not know, they are a loose, slightly sour
 * cluster under a clock that cannot keep time. As he makes his mind up all five slide onto the one
 * punch he expects, the beating between them slows and stops, and the clock locks to the bar.
 * Order you can hear is a lie that is ready to be told.
 */
export class Belief {
  private osc: OscillatorNode[] = [];
  private amp: GainNode[] = [];
  private high: OscillatorNode;
  private highAmp: GainNode;
  private tone: BiquadFilterNode;
  private bow: GainNode;
  private clock: GainNode;
  private next = 0;
  private quietUntil = 0;
  private novelty = 0;
  private top = 0;
  private wasRipe = false;
  private lastGlass = -9;
  private stepN = 0;
  /** Lifted a little as the hall gets louder, so it stays just above it. */
  over = 1;
  /** 0 = no idea .. 1 = certain. Smoothed. */
  lock = 0;
  /** Tension captured when I threw against the belief; spent on the hit. */
  armed = 0;
  private armedUntil = 0;

  constructor(private mx: Mixer, private rand: () => number) {
    const c = mx.ctx, t = c.currentTime;
    this.tone = c.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 700; this.tone.Q.value = 0.8;
    this.bow = c.createGain(); this.bow.gain.value = 0;
    this.clock = c.createGain(); this.clock.gain.value = 1;
    // Bow near the bridge on a harmonic: weak fundamental, glassy upper partials.
    const wave = c.createPeriodicWave(new Float32Array(8), new Float32Array([0, 1, 0.42, 0.3, 0.12, 0.1, 0.04, 0.03]));
    for (let i = 0; i < 5; i++) {
      const o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner();
      o.setPeriodicWave(wave); o.frequency.value = NOTE[i]; g.gain.value = 0; p.pan.value = (i - 2) * 0.22;
      o.connect(g).connect(p).connect(this.tone); o.start(t);
      this.osc.push(o); this.amp.push(g);
    }
    this.high = c.createOscillator(); this.highAmp = c.createGain(); this.highAmp.gain.value = 0;
    this.high.connect(this.highAmp).connect(this.tone); this.high.start(t);
    this.tone.connect(this.bow).connect(mx.bus.belief);
  }

  /** ~20 Hz. `p` his distribution over my next punch; readAt/halfAt his own thresholds, so ripe means ripe for him. */
  update(now: number, p: ArrayLike<number>, readAt: number, halfAt: number, on: boolean): void {
    if (now < this.next) return;
    const dt = Math.min(0.2, now - this.next + 0.05);
    this.next = now + 0.05;
    let top = 0; for (let i = 1; i < 5; i++) if (p[i] > p[top]) top = i;
    const raw = on ? smooth(halfAt * 0.85, readAt * 1.12, p[top]) : 0;
    if (top !== this.top && raw > 0.2) this.novelty = 1;
    if (Math.abs(raw - this.lock) > 0.2) this.novelty = Math.max(this.novelty, 0.8);
    this.top = top;
    this.lock += (raw - this.lock) * Math.min(1, dt * 9);
    this.novelty *= Math.exp(-dt / 2.2);
    const ripe = on && p[top] >= readAt;
    if (ripe && !this.wasRipe && now - this.lastGlass > 2.2 && now > this.quietUntil) {
      this.lastGlass = now; this.novelty = 1;
      this.mx.play('glass', 'belief', 0.075, (NOTE[top] * 2) / 880, 0, 0, 0, 1);
    }
    this.wasRipe = ripe || (this.wasRipe && p[top] > readAt * 0.86 && on);

    const L = this.lock, tc = 0.07, hold = now < this.armedUntil;
    if (hold) return; // The string is being bent: leave it alone.
    const goal = NOTE[top];
    for (let i = 0; i < 5; i++) {
      const sour = (1 - L) * (i % 2 ? 26 : -31) + (i - 2) * 1.1;
      const f = NOTE[i] * (goal / NOTE[i]) ** smooth(0.25, 0.85, L) * 2 ** ((-2 * (1 - L)) / 12 + sour / 1200);
      this.osc[i].frequency.setTargetAtTime(f, now, tc);
      this.amp[i].gain.setTargetAtTime(0.1 + 0.55 * p[i], now, tc);
    }
    this.high.frequency.setTargetAtTime(goal * 3, now, tc);
    this.highAmp.gain.setTargetAtTime(0.16 * smooth(0.7, 1, L), now, 0.15);
    this.tone.frequency.setTargetAtTime(600 + 2300 * L * L, now, 0.1);
    // Attention fades when nothing changes; it never becomes furniture.
    const presence = 0.34 + 0.66 * this.novelty;
    const vol = now < this.quietUntil ? 0 : 0.085 * (0.22 * L + 0.78 * smooth(0.06, 1, L)) * presence * this.over;
    this.bow.gain.setTargetAtTime(vol, now, vol > 0 ? 0.12 : 0.05);
  }

  /** Called by the drummer on every sixteenth of the fight pulse. */
  tick(at: number, sixteenth: number): void {
    const L = this.lock; this.stepN++;
    if (L < 0.07 || at < this.quietUntil || at < this.armedUntil) return;
    const locked = L > 0.72;
    if (!locked && (this.stepN & 1)) return;
    if (this.rand() > 0.4 + L) return;
    const loose = (1 - L) ** 1.3;
    const t = at + (this.rand() - 0.3) * loose * sixteenth * 1.7;
    const tock = this.stepN & 2;
    const v = (0.03 + 0.085 * L) * (0.45 + 0.55 * this.novelty) * (locked && this.stepN & 1 ? 0.4 : 1) * (1 - loose * 0.5 * this.rand()) * this.over;
    this.mx.play(tock ? 'tick1' : 'tick0', 'belief', v, 1 + (this.rand() - 0.5) * loose * 0.5, tock ? 0.16 : -0.16, t, 0, 0);
  }

  /** He knew. The bolt goes home and everything stops. */
  read(now: number, hard: boolean): void {
    this.choke(now, hard ? 0.55 : 0.2);
    this.mx.play(hard ? 'lock' : 'half', 'belief', hard ? 0.42 : 0.2, 1, 0, 0, 0, 3);
  }
  /** I am throwing something he does not expect: bend the string for as long as the punch travels. */
  bend(now: number, windup: number): void {
    this.armed = this.lock;
    if (this.lock < 0.25) return;
    this.armedUntil = now + windup + 0.05;
    this.wasRipe = false;
    for (const o of this.osc) o.frequency.setTargetAtTime(NOTE[this.top] * 1.5, now + windup * 0.25, windup * 0.45);
    this.bow.gain.setTargetAtTime(0.12 * this.lock, now, windup * 0.5);
    this.tone.frequency.setTargetAtTime(4200, now, windup * 0.6);
  }
  /** It landed. */
  snap(now: number, bits: number): void {
    const a = this.armed; this.release(now);
    if (a < 0.25) return;
    this.choke(now, 0.6);
    this.mx.play('snap', 'belief', 0.5 * a * clamp(bits / 4, 0.3, 1), 0.92 + this.rand() * 0.16, 0, 0, 0, 3);
  }
  release(now: number): void { this.armed = 0; this.armedUntil = now; }
  /** He bit on a feint: the lean before the fall. */
  bit(now: number): void {
    this.novelty = 1; this.lock = Math.max(this.lock, 0.8);
    this.mx.play('half', 'belief', 0.22, 1.35, 0.1, 0, 0, 2); this.mx.play('half', 'belief', 0.16, 1.8, -0.1, now + 0.07, 0, 2);
  }
  private choke(now: number, forS: number): void {
    this.quietUntil = now + forS;
    this.bow.gain.cancelScheduledValues(now); this.bow.gain.setTargetAtTime(0, now, 0.006);
  }
  stop(now: number): void { this.lock = 0; this.armed = 0; this.armedUntil = 0; this.wasRipe = false; this.bow.gain.setTargetAtTime(0, now, 0.05); }
  dispose(): void { for (const o of this.osc) o.stop(); this.high.stop(); }
}
