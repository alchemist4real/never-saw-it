import { PUNCHES, type Punch } from '../../sim';
import { PUNCH_WORDS } from '../kit/glyphs';

const NS = 'http://www.w3.org/2000/svg';
const CAP = 1470, GAP = 2.2, MIN = 1.6;

/**
 * What is in his head, set in wood type: five punches share one block, and each word is as tall as he is
 * sure of it. Sell him the jab and JAB swells until the others are slivers.
 */
export class MindStack {
  private rows: SVGPathElement[] = [];
  private shown = [0.2, 0.2, 0.2, 0.2, 0.2];
  private drawn: number[] = new Array(10).fill(-1);
  private y = [0, 0, 0, 0, 0];
  private hh = [0, 0, 0, 0, 0];
  top: Punch = 0;
  private num = '';
  private hold = 0;

  constructor(private svg: SVGSVGElement, private pct: HTMLElement, private torn: HTMLElement) {
    svg.textContent = '';
    for (const p of PUNCHES) {
      const r = document.createElementNS(NS, 'path');
      r.setAttribute('d', PUNCH_WORDS[p].d);
      svg.append(r);
      this.rows.push(r);
    }
  }

  set(b: number[], readAt: number, dt: number): void {
    if (this.hold > 0) { this.hold -= dt; if (this.hold <= 0) { this.svg.style.opacity = ''; this.pct.style.opacity = ''; } }
    const k = Math.min(1, dt * 11);
    let top: Punch = 0, sum = 0;
    for (const p of PUNCHES) {
      this.shown[p] += (b[p] - this.shown[p]) * k;
      if (this.shown[p] > this.shown[top] + (p === this.top ? -0.001 : 0.001)) top = p;
      sum += Math.max(MIN, this.shown[p] * 100);
    }
    this.top = top;
    let y = 0;
    const room = 100 - GAP * 4;
    for (const p of PUNCHES) {
      const h = (Math.max(MIN, this.shown[p] * 100) / sum) * room;
      this.y[p] = y; this.hh[p] = h;
      if (Math.abs(this.drawn[p] - y) > 0.08 || Math.abs(this.drawn[p + 5] - h) > 0.08) {
        this.drawn[p] = y; this.drawn[p + 5] = h;
        const g = PUNCH_WORDS[p];
        this.rows[p].setAttribute('transform', `translate(0 ${y.toFixed(2)}) scale(${(100 / g.w).toFixed(5)} ${(h / CAP).toFixed(5)}) translate(${-g.x} 0)`);
      }
      const o = p === top ? 0.55 + 0.45 * Math.min(1, this.shown[p] / readAt) : 0.5;
      const os = o.toFixed(2);
      if (this.rows[p].style.opacity !== os) this.rows[p].style.opacity = os;
      y += h + GAP;
    }
    const n = `${Math.round(b[top] * 100)}%`;
    if (n !== this.num) { this.num = n; this.pct.textContent = n; }
  }

  /** He was wrong. The word he believed is struck out and torn off the block. */
  tear(word: Punch, still: boolean): void {
    const g = PUNCH_WORDS[word];
    const h = Math.max(24, this.hh[word]), y = Math.min(this.y[word], 100 - h);
    this.torn.style.top = `${y}%`; this.torn.style.height = `${h}%`;
    for (const s of this.torn.querySelectorAll('svg')) {
      s.setAttribute('viewBox', `${g.x} 0 ${g.w} ${CAP}`);
      s.firstElementChild!.setAttribute('d', g.d);
    }
    this.hold = still ? 0.5 : 0.72;
    this.svg.style.opacity = '0'; this.pct.style.opacity = '0';
    const [a, b, bar] = this.torn.children as unknown as HTMLElement[];
    const o = { duration: still ? 500 : 760, easing: 'linear', fill: 'both' as const };
    for (const el of [a, b, bar]) for (const an of el.getAnimations()) an.cancel();
    bar.animate([{ transform: 'scaleX(0)', opacity: 1 }, { transform: 'scaleX(1)', opacity: 1, offset: 0.12 }, { transform: 'scaleX(1)', opacity: 1, offset: 0.26 }, { transform: 'scaleX(1)', opacity: 0, offset: 0.3 }, { transform: 'scaleX(1)', opacity: 0 }], o);
    const fall = (dx: number, dy: number, r: number) => still
      ? [{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }]
      : [{ transform: 'none', opacity: 1 }, { transform: 'none', opacity: 1, offset: 0.24, easing: 'cubic-bezier(.3,0,.8,.6)' },
        { transform: `translate(${dx * 0.3}%, ${dy * 0.12}%) rotate(${r * 0.4}deg)`, opacity: 1, offset: 0.6 }, { transform: `translate(${dx}%, ${dy}%) rotate(${r}deg)`, opacity: 0 }];
    a.animate(fall(-26, 40, -13), o);
    b.animate(fall(22, 95, 17), o);
  }
}
