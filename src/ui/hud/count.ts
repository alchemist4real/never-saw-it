import type { FrameInfo } from '../../contracts';
import { Phase, T, type Punch, type Side } from '../../sim';
import { hands } from '../../input/hub';
import { ORD, SHORT } from './words';
import { foe } from '../kit/foe';

/** Where each punch comes from when you remember it: the same way the thumb will throw it. */
const FROM: Record<Punch, string> = { 0: 'scale(.2)', 1: 'translateX(70%) scale(1.3)', 2: 'translateX(-70%) scale(1.3)', 3: 'translateY(110%) scale(1.2)', 4: 'translateY(-110%) scale(1.2)' };
const ASK = ['What hit you?', 'And then?', 'And after that?', 'Then what?', 'And the last one?'];
const FIRST_BEAT = 20;

/**
 * The Count. Down: the lids come over, his punches come back in pieces, and the eyes open one right answer at a time.
 * Him down: the same count, seen from a neutral corner.
 */
export class Count {
  private num: HTMLElement; private mem: HTMLElement; private ask: HTMLElement; private lids: HTMLElement;
  private slots: HTMLElement[];
  private mode: 'off' | 'me' | 'him' | 'end' = 'off';
  private n = -1; private beat = -1; private pos = -1; private len = 0; private lid = -1;
  private left = 0;
  private wrongFor = 0;
  constructor(private root: HTMLElement, private still: () => boolean) {
    const q = (k: string) => root.querySelector<HTMLElement>(`[data-c="${k}"]`)!;
    this.num = q('num'); this.mem = q('mem'); this.ask = q('ask'); this.lids = q('lids');
    this.slots = Array.from(q('slots').children) as HTMLElement[];
  }

  get asking(): boolean { return this.mode === 'me' && this.pos >= 0; }

  frame(f: FrameInfo, me: Side): void {
    const c = f.cur.count;
    if (c) {
      if (this.mode === 'off' || this.mode === 'end') this.begin(c.side === me, c.seq.length);
      if (c.n !== this.n && c.n > 0) { this.n = c.n; this.numeral(String(c.n)); }
      if (this.mode === 'me') this.me(c.t, c.seq, c.pos);
      else this.him(c.seq, c.pos, c.t);
    }
    for (const e of f.events) {
      if (e.k === 'recall' && this.mode !== 'off') this.answer(e.ok, e.punch, e.pos);
      if (e.k === 'up') this.end(e.side === me ? `UP AT ${ORD[Math.max(1, this.n)].toUpperCase()}` : '', e.side === me ? 'You will know that one next time.' : '', false);
      if (e.k === 'over' && this.mode !== 'off') { this.numeral(e.method === 'KO' ? 'OUT' : 'STOP'); this.end('', '', this.mode === 'me'); }
      if (e.k === 'over' && this.mode === 'off' && e.method === 'TKO') { this.begin(e.winner !== me, 0); this.numeral('STOP'); this.end('', '', e.winner !== me); }
    }
    if (this.wrongFor > 0 && (this.wrongFor -= f.dt) <= 0) this.root.classList.remove('wrong');
    if (this.mode === 'end' && (this.left -= f.dt) <= 0 && f.cur.phase !== Phase.OVER) this.off();
  }

  private begin(mine: boolean, len: number): void {
    this.mode = mine ? 'me' : 'him';
    this.n = this.beat = this.pos = -1; this.len = len;
    this.root.className = `ct on ${mine ? 'ct-me' : 'ct-him'} ${hands.coached ? 'quiet' : ''}`;
    this.num.textContent = ''; this.ask.textContent = mine ? '' : 'Neutral corner.';
    this.slots.forEach((s, i) => { s.hidden = i >= len; s.className = ''; s.textContent = ''; });
    if (mine) { this.open(1, 0); requestAnimationFrame(() => this.open(0, 200)); }
  }

  /** 0 shut .. 1 wide. */
  private open(o: number, ms: number): void {
    if (o === this.lid) return;
    this.lid = o;
    this.lids.style.setProperty('--ms', `${ms}ms`);
    this.lids.style.setProperty('--open', String(o));
  }

  private me(t: number, seq: Punch[], pos: number): void {
    const step = (T.countGrace - 6 - FIRST_BEAT) / seq.length;
    if (t < T.countGrace) {
      const k = Math.floor((t - FIRST_BEAT) / step);
      if (k !== this.beat && k >= 0 && k < seq.length) { this.beat = k; this.remember(seq[k], step / 60, k === seq.length - 1); }
      return;
    }
    if (pos !== this.pos) {
      if (this.pos === -1) this.root.classList.add('asking');
      this.pos = pos;
      // Every right answer clears the head a little.
      const clear = pos / seq.length;
      this.root.style.setProperty('--dv', `${((1 - clear) * 16).toFixed(1)}px`);
      this.open(0.4 + clear * 0.42, 420);
      this.ask.textContent = pos === 0 ? ASK[0] : pos === seq.length - 1 ? ASK[4] : ASK[pos];
      this.marks(seq, pos);
    }
  }

  private him(seq: Punch[], pos: number, t: number): void {
    if (pos === this.pos) return;
    this.pos = pos;
    if (pos > 0) this.ask.textContent = foe(pos === seq.length - 1 ? 'He nearly has it.' : 'He is remembering.');
    else if (t > T.countGrace) this.ask.textContent = 'Neutral corner.';
    this.marks(seq, pos);
  }

  private marks(seq: Punch[], pos: number): void {
    this.slots.forEach((s, i) => {
      if (i >= seq.length) return;
      s.className = i < pos ? 'got' : i === pos ? 'now' : '';
      s.textContent = i < pos ? SHORT[seq[i]] : i === pos && this.mode === 'me' ? '?' : '';
    });
  }

  private answer(ok: boolean, p: Punch, pos: number): void {
    const s = this.slots[pos];
    if (!s) return;
    if (ok) {
      if (!this.still()) s.animate([{ transform: 'scale(1.5)' }, { transform: 'scale(.97)', offset: 0.7 }, { transform: 'none' }], { duration: 170, easing: 'cubic-bezier(.2,.9,.1,1)' });
      return;
    }
    if (this.mode !== 'me') { this.ask.textContent = foe('He cannot place it.'); return; }
    // It costs a second of your life. Say so.
    this.root.classList.add('wrong'); this.wrongFor = 0.42;
    this.ask.textContent = 'No. That cost you one.';
    s.textContent = SHORT[p];
    s.className = 'now no';
    if (!this.still()) this.root.animate([{ transform: 'none' }, { transform: 'translate(-14px, 5px)' }, { transform: 'translate(11px, -4px)' }, { transform: 'translate(-5px, 2px)' }, { transform: 'none' }], { duration: 260, easing: 'linear' });
    setTimeout(() => { if (this.mode === 'me' && s.classList.contains('no')) { s.className = 'now'; s.textContent = '?'; } }, 430);
  }

  private remember(p: Punch, sec: number, last: boolean): void {
    this.open(last ? 0.16 : 0.1, 90);
    const m = this.mem;
    m.textContent = SHORT[p];
    m.classList.toggle('last', last);
    for (const a of m.getAnimations()) a.cancel();
    const ms = sec * 1000;
    m.animate(this.still()
      ? [{ opacity: 1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }]
      : [{ transform: FROM[p], opacity: 0, filter: 'blur(9px)' }, { transform: 'none', opacity: 1, filter: 'blur(1.5px)', offset: 0.3, easing: 'linear' },
        { transform: 'scale(1.05)', opacity: 0.95, filter: 'blur(.5px)', offset: 0.72 }, { transform: 'scale(1.3)', opacity: 0, filter: 'blur(7px)' }],
      { duration: ms * (last ? 1.25 : 1.02), easing: 'cubic-bezier(.1,.8,.2,1)', fill: 'both' });
  }

  private numeral(t: string): void {
    this.num.textContent = t;
    this.num.dataset.t = t;
    for (const a of this.num.getAnimations()) a.cancel();
    const hold = t.length > 2;
    this.num.animate(this.still() || hold
      ? [{ opacity: 1 }, { opacity: 1 }]
      : [{ transform: 'scale(1.22)', opacity: 0 }, { transform: 'scale(.99)', opacity: 1, offset: 0.09 }, { transform: 'none', opacity: 1, offset: 0.35, easing: 'ease-in' }, { transform: 'none', opacity: 0.42 }],
      { duration: 1000, easing: 'cubic-bezier(.2,.9,.1,1)', fill: 'both' });
  }

  private end(word: string, line: string, shut: boolean): void {
    this.root.classList.remove('asking', 'wrong');
    if (!word) this.root.classList.add('final');
    if (word) {
      this.slots.forEach((s) => { if (!s.hidden) s.className = 'got'; });
      this.num.textContent = '';
      this.mem.textContent = word;
      this.root.classList.add('up');
      for (const a of this.mem.getAnimations()) a.cancel();
      this.mem.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 1250, fill: 'both' });
      this.ask.textContent = line;
    }
    if (this.mode === 'me') this.open(shut ? 0 : 1, shut ? 500 : 260);
    this.mode = 'end'; this.left = word ? 1.25 : 0.2;
  }

  off(): void { this.mode = 'off'; this.lid = -1; this.root.className = 'ct'; this.mem.classList.remove('last'); this.mem.textContent = ''; }
}
