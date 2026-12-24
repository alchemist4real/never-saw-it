import type { Bank } from './bank';
import type { SoundId } from './recipes';

export type Bus = 'ring' | 'crowd' | 'head' | 'belief' | 'music' | 'ui';

/** A permanent channel strip. Only the buffer source is new per hit, so a flurry does not litter the heap. */
interface Strip { filt: BiquadFilterNode | null; gain: GainNode; pan: StereoPannerNode; src: AudioBufferSourceNode | null; bus: Bus | null; until: number; pri: number }

const OPEN_HZ = 20000;
/** Undo the makeup gain the spec forces on DynamicsCompressorNode (measured in tools/render-audio). */
const COMP_TRIM = 0.545;

export class Mixer {
  readonly bus: Record<Bus, GainNode>;
  /** Everything outside my skull: muffled when I am hurt, sucked out before a big shot. */
  readonly world: GainNode;
  readonly muffle: BiquadFilterNode;
  readonly duck: GainNode;
  readonly crowdDuck: GainNode;
  readonly musicTone: BiquadFilterNode;
  readonly musicVol: GainNode;
  readonly verb: ConvolverNode;
  readonly verbOut: GainNode;
  readonly master: GainNode;
  readonly out: AudioNode;
  readonly comp: DynamicsCompressorNode;
  private fx: Strip[] = [];
  private notes: Strip[] = [];

  constructor(readonly ctx: BaseAudioContext, readonly bank: Bank) {
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    const sum = g(), world = g(), crowdDuck = g(), duck = g(), master = g(), musicVol = g();
    const muffle = ctx.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = OPEN_HZ; muffle.Q.value = 0.3;
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = OPEN_HZ; tone.Q.value = 0.3;
    this.bus = { ring: g(), crowd: g(), head: g(), belief: g(), music: g(), ui: g() };
    const verb = ctx.createConvolver(); verb.normalize = false;
    const verbOut = g(0.5);

    this.bus.ring.connect(world); this.bus.crowd.connect(crowdDuck).connect(world);
    world.connect(muffle).connect(duck).connect(sum);
    // Everything but my own body goes through the duck, so the hole before a big shot is a real hole.
    this.bus.head.connect(sum); this.bus.ui.connect(sum); this.bus.belief.connect(duck);
    this.bus.music.connect(tone).connect(musicVol).connect(duck);
    const send = (n: AudioNode, v: number) => { const s = g(v); n.connect(s).connect(verb); };
    send(this.bus.ring, 0.13); send(musicVol, 0.3); send(this.bus.belief, 0.22);
    verb.connect(verbOut).connect(duck);

    // Slow glue that lets a glove's first few milliseconds through, then a soft ceiling that catches them.
    // The shaper sees half scale so it has 6 dB of its own headroom.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 10; comp.ratio.value = 3; comp.attack.value = 0.012; comp.release.value = 0.17;
    const trim = g(COMP_TRIM * 0.5 * 1.25), clip = ctx.createWaveShaper(), n = 2049, curve = new Float32Array(n);
    const top = 0.84, knee = 0.6;
    for (let i = 0; i < n; i++) {
      const x = ((i / (n - 1)) * 2 - 1) * 2, a = Math.abs(x);
      curve[i] = Math.sign(x) * (a < knee ? a : knee + (top - knee) * Math.tanh((a - knee) / (top - knee)));
    }
    clip.curve = curve; clip.oversample = '2x';
    sum.connect(master).connect(comp).connect(trim).connect(clip).connect(ctx.destination);

    this.world = world; this.muffle = muffle; this.duck = duck; this.crowdDuck = crowdDuck; this.musicTone = tone; this.musicVol = musicVol;
    this.verb = verb; this.verbOut = verbOut; this.master = master; this.out = clip; this.comp = comp;
    for (let i = 0; i < 26; i++) this.fx.push(this.strip(true));
    for (let i = 0; i < 20; i++) this.notes.push(this.strip(false));
  }
  private strip(filtered: boolean): Strip {
    const gain = this.ctx.createGain(), pan = this.ctx.createStereoPanner();
    let filt: BiquadFilterNode | null = null;
    if (filtered) { filt = this.ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.Q.value = 0.4; filt.connect(gain); }
    gain.connect(pan);
    return { filt, gain, pan, src: null, bus: null, until: 0, pri: 0 };
  }

  /**
   * Fire and forget. `at` is context time (0 = now), `lp` a lowpass in Hz (0 = open),
   * `dur` damps the sound early, `pri` decides who loses when the desk is full.
   */
  play(id: SoundId, bus: Bus, vol: number, rate = 1, pan = 0, at = 0, lp = 0, pri = 1, dur = 0): void {
    const b = this.bank.get(id);
    if (!b || vol < 0.0008) return;
    const now = this.ctx.currentTime;
    let t = Math.max(at, now);
    const s = this.pick(bus === 'music' ? this.notes : this.fx, now, pri);
    if (!s) return;
    if (s.src && s.until > now) {
      // Stolen: let the old one duck out for a few ms first.
      s.gain.gain.cancelScheduledValues(now); s.gain.gain.setTargetAtTime(0, now, 0.0015);
      s.src.stop(now + 0.008); t = Math.max(t, now + 0.008);
    }
    if (s.bus !== bus) { s.pan.disconnect(); s.pan.connect(this.bus[bus]); s.bus = bus; }
    const src = this.ctx.createBufferSource();
    src.buffer = b; src.playbackRate.value = rate;
    src.connect(s.filt ?? s.gain);
    s.filt?.frequency.setValueAtTime(lp || OPEN_HZ, t);
    s.gain.gain.cancelScheduledValues(t);
    s.gain.gain.setValueAtTime(vol, t);
    s.pan.pan.setValueAtTime(pan, t);
    let end = t + b.duration / rate;
    if (dur > 0 && t + dur + 0.25 < end) { s.gain.gain.setTargetAtTime(0, t + dur, 0.045); end = t + dur + 0.25; }
    src.start(t); src.stop(end + 0.01);
    s.src = src; s.until = end + 0.01; s.pri = pri;
  }
  private pick(pool: Strip[], now: number, pri: number): Strip | null {
    let best: Strip | null = null;
    for (const s of pool) {
      if (s.until <= now) { s.src = null; return s; }
      if (!best || s.pri < best.pri || (s.pri === best.pri && s.until < best.until)) best = s;
    }
    return best && best.pri <= pri ? best : null;
  }
  /** Silence whatever is ringing on a bus (scene cuts). */
  choke(bus: Bus, over = 0.03): void {
    const now = this.ctx.currentTime;
    for (const pool of [this.fx, this.notes]) for (const s of pool) if (s.bus === bus && s.src && s.until > now) {
      s.gain.gain.cancelScheduledValues(now); s.gain.gain.setTargetAtTime(0, now, over / 3);
      s.src.stop(now + over * 2); s.until = now + over * 2;
    }
  }
  /** Glide a parameter. tc in seconds. */
  to(p: AudioParam, v: number, tc: number, at = 0): void {
    p.setTargetAtTime(v, Math.max(at, this.ctx.currentTime), tc);
  }
  /** Drop every future move and glide from here. */
  cut(p: AudioParam, v: number, tc: number): void {
    const t = this.ctx.currentTime;
    p.cancelScheduledValues(t); p.setTargetAtTime(v, t, tc);
  }
  dispose(): void { this.out.disconnect(); for (const p of [this.fx, this.notes]) for (const s of p) { try { s.src?.stop(); } catch { /* never started */ } s.pan.disconnect(); } }
}
