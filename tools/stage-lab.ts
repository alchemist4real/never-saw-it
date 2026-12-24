/**
 * Stage lab. Live:  /tools/stage-lab.html?pov=broadcast
 * Still:  ?t=4.2 runs the fight that far without drawing, then draws one frame and sets window.__ready.
 * pov, me=0|1|x, q, a / b = scripts (J K L I M punches, < > v ^ evades, G guard, f feint last punch, . = 6 ticks, ! = 1 tick, * = random after this),
 * ko=seconds into the knockout replay, chin0/chin1, ground, over=ticks kept drawing before the still.
 */
import type { Look, Pov, Quality } from '../src/contracts';
import { LocalMatch } from '../src/app/match';
import { IN, PLAYER_BODY, PLAYER_MIND, Phase, type FighterSpec, type InputMask, type Side, type SimEvent, type SimState } from '../src/sim';
import { Stage } from '../src/view/stage';

const q = new URLSearchParams(location.search), num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
let seed = num('seed', 7);
Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const looks: [Look, Look] = [
  { skin: 0.62, mass: 0.1, height: 0.1, cut: 0.7, frame: (q.get('f0') as 'm') ?? 'm', hair: 'crop', hairTone: 0.1, beard: 0, brow: 0.5, nose: 0.4, trunks: { tone: 0.85, trim: 0.08, pattern: 'side' }, gloveTone: 0.16, bootTone: 0.08 },
  { skin: num('skin1', 0.3), mass: 0.35, height: 0.2, cut: 0.8, frame: (q.get('f1') as 'm') ?? 'm', hair: 'bald', hairTone: 0.05, beard: 1, brow: 0.8, nose: 0.6, trunks: { tone: 0.07, trim: 0.9, pattern: 'band' }, gloveTone: 0.1, bootTone: 0.7 },
];
const KEY: Record<string, InputMask> = { J: IN.JAB, K: IN.CROSS, L: IN.HOOK, I: IN.UPPER, M: IN.BODY, '<': IN.SLIP_L, '>': IN.SLIP_R, v: IN.DUCK, '^': IN.PULL, G: IN.GUARD, f: IN.GUARD };
function script(src: string) {
  const steps: InputMask[] = []; let wild = false;
  for (const c of src) { if (c === '*') { wild = true; break; } if (c === '.') steps.push(0, 0, 0, 0, 0, 0); else if (c === '!') steps.push(0); else steps.push(KEY[c] ?? 0); }
  let i = 0;
  return { think(s: SimState): InputMask {
    if (s.phase !== 1) return s.phase === 0 ? IN.READY : 0;
    if (i < steps.length) return steps[i++];
    if (!wild) return 0;
    const r = Math.random();
    return r < 0.016 ? IN.JAB : r < 0.022 ? IN.CROSS : r < 0.028 ? IN.HOOK : r < 0.031 ? IN.UPPER : r < 0.036 ? IN.BODY : r < 0.041 ? IN.SLIP_L : r < 0.044 ? IN.DUCK : 0;
  } };
}
const spec = (id: string): FighterSpec => ({ id, body: { ...PLAYER_BODY }, mind: { ...PLAYER_MIND } });
const me: Side | null = q.get('me') === 'x' ? null : (num('me', 0) as Side);
const brains: [ReturnType<typeof script>, ReturnType<typeof script>] = [script(q.get('a') ?? 'J....J....J....J....*'), script(q.get('b') ?? '...........*')];
const view = new Stage(document.getElementById('c') as HTMLCanvasElement, (q.get('q') as Quality) ?? 'medium');
if (q.has('lock') || q.has('t') || q.has('ko')) view.auto = false;
const win = window as unknown as Record<string, unknown>;
win.view = view;
view.setPov((q.get('pov') as Pov) ?? 'fighter');
await view.setFighters(looks, [q.has('south0'), q.has('south1')]);
const intro = q.has('intro');
const match = new LocalMatch({ specs: [spec('a'), spec('b')], noIntro: !intro }, me, [me === 0 ? null : brains[0], me === 1 ? null : brains[1]]);
if (q.has('chin0')) { match.cur.f[0].chin = match.cur.f[0].chinCap = num('chin0', 100); }
if (q.has('chin1')) { match.cur.f[1].chin = match.cur.f[1].chinCap = num('chin1', 100); }
if (q.has('corner')) { match.cur.phase = Phase.CORNER; match.cur.pt = 0; }
if (q.has('ground')) match.cur.ground = num('ground', 0);
const log: string[] = [];
let evs: SimEvent[] = [];
function tick(dt: number) { const r = match.advance(dt, () => (me === null ? 0 : brains[me].think(match.cur))); evs = r.events; for (const e of evs) log.push(`${e.tick} ${e.k} ${'side' in e ? e.side : ''} ${'punch' in e ? e.punch : ''} ${'result' in e ? e.result + ' ' + e.dmg.toFixed(1) : ''} ${'topP' in e ? 'top' + e.top + '@' + e.topP.toFixed(2) : ''}`); view.frame({ prev: match.prev, cur: match.cur, alpha: r.alpha, events: r.events, dt, mySide: me }); }
win.log = log;
const h = document.getElementById('h')!;
if (q.has('t') || q.has('ko')) {
  view.drawing = false;
  if (q.has('t')) { const n = Math.round(num('t', 1) * 60); for (let i = 0; i < n; i++) tick(1 / 60 + 1e-7); }
  else for (let i = 0; i < 60 * 60 && !match.cur.lastKd; i++) tick(1 / 60 + 1e-7);
  if (q.has('ko')) {
    for (let i = 0; i < 80; i++) tick(1 / 60 + 1e-7);
    const r = view.beginKnockout();
    if (!r) h.textContent = 'no kd'; else {
      const n = Math.round(num('ko', 1) * 60); let on = true;
      for (let i = 0; i < n - 1 && on; i++) on = r.step(1 / 60);
      view.drawing = true; if (on) r.step(1 / 60);
      win.kstep = (m: number) => { view.drawing = false; for (let i = 0; i < m - 1; i++) r.step(1 / 60); view.drawing = true; r.step(1 / 60); };
      if (q.has('photo')) { const b = await r.photo; const img = new Image(); img.src = URL.createObjectURL(b); await img.decode(); img.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain;background:#000'; document.body.append(img); }
    }
  } else { view.drawing = true; tick(1 / 600); }
  win.stats = view.stats; win.__ready = true;
  /** Contact sheets: n ticks on, then one drawn frame. */
  win.step = (n: number) => { view.drawing = false; for (let i = 0; i < n - 1; i++) tick(1 / 60 + 1e-7); view.drawing = true; tick(1 / 60 + 1e-7); win.stats = view.stats; };
} else {
  let last = performance.now(), n = 0, acc = 0;
  let busy = false;
  const loop = (now: number) => {
    requestAnimationFrame(loop); if (busy) { last = now; return; }
    const dt = Math.min(0.1, (now - last) / 1000); last = now; tick(dt); acc += dt;
    if (++n % 20 === 0) { h.textContent = `${(acc / 20 * 1000).toFixed(1)}ms calls ${view.stats.calls} tris ${view.stats.tris} cpu ${view.stats.cpu.toFixed(1)} shot ${view.cams.shot}`; acc = 0; }
    if (match.cur.phase === 4) { busy = true; void view.playKnockout().finally(() => { setTimeout(() => location.reload(), 1500); }); }
  };
  requestAnimationFrame(loop); win.__ready = true;
}
