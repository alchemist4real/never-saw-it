import { clamp } from './dsp';
import type { Mixer } from './mixer';
import type { SoundId } from './recipes';

const SHOUTS: SoundId[] = ['shout0', 'shout1', 'shout2', 'shout3', 'shout4', 'shout5'];

/** Two loops and a temper. `heat` is how much of the hall is on its feet. */
export class Crowd {
  private low: GainNode; private up: GainNode; private tone: BiquadFilterNode;
  private lowSrc: AudioBufferSourceNode | null = null; private upSrc: AudioBufferSourceNode | null = null;
  heat = 0.12;
  /** Where it settles when nothing happens. */
  floor = 0.12;
  hush = 0;
  level = 1;
  private next = 0;
  private nextShout = 0;
  private gaspAt = -9;
  private roarAt = -99;

  constructor(private mx: Mixer, private rand: () => number) {
    const c = mx.ctx;
    this.low = c.createGain(); this.low.gain.value = 0; this.up = c.createGain(); this.up.gain.value = 0;
    this.tone = c.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 5000; this.tone.Q.value = 0.3;
    this.low.connect(this.tone); this.up.connect(this.tone); this.tone.connect(mx.bus.crowd);
  }
  private loop(id: SoundId, to: GainNode): AudioBufferSourceNode | null {
    const b = this.mx.bank.get(id); if (!b) return null;
    const s = this.mx.ctx.createBufferSource(); s.buffer = b; s.loop = true; s.connect(to);
    s.start(this.mx.ctx.currentTime, this.rand() * b.duration);
    return s;
  }
  update(now: number, alive: boolean): void {
    if (now < this.next) return;
    const dt = Math.min(0.3, now - this.next + 0.1); this.next = now + 0.1;
    if (this.level > 0 || this.lowSrc) {
      this.lowSrc ??= this.loop('murmur', this.low);
      this.upSrc ??= this.loop('excited', this.up);
    }
    this.heat += (this.floor - this.heat) * (1 - Math.exp(-dt / 3.8));
    const h = this.heat, q = 1 - this.hush, lv = this.level;
    this.low.gain.setTargetAtTime(lv * (0.1 + 0.13 * h) * (0.3 + 0.7 * q), now, 0.18);
    this.up.gain.setTargetAtTime(lv * 0.34 * h ** 1.7 * (0.08 + 0.92 * q), now, h > 0.5 ? 0.12 : 0.4);
    this.tone.frequency.setTargetAtTime(700 + (2200 + 5200 * h) * q, now, 0.3);
    if (alive && now > this.nextShout) {
      if (this.nextShout > 0 && this.hush < 0.5) {
        const far = this.rand();
        if (this.rand() < 0.24) this.mx.play('claps', 'crowd', 0.07 + 0.07 * h, 0.94 + this.rand() * 0.14, this.rand() * 1.6 - 0.8, 0, 0, 0);
        else this.mx.play(SHOUTS[Math.floor(this.rand() * 6)], 'crowd', (0.06 + 0.1 * h) * (1 - far * 0.55), 0.93 + this.rand() * 0.16, this.rand() * 1.7 - 0.85, 0, 1500 + 2500 * (1 - far), 0);
      }
      this.nextShout = now + (1.2 + this.rand() * 5.5) / (0.45 + h * 1.6);
    }
  }
  stir(by: number): void { this.heat = clamp(this.heat + by * (1 - this.hush * 0.7), 0, 1); }
  /** Near miss. */
  gasp(now: number, amt: number): void {
    this.stir(0.1 * amt);
    if (now - this.gaspAt < 2.4 || now - this.roarAt < 4) return;
    this.gaspAt = now;
    this.mx.play(this.rand() < 0.5 ? 'ooh0' : 'ooh1', 'crowd', 0.1 + 0.12 * amt, 0.95 + this.rand() * 0.1, 0, now + 0.09, 0, 1);
  }
  /** Something heavy landed. */
  groan(now: number, amt: number): void {
    this.stir(0.12 + 0.3 * amt);
    if (now - this.gaspAt < 1.6 || now - this.roarAt < 3) return;
    this.gaspAt = now;
    this.mx.play('ohh', 'crowd', 0.08 + 0.2 * amt, 0.96 + this.rand() * 0.09, 0, now + 0.07, 0, 1);
  }
  roar(now: number, vol = 0.6): void {
    this.heat = 1;
    if (now - this.roarAt < 2.5) return;
    this.roarAt = now; this.gaspAt = now;
    this.mx.play('roar', 'crowd', vol, 0.97 + this.rand() * 0.06, 0, now + 0.05, 0, 2);
  }
  dispose(): void { this.lowSrc?.stop(); this.upSrc?.stop(); }
}
