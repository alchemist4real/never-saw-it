import type { FightResult, FightStats, FightView, FrameBus, FrameInfo, GameAudio, InputSource, Look, Match, Pov, Quality } from '../contracts';
import { Phase, other, type SimEvent, type SimState } from '../sim';
import { getSave } from './store';
import { LocalMatch } from './match';
import { onStageResize } from './orient';

export interface Bout {
  match: Match;
  looks: [Look, Look];
  southpaw: [boolean, boolean];
  names: [string, string];
  pov: Pov;
  /** Runs every frame before drawing (gym script, shadow recorder). */
  onFrame?(f: FrameInfo): void;
  /** Terminal. The replay has been shown and the photograph taken. */
  onResult?(r: FightResult): void;
  headline?(won: boolean | null): string;
}

const statsOf = (s: SimState, i: 0 | 1): FightStats => {
  const f = s.f[i];
  return { thrown: f.nThrown, landed: f.nLanded, read: f.nRead, feints: f.nFeints, bites: f.nBites, bestBits: f.bestBits, cards: f.card.slice() };
};

/**
 * Owns the canvas and the clock. Everything heavy arrives through import() so the first paint is
 * type on black, and each piece joins when it is ready.
 */
export class Director {
  private view: FightView | null = null;
  private viewP: Promise<FightView> | null = null;
  audio: GameAudio | null = null;
  input: InputSource | null = null;
  private bout: Bout | null = null;
  private token = 0;
  private raf = 0;
  private last = 0;
  private paused = false;
  private ending = 0;
  private slow = 0;
  private replaying = false;
  private subs = new Set<(f: FrameInfo) => void>();
  private scene: Parameters<GameAudio['scene']>[0] = 'menu';
  private ready = false;
  /** Simulating without drawing (fastForward). */
  private blind = false;
  readonly bus: FrameBus = { on: (cb) => { this.subs.add(cb); return () => { this.subs.delete(cb); }; } };

  constructor(private canvas: HTMLCanvasElement, private surface: HTMLElement) {
    onStageResize(this.resize);
    // Phones only let sound start inside a gesture, and only if the code is already here. So the module is
    // fetched early (see warm) and the first few touches all try, until one of them counts.
    let tries = 0;
    const unlock = () => {
      void this.loadAudio().then((a) => a.unlock());
      if (this.audio) { void this.audio.unlock(); tries++; }
      if (tries >= 4) for (const k of ['pointerdown', 'pointerup', 'keydown']) removeEventListener(k, unlock, true);
    };
    for (const k of ['pointerdown', 'pointerup', 'keydown']) addEventListener(k, unlock, true);
    // Test builds only: lets a headless browser play many seconds of a fight between two drawn frames.
    if (import.meta.env.VITE_DEBUG) (window as unknown as { nsi: Director }).nsi = this;
  }
  /** Run the current bout forward without waiting for the screen. */
  fastForward(seconds: number, input: () => number = () => 0): void {
    const real = this.input;
    if (real) this.input = { ...real, sample: () => input() | real.sample(), press: (m) => real.press(m), setEnabled: (o) => real.setEnabled(o), dispose: () => real.dispose(), lastDevice: real.lastDevice };
    cancelAnimationFrame(this.raf);
    for (let t = 0; t < seconds && this.bout && !this.replaying; t += 0.05) { this.blind = seconds - t > 2.5; this.last = 0; this.tick(50); cancelAnimationFrame(this.raf); }
    this.blind = false;
    this.input = real;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private resize = () => this.view?.resize();
  private quality(): Quality {
    const q = getSave().settings.quality;
    if (q !== 'auto') return q;
    const coarse = matchMedia('(pointer: coarse)').matches;
    const mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
    return coarse ? (mem <= 4 ? 'low' : 'medium') : 'high';
  }

  loadView(): Promise<FightView> {
    return (this.viewP ??= import('../view').then(async (m) => (this.view = await m.createView(this.canvas, { quality: this.quality() }))));
  }
  private audioP: Promise<GameAudio> | null = null;
  loadAudio(): Promise<GameAudio> {
    return (this.audioP ??= import('../audio').then((m) => {
      const a = m.createAudio();
      this.audio = a;
      this.applySettings();
      a.scene(this.scene);
      return a;
    }));
  }
  async loadInput(): Promise<InputSource> {
    if (!this.input) { const m = await import('../input'); this.input ??= m.createInput(this.surface); }
    return this.input;
  }
  applySettings(): void {
    const s = getSave().settings;
    this.audio?.setVolume(s.master, s.music);
    this.view?.setQuality(this.quality());
  }
  setScene(s: Parameters<GameAudio['scene']>[0]): void { this.scene = s; this.audio?.scene(s); }

  /** Put a bout on. Resolves once the fighters are standing there. */
  async stage(b: Bout): Promise<void> {
    const mine = ++this.token;
    this.stop();
    this.bout = b; this.ending = 0; this.slow = 0; this.replaying = false; this.ready = false;
    const [view] = await Promise.all([this.loadView(), b.match.mySide === null ? null : this.loadInput()]);
    if (mine !== this.token) return;
    view.setPov(b.pov);
    await view.setFighters(b.looks, b.southpaw);
    if (mine !== this.token) return;
    this.ready = true; this.paused = false;
    this.input?.setEnabled(b.match.mySide !== null);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  pause(on: boolean): void {
    // A live opponent does not wait for you.
    if (this.bout && !(this.bout.match instanceof LocalMatch) && on) return;
    this.paused = on;
    this.input?.setEnabled(!on && this.bout?.match.mySide !== null);
  }

  stop(): void { cancelAnimationFrame(this.raf); this.raf = 0; }
  /** Drop the bout entirely (leaving a fight). */
  clear(): void { this.token++; this.stop(); this.bout?.match.dispose(); this.bout = null; }

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    const b = this.bout, view = this.view;
    if (!b || !view || !this.ready || this.replaying) { this.last = now; return; }
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const m = b.match;
    let alpha = 1, events: SimEvent[] = [];
    if (!this.paused) {
      if (m instanceof LocalMatch && m.mySide !== null && this.slow > 0) {
        // A perfect lie bends time for a moment. Only offline: online, both clocks are sacred.
        this.slow -= dt;
        m.timeScale = this.slow > 0 ? 0.28 : 1;
      }
      const r = m.advance(dt, () => this.input?.sample() ?? 0);
      alpha = r.alpha; events = r.events;
    }
    const f: FrameInfo = { prev: m.prev, cur: m.cur, alpha, events, dt: this.paused ? 0 : dt, mySide: m.mySide };
    for (const e of events) {
      if (e.k === 'hit' && e.bits >= 4.3 && e.result !== 'block' && !getSave().settings.reducedMotion) this.slow = 0.42;
      if (e.k === 'over') this.ending = 0.0001;
      if (e.k === 'corner') this.setScene('corner');
      if (e.k === 'bell' && e.start) this.setScene('fight');
    }
    b.onFrame?.(f);
    if (!this.blind) view.frame(f);
    if (m.mySide !== null || this.scene !== 'menu') this.audio?.frame(f);
    this.subs.forEach((cb) => cb(f));

    if (this.ending > 0 && b.onResult) {
      this.ending += dt;
      const ko = m.cur.method === 'KO' || m.cur.method === 'TKO';
      if (this.ending > (ko ? 1.6 : 2.4)) { this.ending = 0; void this.finish(b, m.cur, ko); }
    }
  };

  private async finish(b: Bout, s: SimState, ko: boolean): Promise<void> {
    const mine = this.token;
    this.input?.setEnabled(false);
    let photo: Blob | null = null;
    if (ko && this.view) {
      this.replaying = true;
      this.setScene('replay');
      photo = await this.view.playKnockout().catch(() => null);
      this.replaying = false;
    }
    if (mine !== this.token) return;
    const side = b.match.mySide ?? 0;
    const won = s.winner === null ? null : s.winner === side;
    const kd = s.lastKd;
    b.onResult?.({
      won, method: s.method ?? 'DRAW', round: s.round, time: Math.round((s.roundTicks - s.clock) / 60), mySide: side,
      kd: kd && ko && kd.by !== other(s.winner ?? 0) ? { punch: kd.punch, p: kd.p, bits: kd.bits, top: kd.top, topP: kd.topP, setup: kd.setup } : null,
      stats: [statsOf(s, 0), statsOf(s, 1)], photo, names: b.names, headline: b.headline?.(won) ?? '',
    });
  }

  get phase(): Phase | null { return this.bout?.match.cur.phase ?? null; }
}
