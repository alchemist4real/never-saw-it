/**
 * HUD + gym + input on a bench, over a crude stand-in for the ring (or ?view=1 for the real one).
 * ?scene=fight|gym|gym2|down|himdown  &chin=40&his=30&gas=50 &known=1 &pause=1 &handed=left
 * window.lab: { match, run(ticks, mask, his), freeze } for scripted shots.
 */
import { createRoot } from 'react-dom/client';
import type { Brain, FightView, FrameBus, FrameInfo } from '../src/contracts';
import { LocalMatch } from '../src/app/match';
import { initOrientation, stageSize } from '../src/app/orient';
import { DEFAULT_LOOK, getSave, patchSave } from '../src/app/store';
import { createGym, type GymScript } from '../src/gym';
import GymOverlay from '../src/gym/GymOverlay';
import { createInput } from '../src/input';
import { Act, IN, PLAYER_BODY, PLAYER_MIND, Phase, beliefAbout, topOf, type SimEvent } from '../src/sim';
import Hud from '../src/ui/hud';

initOrientation();
const q = new URLSearchParams(location.search), num = (k: string, d: number) => Number(q.get(k) ?? d);
const scene = q.get('scene') ?? 'fight';
if (q.get('handed')) patchSave({ settings: { ...getSave().settings, handed: q.get('handed') as 'left' } });
if (q.get('fresh')) localStorage.removeItem('nsi-hands');
const canvas = document.getElementById('ring') as HTMLCanvasElement;
const input = createInput(document.getElementById('hands')!);

const subs = new Set<(f: FrameInfo) => void>();
const bus: FrameBus = { on: (cb) => { subs.add(cb); return () => { subs.delete(cb); }; } };

let r = 9; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
const sparring: Brain = { think: (s) => (s.phase === Phase.FIGHT && rnd() < 0.012 ? 1 << ((rnd() * 5) | 0) : s.phase === Phase.COUNT && s.count!.side === 1 && s.count!.t % 70 === 0 ? 1 << s.count!.seq[s.count!.pos] : 0) };
const still: Brain = { think: () => 0 };

let gym: GymScript | null = null, match: LocalMatch;
if (scene.startsWith('gym')) { gym = createGym(false, scene === 'gym2' ? 2 : 1); match = gym.match; } else {
  match = new LocalMatch({ specs: [{ id: 'a', body: PLAYER_BODY, mind: PLAYER_MIND }, { id: 'b', body: PLAYER_BODY, mind: PLAYER_MIND }], noIntro: true }, 0, [null, scene === 'fight' ? sparring : still]);
  const [a, b] = match.cur.f;
  a.chin = num('chin', 100); b.chin = num('his', 100); a.chinCap = num('cap', 100); b.chinCap = num('hiscap', 100);
  a.gas = num('gas', 100); b.gas = num('hisgas', 100);
  match.cur.clock = num('clock', 60) * 60;
}

const lab = {
  match, gym, frozen: q.has('pause'), names: ['Danny Ruiz', gym ? 'Barto Quill' : 'Abel Okoro'] as [string, string],
  /** Step by hand. First tick gets the edges, the rest only the guard bit. */
  run(ticks: number, mask = 0, his = 0): SimEvent[] {
    const all: SimEvent[] = [];
    for (let i = 0; i < ticks; i++) {
      const m = i === 0 ? mask : mask & IN.GUARD;
      if (his && i === 0) (match as unknown as { brains: Brain[] }).brains[1] = { think: () => { (match as unknown as { brains: Brain[] }).brains[1] = still; return his; } };
      const a = match.advance(1.0001 / 60 / match.timeScale, () => m);
      all.push(...a.events);
      emit(1 / 60, a.alpha, a.events);
    }
    return all;
  },
};
Object.assign(window, { lab, IN });

let view: FightView | null = null;
function emit(dt: number, alpha: number, events: SimEvent[]): void {
  const f: FrameInfo = { prev: match.prev, cur: match.cur, alpha, events, dt, mySide: 0 };
  gym?.onFrame(f);
  if (view) view.frame(f); else sketch(f);
  subs.forEach((s) => s(f));
}

/** A dark shape where his body will be, his glove, and the phantom he believes in. */
function sketch(f: FrameInfo): void {
  const { w, h } = stageSize(), x = canvas.getContext('2d')!;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const s = f.cur, him = s.f[1], me = s.f[0], u = h * 0.3, cx = w / 2, cy = h * 0.32;
  const lean = him.act === Act.REFLEX || him.act === Act.EVADE ? Math.sin(Math.min(1, him.t / 8) * 1.57) * u * 0.5 : 0;
  const drop = him.act === Act.DOWN ? h * 0.35 : him.act === Act.STUN ? 14 : 0;
  // Worst case for type: black crowd above, floodlit canvas below.
  x.fillStyle = '#121213'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#b9b7b1'; x.fillRect(0, h * 0.55, w, h);
  x.fillStyle = '#d5d3cd'; x.beginPath(); x.ellipse(cx + lean, cy + drop, u * 0.36, u * 0.48, 0, 0, 7); x.fill();
  x.fillStyle = '#c4c2bc'; x.beginPath(); x.ellipse(cx + lean * 0.5, cy + u * 1.25 + drop, u * 0.75, u * 0.85, 0, 0, 7); x.fill();
  const bel = beliefAbout(him, me), top = topOf(bel);
  const at = [[0, 0], [-0.3, 0], [0.9, 0.1], [0.2, 0.7], [0.2, 1.1]];
  x.fillStyle = '#1f5bff'; x.globalAlpha = Math.max(0, bel[top] - 0.2) * 0.9;
  x.beginPath(); x.ellipse(cx + at[top][0] * u, cy + at[top][1] * u, u * 0.3, u * 0.32, 0, 0, 7); x.fill(); x.globalAlpha = 1;
  if (me.act === Act.WINDUP || me.act === Act.RECOVER) {
    const k = me.act === Act.WINDUP ? me.t / me.dur : 1 - me.t / me.dur, a = at[me.punch];
    x.fillStyle = '#d8d6d0'; x.beginPath(); x.ellipse(cx + a[0] * u * k + (1 - k) * u * 0.6, cy + a[1] * u * k + (1 - k) * u * 2, u * (0.6 - 0.25 * k), u * (0.6 - 0.25 * k), 0, 0, 7); x.fill();
  }
}

let last = performance.now();
function loop(now: number): void {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (lab.frozen) return;
  const a = match.advance(dt, () => input.sample());
  emit(dt, a.alpha, a.events);
}

async function start(): Promise<void> {
  if (q.has('view')) {
    const { createView } = await import('../src/view');
    view = await createView(canvas, { quality: 'low' });
    view.setPov('fighter');
    await view.setFighters([DEFAULT_LOOK, { ...DEFAULT_LOOK, hair: 'bald', mass: 0.4 }], [false, false]);
  }
  createRoot(document.getElementById('root')!).render(
    <div>
      <Hud bus={bus} mySide={0} names={lab.names} showTouch={q.has('touch') || matchMedia('(pointer: coarse)').matches} handed={getSave().settings.handed} belief={getSave().settings.belief} />
      {gym && <GymOverlay gym={gym} bus={bus} input={input} onSkip={() => { location.search = '?scene=fight'; }} />}
    </div>,
  );
  last = performance.now();
  requestAnimationFrame(loop);
  if (scene === 'down' || scene === 'himdown') {
    const me = scene === 'down', punches = [IN.JAB, IN.JAB, IN.HOOK];
    setTimeout(() => {
      for (const p of punches) lab.run(p === IN.HOOK ? 1 : 50, me ? 0 : p, me ? p : 0);
      match.cur.f[me ? 0 : 1].chin = 1;
      if (q.has('pause')) lab.run(30);
    }, 700);
  }
  document.documentElement.dataset.ready = '1';
}
void start();
