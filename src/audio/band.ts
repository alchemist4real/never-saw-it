import { clamp } from './dsp';
import type { Mixer } from './mixer';
import { hz } from './notes';
import type { SoundId } from './recipes';

export type Tune = 'off' | 'menu' | 'corner' | 'fight' | 'paper';

/** A chord: bass root, the scale the horn may use, and a two- or three-note shell for the vibes. */
interface Chord { root: number; fifth: number; third: number; tones: number[]; shell: number[] }
const ch = (root: number, third: number, fifth: number, shell: number[]): Chord => ({ root, third: root + third, fifth: root + fifth, tones: [root % 12, (root + third) % 12, (root + fifth) % 12], shell });
const Dm = ch(38, 3, 7, [53, 59, 64]);   // Dm6/9: F B E
const Gm = ch(43, 3, 7, [58, 65, 69]);   // Gm9
const Eh = ch(40, 3, 6, [55, 62, 65]);   // E half-diminished
const A7 = ch(33, 4, 7, [55, 61, 70]);   // A7b9
const Bb = ch(34, 4, 7, [57, 62, 65]);   // Bbmaj7
const Am = ch(33, 3, 7, [55, 60, 64]);
const D7 = ch(38, 4, 7, [54, 60, 63]);   // D7b9
const DM = ch(38, 4, 7, [54, 59, 64]);   // D69: the sun comes up
const A = [Dm, Dm, Gm, Gm, Eh, A7, Dm, A7], B = [Bb, Bb, Am, D7, Gm, Eh, A7, A7];
const FORM = [...A, ...A, ...B, ...A];
/** D harmonic minor from D4, two octaves. */
const SCALE = [62, 64, 65, 67, 69, 70, 73, 74, 76, 77, 79, 81, 82];

/** Horn phrases: [beat, scale step, length]. Long notes and long rests; the room is the third player. */
type Line = [number, number, number][];
const LINES: Line[] = [
  [[0.67, 4, 0.33], [1, 6, 0.67], [1.67, 7, 2.1], [4.67, 5, 0.33], [5, 4, 1.8]],
  [[1.67, 9, 0.33], [2, 8, 0.67], [2.67, 7, 0.6], [3.67, 4, 2.6]],
  [[0, 4, 1.6], [1.67, 5, 0.33], [2, 4, 0.67], [2.67, 2, 2.4]],
  [[2, 7, 0.67], [2.67, 8, 0.33], [3, 9, 1.67], [4.67, 8, 0.33], [5, 6, 0.67], [5.67, 7, 1.9]],
  [[1, 2, 0.67], [1.67, 4, 0.33], [2, 5, 1.67], [3.67, 4, 3]],
];

/** Muted horn: one buzzing source behind a Harmon mute, always there, breathing only when told to. */
class Horn {
  private osc: OscillatorNode; private vib: OscillatorNode; private vibAmt: GainNode; private amp: GainNode; private wah: BiquadFilterNode;
  constructor(mx: Mixer) {
    const c = mx.ctx;
    this.osc = c.createOscillator(); this.osc.type = 'sawtooth'; this.osc.frequency.value = 440;
    this.vib = c.createOscillator(); this.vib.frequency.value = 5.1; this.vibAmt = c.createGain(); this.vibAmt.gain.value = 0;
    this.vib.connect(this.vibAmt).connect(this.osc.detune);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 520; hp.Q.value = 0.6;
    this.wah = c.createBiquadFilter(); this.wah.type = 'peaking'; this.wah.frequency.value = 1500; this.wah.Q.value = 2.6; this.wah.gain.value = 15;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3300; lp.Q.value = 0.8;
    this.amp = c.createGain(); this.amp.gain.value = 0;
    const p = c.createStereoPanner(); p.pan.value = 0.22;
    this.osc.connect(hp).connect(this.wah).connect(lp).connect(this.amp).connect(p).connect(mx.bus.music);
    this.osc.start(); this.vib.start();
  }
  note(t: number, midi: number, d: number, v: number, tied: boolean): void {
    const f = hz(midi), a = this.amp.gain;
    // Scoop into it from below, straight tone first, vibrato only once the note has settled.
    if (!tied) this.osc.frequency.setValueAtTime(f * 0.95, t);
    this.osc.frequency.setTargetAtTime(f, t, tied ? 0.012 : 0.03);
    this.vibAmt.gain.setTargetAtTime(0, t, 0.02);
    if (d > 0.7) this.vibAmt.gain.setTargetAtTime(17, t + 0.42, 0.25);
    this.wah.frequency.setTargetAtTime(1250, t, 0.01); this.wah.frequency.setTargetAtTime(1750, t + 0.05, 0.14);
    a.setTargetAtTime(v, t, 0.022); a.setTargetAtTime(v * 0.62, t + 0.12, 0.3);
    a.setTargetAtTime(0, t + d * 0.94, d > 0.8 ? 0.13 : 0.03);
  }
  hush(now: number): void { this.amp.gain.cancelScheduledValues(now); this.amp.gain.setTargetAtTime(0, now, 0.05); }
  dispose(): void { this.osc.stop(); this.vib.stop(); }
}

/** The house trio, and the pulse under a fight. Pull it along with pump(). */
export class Band {
  tune: Tune = 'off';
  /** Fight inputs, 0..1 and -1..1. */
  pace = 0; mood = 0; late = false; playing = false;
  /** Did the person at this device win? Colours the coda. */
  won: boolean | null = null;
  /** Fired on every sixteenth of the fight pulse. */
  onSixteenth: ((at: number, len: number) => void) | null = null;
  private horn: Horn | null = null;
  private t = 0; private n = 0; private bpm = 66;
  private phrase: Line | null = null; private phraseBar = 0; private shift = 0;

  constructor(private mx: Mixer, private rand: () => number) {}

  start(tune: Tune): void {
    if (this.tune === tune) return;
    const now = this.mx.ctx.currentTime;
    this.mx.choke('music', tune === 'off' ? 0.5 : 0.25);
    this.horn?.hush(now);
    this.tune = tune; this.n = 0; this.t = now + (tune === 'menu' ? 0.35 : 0.12); this.phrase = null; this.phraseBar = -1;
    this.bpm = tune === 'menu' ? 66 : tune === 'corner' ? 74 : tune === 'paper' ? 104 : 88;
    if (tune === 'menu' || tune === 'paper') this.horn ??= new Horn(this.mx);
  }

  pump(now: number): void {
    if (this.tune === 'off') return;
    // Woken late: skip what was missed, never machine-gun it.
    if (this.t < now - 0.15) { const s = this.stepLen(); const k = Math.ceil((now - this.t) / s); this.t += k * s; this.n += k; }
    const ahead = this.tune === 'fight' ? 0.11 : 0.4;
    while (this.t < now + ahead) {
      if (this.tune === 'menu') this.jazz(this.t, true);
      else if (this.tune === 'corner') this.jazz(this.t, false);
      else if (this.tune === 'fight') this.pulse(this.t);
      else if (this.tune === 'paper') this.press(this.t);
      this.t += this.stepLen(); this.n++;
    }
  }
  /** Jazz runs on swung eighths, the pulse on sixteenths, the press on straight eighths. */
  private stepLen(): number {
    const beat = 60 / this.bpm;
    if (this.tune === 'fight') return beat / 4;
    if (this.tune === 'paper') return beat / 2;
    return this.n % 2 ? beat * 0.36 : beat * 0.64;
  }
  private hit(id: SoundId, v: number, t: number, pan = 0, rate = 1, dur = 0): void { this.mx.play(id, 'music', v * (0.9 + this.rand() * 0.2), rate * (0.99 + this.rand() * 0.02), pan, t, 0, 1, dur); }
  private bass(midi: number, v: number, t: number, dur: number): void {
    const [id, root]: [SoundId, number] = midi < 37 ? ['bassA', 33] : midi < 44 ? ['bassE', 40] : ['bassB', 47];
    this.mx.play(id, 'music', v, 2 ** ((midi - root) / 12) * (1 + (this.rand() - 0.5) * 0.003), -0.12, t + (this.rand() - 0.4) * 0.012, 0, 2, dur);
  }
  private vibes(midi: number, v: number, t: number): void {
    const low = midi < 63; this.mx.play(low ? 'vibeA' : 'vibeB', 'music', v, 2 ** ((midi - (low ? 57 : 69)) / 12), 0, t, 0, 1);
  }

  private jazz(t: number, full: boolean): void {
    const r = this.rand, bar = Math.floor(this.n / 8), e = this.n % 8, beat = e >> 1, on = (e & 1) === 0, len = 60 / this.bpm;
    const form = full ? FORM : [Dm, Gm, Dm, A7];
    const c = form[bar % form.length], nx = form[(bar + 1) % form.length], section = Math.floor((bar % 32) / 8);
    const walk = full && section === 2;

    // Brushes: a circle on every beat, a lift on two and four.
    if (on) this.hit('swirl', beat & 1 ? 0.12 : 0.085, t, beat & 1 ? 0.3 : 0.1, 0.92 / len * 0.98);
    if (on && beat & 1) { this.hit('brush0', full ? 0.13 : 0.1, t, 0.2); this.hit('hat', 0.07, t, 0.35); }
    if (!on && beat === 3 && r() < 0.3) this.hit('brush1', 0.07, t, 0.2);
    if (walk && (on || beat & 1)) this.hit('ride', on ? 0.13 : 0.08, t, -0.35);
    if (on && beat === 0 && r() < 0.7) this.hit('kick', 0.12, t);

    // Bass: two to the bar, walking in the bridge.
    if (on) {
      if (walk) {
        const near = nx.root + (r() < 0.5 ? 1 : -1);
        this.bass([c.root, c.third, c.fifth, near][beat], 0.34, t, len * 0.92);
      } else if (beat === 0) this.bass(c.root, 0.37, t, len * 1.85);
      else if (beat === 2) this.bass(r() < 0.75 ? c.fifth : c.third, 0.31, t, len * 1.7);
    } else if (!walk && beat === 3 && r() < 0.45) this.bass(nx.root + (r() < 0.6 ? -1 : 2), 0.26, t, len * 0.33);

    // Vibes: one soft shell, sometimes late, often not at all.
    if ((e === 0 && r() < 0.62) || (e === 3 && r() < 0.22)) {
      const v = full ? 0.2 : 0.14;
      for (let i = 0; i < c.shell.length; i++) this.vibes(c.shell[i], v * (1 - i * 0.12), t + i * (0.018 + r() * 0.02));
    }
    if (!full || !this.horn) return;

    // Horn: sits out the first eight, then speaks two bars and listens for two.
    if (e === 0 && bar % 4 === 0 && (bar >= 8 || bar === 4)) {
      if (!this.phrase || r() < 0.55) { this.phrase = LINES[Math.floor(r() * LINES.length)]; this.shift = 0; }
      else this.shift = r() < 0.5 ? -1 : 1; // Say it again, a step away.
      this.phraseBar = bar;
      const beatAt = (b: number) => { const w = Math.floor(b), f = b - w; return t + (w + (f > 0.5 ? 0.64 : f)) * len; };
      const line = this.phrase; let prevEnd = -1;
      for (let i = 0; i < line.length; i++) {
        const [b, s, d] = line[i]; const on2 = form[(bar + Math.floor(b / 4)) % form.length];
        let m = SCALE[clamp(s + this.shift, 0, SCALE.length - 1)];
        if (d > 1.5) m = snapTo(m, on2.tones);
        this.horn.note(beatAt(b) + 0.015, m, d * len, 0.085 + 0.02 * r(), Math.abs(b - prevEnd) < 0.05);
        prevEnd = b + d;
      }
    }
  }

  /** The pulse: no tune, only a floor that tilts with the fight. */
  private pulse(t: number): void {
    const s = this.n % 16, r = this.rand, len = 60 / this.bpm / 4;
    if (s % 4 === 0) this.bpm += (clamp(80 + 52 * this.pace + (this.late ? 10 : 0), 76, 140) - this.bpm) * 0.22;
    if (!this.playing) return;
    this.onSixteenth?.(t, len);
    const p = this.pace, m = this.mood, v = 0.5 + 0.5 * p;
    if (s === 0) this.hit('kick', 0.27 * v, t);
    if (s === 8 && p > 0.25) this.hit('kick', 0.17 * v, t);
    if (s === 4 || s === 12) { this.hit('brush0', 0.17 * v, t, 0.2); if (p > 0.4) this.hit('hat', 0.08, t, 0.35); }
    if (p > 0.5 && s % 4 === 2) this.hit('ride', 0.07 * p, t, -0.35);
    if (p > 0.65 && s % 2 === 1 && r() < 0.25) this.hit('brush1', 0.07 * p, t, 0.2);
    const bar = Math.floor(this.n / 16) % 4;
    if (m < -0.25) {
      // Going badly: a semitone that will not resolve, and a tom like a door.
      if (s === 0) this.bass(38, 0.26 * v, t, len * 5);
      if (s === 6) this.bass(39, 0.21 * v, t, len * 5);
      if (s === 14 && bar & 1) this.bass(37, 0.19 * v, t, len * 2);
      if (s === 10 || (s === 13 && p > 0.4)) this.hit('tom', 0.17 * v, t, -0.2, 0.86);
    } else if (m > 0.25) {
      // Going well: it walks.
      const line = [38, 45, 48, 45, 38, 41, 43, 44];
      if (s % 8 === 0 || (p > 0.35 && s % 4 === 0)) this.bass(line[((bar & 1) * 4 + (s >> 2)) % 8], 0.25 * v, t, len * 3.4);
      if (s === 15 && r() < 0.4) this.bass(37, 0.14 * v, t, len);
    } else {
      if (s === 0) this.bass(38, 0.26 * v, t, len * 5);
      if (s === 6) this.bass(38, 0.16 * v, t, len * 1.6);
      if (s === 10) this.bass(bar === 3 ? 43 : 41, 0.21 * v, t, len * 3);
      if (s === 14 && bar === 3) this.bass(36, 0.19 * v, t, len * 2);
    }
    if (this.late && s % 2 === 0) this.hit('tom', 0.1 + 0.05 * (s / 16), t, -0.2, 0.9 + (s >> 2) * 0.05);
  }

  /** Two bars of a flatbed press, a small coda, then the press goes on next door while you read. */
  private press(t: number): void {
    const bar = Math.floor(this.n / 8), s = this.n % 8, len = 60 / this.bpm, away = bar >= 2 ? 0.13 : 1;
    if (bar === 1 && s >= 2) this.bpm = Math.max(62, this.bpm * 0.93);
    if (bar === 5 && s === 0) this.bpm = 96;
    if (bar < 2 || bar >= 7) {
      const d = bar >= 7 ? 0 : 1, k = (id: SoundId, v: number, pan: number, rate = 1) => this.mx.play(id, 'music', v * away * (0.92 + this.rand() * 0.16), rate, pan, t, d ? 0 : 900, 1);
      if (s === 0) k('ui_press', 0.62, 0, 0.94); if (s === 4) k('ui_press', 0.4, 0, 1.06);
      if (s === 1 || s === 5) k('ratchet', 0.24, -0.4); if (s === 7) k('ratchet', 0.16, -0.4, 1.12);
      if (s === 2 || s === 6) k('roller', 0.26, 0.35); if (s === 3) k('paper', 0.26, 0.5); if (s === 6 && bar < 2) k('key0', 0.12, 0.1);
      return;
    }
    if (bar === 2 && s === 0) {
      const good = this.won !== false, c1 = good ? Gm : Bb, c2 = A7, c3 = good ? DM : Dm;
      const put = (c: Chord, at: number, v: number) => { this.bass(c.root, 0.46, at, len * 1.9); for (let i = 0; i < 3; i++) this.vibes(c.shell[i], v, at + 0.02 + i * 0.05); this.hit('swirl', 0.12, at, 0.2, 0.7); };
      put(c1, t, 0.15); put(c2, t + len * 2, 0.15); put(c3, t + len * 4.15, 0.18);
      this.hit('ride', 0.12, t + len * 4.15, -0.3); this.vibes(good ? 78 : 77, 0.08, t + len * 5.2);
      if (this.horn) {
        const a: [number, number, number][] = good ? [[0.67, 74, 0.33], [1, 70, 0.9], [2, 73, 0.6], [2.67, 76, 1.2], [4.2, 78, 2.8]] : [[0.67, 74, 0.33], [1, 77, 0.9], [2, 76, 0.6], [2.67, 73, 1.2], [4.2, 74, 2.8]];
        for (const [b, m, d] of a) this.horn.note(t + b * len, m, d * len, 0.1, false);
      }
    }
  }
  dispose(): void { this.horn?.dispose(); }
}

function snapTo(m: number, tones: number[]): number {
  for (let d = 0; d < 6; d++) { if (tones.includes((((m - d) % 12) + 12) % 12)) return m - d; if (tones.includes((m + d) % 12)) return m + d; }
  return m;
}
