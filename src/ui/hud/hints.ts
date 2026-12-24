import { hands, type Echo } from '../../input/hub';
import { Act, IN, punchBit, type SimEvent, type SimState, type Side } from '../../sim';
import { HANDS } from './words';

const KEY = 'nsi-hands';
const ENOUGH = 3;
type Learned = Record<string, Record<number, number>>;

/** Names for the gestures, printed where the thumbs are. Each one leaves once the hands know it. */
export class Hints {
  private learned: Learned = {};
  private els = new Map<number, HTMLElement>();
  private device = '';
  private pulled = false;
  private coached = false;
  private guardWas = false;
  constructor(private root: HTMLElement, private touch: boolean) {
    try { this.learned = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Learned; } catch { /* first time */ }
    for (const el of root.querySelectorAll<HTMLElement>('[data-bit]')) this.els.set(Number(el.dataset.bit), el);
  }

  frame(s: SimState, me: Side, events: SimEvent[], all: boolean): void {
    // On a phone the keyboard default is only a guess, so the prop wins until a hand says otherwise.
    const d = hands.device === 'gamepad' ? 'gamepad' : this.touch ? 'touch' : hands.device;
    if (d !== this.device) { this.device = d; this.label(); }
    for (const e of events) {
      if ((e.k === 'throw') && e.side === me) this.used(punchBit(e.punch));
      if (e.k === 'evade' && e.side === me) this.used([IN.SLIP_L, IN.SLIP_R, IN.DUCK, IN.PULL][e.evade]);
    }
    const g = s.f[me].act === Act.GUARD || s.f[me].act === Act.FEINT;
    if (g && !this.guardWas) this.used(IN.GUARD);
    this.guardWas = g;
    if (hands.coached !== this.coached) { this.coached = hands.coached; this.root.classList.toggle('coached', this.coached); }
    if (all !== this.pulled) { this.pulled = all; this.root.classList.toggle('all', all); }
  }

  private used(bit: number): void {
    const t = (this.learned[this.device] ??= {});
    if ((t[bit] ?? 0) >= ENOUGH) return;
    t[bit] = (t[bit] ?? 0) + 1;
    if (t[bit] >= ENOUGH) { this.els.get(bit)?.classList.add('known'); try { localStorage.setItem(KEY, JSON.stringify(this.learned)); } catch { /* fine */ } }
  }

  private label(): void {
    this.root.dataset.device = this.device;
    for (const h of [...HANDS.punch, ...HANDS.guard]) {
      const el = this.els.get(h.bit)!;
      el.classList.toggle('known', (this.learned[this.device]?.[h.bit] ?? 0) >= ENOUGH);
      const key = el.querySelector('b')!;
      key.textContent = this.device === 'keyboard' ? h.key : this.device === 'gamepad' ? h.pad : '';
    }
  }

  echo(e: Echo): void {
    const el = this.els.get(e.bit);
    if (el) { el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); }
  }
}

/** Ink under the thumb, the instant the gesture is understood. */
export class Ink {
  private i = 0;
  constructor(private marks: HTMLElement[]) {}
  draw(e: Echo, still: boolean): void {
    const m = this.marks[(this.i = (this.i + 1) % this.marks.length)];
    const { x0, y0 } = e, dx = e.x - e.x0, dy = e.y - e.y0, len = Math.hypot(dx, dy);
    for (const a of m.getAnimations()) a.cancel();
    if (len < 6) {
      m.className = 'dot';
      m.style.width = '';
      m.animate([{ transform: `translate(${x0}px, ${y0}px) scale(.35)`, opacity: 0.95 }, { transform: `translate(${x0}px, ${y0}px) scale(${still ? 0.35 : 1})`, opacity: 0 }], { duration: 240, easing: 'cubic-bezier(.1,.8,.3,1)', fill: 'both' });
      return;
    }
    // The line runs on ahead of the thumb: the hand sees it is already understood.
    const ang = Math.atan2(dy, dx), at = `translate(${x0}px, ${y0}px) rotate(${ang}rad)`;
    m.className = 'line';
    m.style.width = `${len + 74}px`;
    m.animate([{ transform: `${at} scaleX(${still ? 1 : 0.25})`, opacity: 1 }, { transform: `${at} scaleX(1)`, opacity: 1, offset: 0.35 }, { transform: `${at} scaleX(1)`, opacity: 0 }], { duration: 260, easing: 'cubic-bezier(.1,.8,.3,1)', fill: 'both' });
  }
}
