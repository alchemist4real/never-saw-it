import { emWidth } from '../kit/measure';
import { loadFonts } from '../fonts';

/**
 * The fighter's name in standing type. It stands while he stands: every letter is a share of his chin,
 * leans as that share goes, and falls over when it is spent. Letters above the cap are never getting up.
 */
export class StandingName {
  private letters: HTMLElement[] = [];
  private lean: number[] = [];
  private state: number[] = [];
  private shown = 1;
  private ro: ResizeObserver;
  private dead = false;
  constructor(private el: HTMLElement, text: string) {
    el.textContent = '';
    for (const c of Array.from(text)) {
      const s = document.createElement('span');
      s.textContent = c;
      el.append(s);
      this.letters.push(s); this.lean.push(-1); this.state.push(-1);
    }
    const fit = () => {
      const box = el.parentElement!, max = parseFloat(getComputedStyle(el).getPropertyValue('--max')) || 40;
      const w = box.clientWidth;
      if (w && !this.dead) el.style.fontSize = `${Math.min(max, w / (emWidth(text) + 0.1 + 0.02 * this.letters.length)).toFixed(1)}px`;
    };
    fit();
    this.ro = new ResizeObserver(fit);
    this.ro.observe(el.parentElement!);
    void loadFonts().then(fit);
  }
  /** chin, cap: 0..1. down: flat on the floor, all of it. */
  set(chin: number, cap: number, down: boolean, dt: number): void {
    const want = down ? 0 : chin;
    // Falls at once, gets up slowly enough to notice.
    this.shown = want < this.shown ? want : Math.min(want, this.shown + dt * 0.8);
    const n = this.letters.length;
    for (let i = 0; i < n; i++) {
      const share = Math.max(0, Math.min(1, this.shown * n - i));
      const st = share <= 0.02 ? (cap * n - i < 0.35 ? 2 : 1) : 0;
      if (st !== this.state[i]) { this.state[i] = st; this.letters[i].className = st === 0 ? '' : st === 1 ? 'fell' : 'fell out'; }
      const lean = st === 0 ? Math.round((1 - share) * 20) : 0;
      if (lean !== this.lean[i]) { this.lean[i] = lean; this.letters[i].style.setProperty('--lean', `${lean}deg`); }
    }
  }
  dispose(): void { this.dead = true; this.ro.disconnect(); }
}

/** Gas as breath: how far the line reaches is what is left, how it moves is how he is breathing. */
export class Breath {
  private ph = 0;
  private w = 0; private h = 0; private dpr = 1;
  private x: CanvasRenderingContext2D;
  private ro: ResizeObserver;
  private shown = 1;
  constructor(private c: HTMLCanvasElement, private flip: boolean) {
    this.x = c.getContext('2d')!;
    const size = () => {
      this.dpr = Math.min(2, devicePixelRatio || 1);
      if (c.clientWidth === this.w && c.clientHeight === this.h) return;
      this.w = c.clientWidth; this.h = c.clientHeight;
      c.width = Math.round(this.w * this.dpr); c.height = Math.round(this.h * this.dpr);
    };
    size();
    this.ro = new ResizeObserver(size);
    this.ro.observe(c);
  }
  /** gas, cap: 0..1.1 */
  set(gas: number, cap: number, tired: boolean, dt: number): void {
    const { x, w, h, dpr } = this;
    if (!w) return;
    this.shown += (gas - this.shown) * Math.min(1, dt * 14);
    const low = 1 - Math.min(1, this.shown);
    this.ph += dt * (1.7 + low * low * 9 + (tired ? 3 : 0));
    x.setTransform(this.flip ? -dpr : dpr, 0, 0, dpr, this.flip ? w * dpr : 0, 0);
    x.clearRect(0, 0, w, h);
    const mid = h / 2, end = Math.max(3, Math.min(1, this.shown) * (w - 2)), full = Math.min(1, cap) * (w - 2);
    x.lineWidth = 1; x.strokeStyle = 'rgba(233,230,223,.42)';
    x.beginPath(); x.moveTo(end + 3, mid); x.lineTo(Math.max(end + 3, full), mid);
    if (cap < 0.99) { x.moveTo(full, mid - 4); x.lineTo(full, mid + 4); }
    x.stroke();
    const amp = (h / 2 - 2) * (0.42 + low * 0.55), k = 0.1 + low * 0.1;
    x.lineWidth = 3; x.strokeStyle = '#e9e6df'; x.lineJoin = 'round';
    x.beginPath();
    for (let i = 0; i <= end; i += 3) {
      const s = Math.sin(i * k - this.ph * 2);
      // Fresh: slow swell. Blown: gasps.
      const y = tired ? (s > 0 ? s * s * s : s * 0.35) * 1.15 : s;
      const edge = Math.min(1, i / 8, (end - i) / 6 + 0.15);
      if (i === 0) x.moveTo(0, mid); else x.lineTo(i, mid - y * amp * edge);
    }
    x.stroke();
  }
  dispose(): void { this.ro.disconnect(); }
}
