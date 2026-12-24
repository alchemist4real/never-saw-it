import type { FrameInfo } from '../../contracts';
import { getSave } from '../../app/store';
import { buzzEvents } from '../../input/haptics';
import { hands } from '../../input/hub';
import { Phase, beliefAbout, isTired, other, type Side } from '../../sim';
import { Count } from './count';
import { Hints, Ink } from './hints';
import { MindStack } from './mind';
import { Breath, StandingName } from './name';
import { callFor, condition, surname, type Call } from './words';

export interface HudOptions { mySide: Side; names: [string, string]; touch: boolean; belief: boolean }

/** Everything that moves. React lays the page out once; this writes to it, 60 times a second, only where something changed. */
export class HudDriver {
  private me: Side; private him: Side;
  private names: StandingName[]; private breaths: Breath[];
  private lines: HTMLElement[];
  private clock: HTMLElement; private round: HTMLElement;
  /** [box, word, line] */
  private call: HTMLElement[]; private big: HTMLElement[];
  private stack: MindStack;
  private count: Count; private hints: Hints; private ink: Ink;
  private b = [0, 0, 0, 0, 0];
  private text = new Map<Element, string>();
  private rank = 0; private callLeft = 0; private bigLeft = 0;
  private vis = ''; private overFor = 0;
  private off: () => void;

  constructor(private root: HTMLElement, private o: HudOptions) {
    const q = <E extends Element = HTMLElement>(k: string) => root.querySelector<E>(`[data-h="${k}"]`)!;
    this.me = o.mySide; this.him = other(o.mySide);
    this.lines = [q('line-me'), q('line-him')];
    this.clock = q('clock'); this.round = q('round');
    this.call = [q('call'), q('call-word'), q('call-line')];
    this.big = [q('big'), q('big-word'), q('big-line')];
    this.names = [new StandingName(q('name-me'), surname(o.names[this.me] || 'YOU')), new StandingName(q('name-him'), surname(o.names[this.him] || 'HIM'))];
    this.breaths = [new Breath(q('gas-me'), false), new Breath(q('gas-him'), true)];
    this.stack = new MindStack(q('stack'), q('pct'), q('torn'));
    this.count = new Count(q('count'), this.still);
    this.hints = new Hints(q('hints'), o.touch);
    this.ink = new Ink(Array.from(q('ink').children) as HTMLElement[]);
    this.off = hands.onEcho((e) => {
      this.hints.echo(e);
      if (hands.device === 'touch') this.ink.draw(e, this.still());
    });
  }

  private still = () => getSave().settings.reducedMotion;
  private write(el: Element, s: string): void { if (this.text.get(el) !== s) { this.text.set(el, s); el.textContent = s; } }

  frame = (f: FrameInfo): void => {
    const s = f.cur, me = s.f[this.me], him = s.f[this.him], dt = Math.min(0.1, f.dt);

    // The corner belongs to the shell, the end belongs to the replay.
    if (s.phase === Phase.OVER) this.overFor += f.dt; else this.overFor = 0;
    const vis = s.phase === Phase.CORNER ? 'gone' : this.overFor > 0.95 ? 'gone' : s.phase === Phase.COUNT ? (s.count?.side === this.me ? 'dark' : 'counting') : s.phase === Phase.OVER ? 'over' : 'live';
    if (vis !== this.vis) { this.vis = vis; this.root.dataset.vis = vis; }

    this.names[0].set(me.chin / 100, me.chinCap / 100, (s.phase === Phase.COUNT && s.count?.side === this.me), dt);
    this.names[1].set(him.chin / 100, him.chinCap / 100, (s.phase === Phase.COUNT && s.count?.side === this.him), dt);
    this.breaths[0].set(me.gas / 100, me.gasCap / 100, isTired(me), dt);
    this.breaths[1].set(him.gas / 100, him.gasCap / 100, isTired(him), dt);
    this.write(this.lines[0], condition(s, this.me, true));
    this.write(this.lines[1], condition(s, this.him, false));

    if (s.roundTicks <= 60 * 300) {
      const sec = Math.ceil(s.clock / 60);
      this.write(this.clock, `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);
      this.write(this.round, `Round ${s.round} of ${s.rounds}`);
      const late = s.phase === Phase.FIGHT && sec <= 10 ? 'late' : '';
      if (this.clock.className !== `wood ${late}`) this.clock.className = `wood ${late}`;
    } else { this.write(this.clock, ''); this.write(this.round, ''); }

    if (this.o.belief) this.stack.set(beliefAbout(him, me, this.b), him.mind.spec.readAt, dt);

    this.say(f);
    this.count.frame(f, this.me);
    this.hints.frame(s, this.me, f.events, this.count.asking);
    if (f.events.length) buzzEvents(f.events, this.me);
  };

  private say(f: FrameInfo): void {
    if (this.callLeft > 0 && (this.callLeft -= f.dt) <= 0) { this.call[0].className = 'hud-call'; this.rank = 0; }
    if (this.bigLeft > 0 && (this.bigLeft -= f.dt) <= 0) this.big[0].className = 'hud-big';
    let best: Call | null = null;
    for (const e of f.events) {
      const c = callFor(e, this.me, f.cur);
      if (c && (!best || c.rank > best.rank)) best = c;
      if (c?.tear && e.k === 'hit' && this.o.belief) this.stack.tear(e.top, this.still());
    }
    if (!best || (this.callLeft > 0.35 && best.rank < this.rank)) return;
    if (f.cur.phase === Phase.COUNT && best.rank < 9) return;
    // One voice at a time: in the gym the cornerman does the talking.
    if (hands.coached && !best.big) return;
    const big = !!best.big;
    const [box, word, line] = big ? this.big : this.call;
    this.write(word, best.word);
    this.write(line, best.line ?? '');
    box.className = big ? 'hud-big' : 'hud-call';
    void box.offsetWidth;
    box.className += ' on';
    if (big) { this.bigLeft = (best.ms ?? 1000) / 1000; this.call[0].className = 'hud-call'; this.callLeft = 0; this.rank = 0; }
    else { this.callLeft = (best.ms ?? 900) / 1000; this.rank = best.rank; }
  }

  dispose(): void { this.off(); for (const n of this.names) n.dispose(); for (const b of this.breaths) b.dispose(); }
}
