import { ALL, GROUPS, RECIPES, type Group, type Sound, type SoundId } from './recipes';

/**
 * Buffers are made once, off the main thread, in the order the evening needs them.
 * A sound that is not ready yet is simply not heard; it is never worth a dropped frame.
 */
export class Bank {
  private have = new Map<SoundId, AudioBuffer>();
  private queue: SoundId[] = [];
  private busy: SoundId | null = null;
  private worker: Worker | null = null;
  private gen: Generator<void, Sound> | null = null;
  private timer = 0;
  private watchdog = 0;
  private dead = false;
  onReady: ((id: SoundId) => void) | null = null;

  constructor(private ctx: BaseAudioContext, offThread = true) {
    if (offThread && typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./bank.worker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (e: MessageEvent<{ id: SoundId } & Sound>) => this.done(e.data.id, e.data);
        this.worker.onerror = () => this.fallback();
      } catch { this.worker = null; }
    }
  }
  get(id: SoundId): AudioBuffer | null { return this.have.get(id) ?? null; }
  get pending(): number { return this.queue.length + (this.busy ? 1 : 0); }

  /** Move these groups to the front, in order. */
  want(...groups: Group[]): void {
    const first: SoundId[] = [];
    for (const g of groups) for (const id of GROUPS[g]) if (!this.have.has(id) && id !== this.busy) first.push(id);
    const s = new Set(first);
    this.queue = first.concat(this.queue.filter((x) => !s.has(x)));
    this.next();
  }
  /** Blocking build, for offline rendering and tiny sounds needed at once. */
  now(ids: readonly SoundId[] = ALL): void {
    for (const id of ids) {
      if (this.have.has(id)) continue;
      const g = RECIPES[id](this.ctx.sampleRate); let n = g.next(); while (!n.done) n = g.next();
      this.store(id, n.value as Sound);
    }
  }
  private store(id: SoundId, s: Sound): void {
    const b = this.ctx.createBuffer(s.ch.length, s.ch[0].length, s.sr);
    for (let c = 0; c < s.ch.length; c++) b.copyToChannel(s.ch[c] as Float32Array<ArrayBuffer>, c);
    this.have.set(id, b);
    this.onReady?.(id);
  }
  private done(id: SoundId, s: Sound): void {
    if (this.dead) return;
    clearTimeout(this.watchdog);
    if (!this.have.has(id)) this.store(id, s);
    if (this.busy === id) this.busy = null;
    this.next();
  }
  private next(): void {
    if (this.busy || this.dead) return;
    while (this.queue.length && this.have.has(this.queue[0])) this.queue.shift();
    const id = this.queue.shift();
    if (!id) return;
    this.busy = id;
    if (this.worker) {
      this.worker.postMessage({ id, sr: this.ctx.sampleRate });
      // Some WebViews accept a module worker and then never start it.
      this.watchdog = window.setTimeout(() => this.fallback(), 12000);
    } else { this.gen = RECIPES[id](this.ctx.sampleRate); this.slice(); }
  }
  private fallback(): void {
    if (this.dead || !this.worker) return;
    clearTimeout(this.watchdog);
    this.worker.terminate(); this.worker = null;
    if (this.busy) { this.queue.unshift(this.busy); this.busy = null; }
    this.next();
  }
  /** No worker: a few milliseconds at a time, between frames. */
  private slice = (): void => {
    if (this.dead || !this.gen || !this.busy) return;
    const t = performance.now();
    let n = this.gen.next();
    while (!n.done && performance.now() - t < 4) n = this.gen.next();
    if (n.done) { this.gen = null; this.done(this.busy, n.value as Sound); }
    else this.timer = window.setTimeout(this.slice, 16);
  };
  dispose(): void {
    this.dead = true;
    clearTimeout(this.timer); clearTimeout(this.watchdog);
    this.worker?.terminate(); this.worker = null;
    this.queue.length = 0; this.have.clear();
  }
}
