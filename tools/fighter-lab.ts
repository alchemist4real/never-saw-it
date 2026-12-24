/** Bench for the fighters: a hard ring light, and contact sheets of any state at any instant. Driven by window.lab. */
import * as THREE from 'three';
import type { Look } from '../src/contracts';
import { Act, PLAYER_BODY, PLAYER_MIND, PUNCH, Phase, Verdict, createFight, step, IN, type Punch, type SimState } from '../src/sim';
import { buildRig, type Rig } from '../src/view/fighter/rig';
import { buildPhantom } from '../src/view/fighter/phantom';

const base: Look = { skin: 0.42, mass: 0, height: 0, cut: 0.8, frame: 'm', hair: 'crop', hairTone: 0.05, beard: 0, brow: 0.6, nose: 0.3, trunks: { tone: 0.75, trim: 0.06, pattern: 'side' }, gloveTone: 0.10, bootTone: 0.06, tattoo: 'none' };
const L = (o: Partial<Look>): Look => ({ ...base, ...o });
export const LOOKS: Record<string, Look> = {
  std: base,
  dark: L({ skin: 0.17, hair: 'flat', beard: 1, trunks: { tone: 0.08, trim: 0.8, pattern: 'band' }, gloveTone: 0.42, nose: 0.1 }),
  heavy: L({ mass: 1, cut: 0.25, height: 0.7, hair: 'bald', beard: 2, brow: 1, nose: 0.9, skin: 0.5, trunks: { tone: 0.12, trim: 0.7, pattern: 'plain' }, tattoo: 'chest' }),
  wiry: L({ mass: -1, cut: 1, height: -0.6, hair: 'slick', skin: 0.62, trunks: { tone: 0.8, trim: 0.1, pattern: 'check' }, gloveTone: 0.3, brow: 0.3 }),
  fem: L({ frame: 'f', mass: -0.2, hair: 'braids', skin: 0.3, brow: 0.2, nose: 0, trunks: { tone: 0.1, trim: 0.75, pattern: 'side' } }),
  fem2: L({ frame: 'f', mass: 0.4, hair: 'bun', skin: 0.6, brow: 0.3, nose: 0.1, hairTone: 0.2, trunks: { tone: 0.7, trim: 0.1, pattern: 'split' } }),
  afro: L({ hair: 'afro', skin: 0.22, tattoo: 'sleeve', beard: 1 }), mohawk: L({ hair: 'mohawk', skin: 0.55, tattoo: 'chest' }), braidsm: L({ hair: 'braids', skin: 0.2, beard: 2 }),
};
export interface Cell { a?: string; b?: string; sp?: [boolean, boolean]; do: string; cam: string; phantom?: [Punch, number, number]; solo?: boolean; dmg?: number; fall?: number; gas?: number; chin?: number }

const canvas = document.getElementById('c') as HTMLCanvasElement;
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
r.setPixelRatio(1); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0; r.autoClear = false;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x050505);
const key = new THREE.SpotLight(0xffffff, 5.2, 0, 0.5, 0.35, 0); key.position.set(1.1, 4.3, 0.5); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.012; key.shadow.camera.near = 1; key.shadow.camera.far = 7;
const rim1 = new THREE.DirectionalLight(0xffffff, 3.0), rim2 = new THREE.DirectionalLight(0xffffff, 1.0), fill = new THREE.HemisphereLight(0x080808, 0xb4b4b4, 0.85);
rim1.position.set(-3, 1.8, -2.0); rim2.position.set(3, 1.3, 2.2);
const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: 0.9 })); floor.receiveShadow = true;
scene.add(key, key.target, rim1, rim2, fill, floor);
const cam = new THREE.PerspectiveCamera(30, 1, 0.03, 30);
const rigs = new Map<string, Rig>();
async function rig(name: string, sp: boolean, slot: number): Promise<Rig> {
  const k = `${name}${sp}${slot}`; let q = rigs.get(k);
  if (!q) { q = await buildRig(LOOKS[name], sp); rigs.set(k, q); }
  return q;
}
const D = 1.15;

/** `do` grammar:  idle | jab@.5 (windup fraction) | jab+.3 (recover fraction, landed) | jab-.3 (missed) | hurt:hook@6 | slipL@8 | duck | pull | guard | read:jab@.. | block:hook | feint:jab@3 | down:cross@40 | count:hook:.5 | up@20 | win | lose | corner | stool | tired */
const NAMES = ['jab', 'cross', 'hook', 'upper', 'body'];
function stage(cell: Cell): { s: SimState; from: number; to: number; set: (t: number) => void } {
  const s = createFight({ specs: [0, 1].map((i) => ({ id: String(i), body: { ...PLAYER_BODY, southpaw: cell.sp?.[i] ?? false }, mind: PLAYER_MIND })) as never, noIntro: true });
  const [a, b] = s.f, d = cell.do; let from = 0, to = 0; let set = (_t: number) => {};
  for (const f of s.f) { f.sinceHit = 999; f.gas = cell.gas ?? 100; f.chin = cell.chin ?? 100; f.chinCap = 100 - 62 * (cell.dmg ?? 0); }
  s.tick = 10000;
  const pn = (x: string) => NAMES.indexOf(x) as Punch;
  let m: RegExpMatchArray | null;
  if ((m = d.match(/^(jab|cross|hook|upper|body)([@+-])([\d.]+)$/))) {
    const p = pn(m[1]), x = +m[3]; a.punch = p; a.nThrown = 1; b.nThrown = 0;
    const W = PUNCH[p].windup, R = PUNCH[p].recover;
    from = 0; to = m[2] === '@' ? x * W : W + x * R;
    set = (t) => {
      if (t < W) { a.act = Act.WINDUP; a.dur = W; a.t = t; return; }
      a.act = Act.RECOVER; a.dur = R; a.t = t - W; b.sinceHit = 99;
      if (m![2] !== '-') { b.act = Act.STUN; b.dur = p === 0 ? 16 : 28; b.t = t - W; b.sinceHit = t - W; }
    };
  } else if ((m = d.match(/^hurt:(\w+)@([\d.]+)$/))) { const p = pn(m[1]); b.punch = p; b.act = Act.RECOVER; b.dur = PUNCH[p].recover; to = +m[2]; set = (t) => { a.act = Act.STUN; a.dur = 30; a.t = t; b.t = t; a.sinceHit = t; }; }
  else if ((m = d.match(/^(slipL|slipR|duck|pull)@([\d.]+)$/))) { a.evade = ['slipL', 'slipR', 'duck', 'pull'].indexOf(m[1]) as 0; to = +m[2]; set = (t) => { a.act = Act.EVADE; a.dur = 24; a.t = t; }; }
  else if ((m = d.match(/^(read|block):(\w+)@([\d.]+)$/))) { const p = pn(m[2]), W = PUNCH[p].windup, v = m[1] === 'read'; to = +m[3] * W; set = (t) => { a.act = Act.REFLEX; a.reflexPunch = p; a.verdict = v ? Verdict.READ : Verdict.HALF; a.dur = W + 6; a.t = t; b.act = t < W ? Act.WINDUP : Act.RECOVER; b.punch = p; b.nThrown = 1; b.dur = W; b.t = t < W ? t : t - W; if (!v && t >= W) a.sinceHit = t - W; }; }
  else if ((m = d.match(/^feint:(\w+)@([\d.]+)$/))) { const p = pn(m[1]), W = PUNCH[p].windup, c = Math.round(W * 0.6); to = c + +m[2]; a.punch = p; a.nThrown = 1; set = (t) => { if (t < c) { a.act = Act.WINDUP; a.dur = W; a.t = t; } else { a.act = Act.FEINT; a.dur = 7; a.t = t - c; } }; }
  else if (d === 'guard') { a.act = Act.GUARD; to = 40; }
  else if ((m = d.match(/^(down|count):(\w+)([@:])([\d.]+)$/))) {
    const p = pn(m[2]), cnt = m[1] === 'count'; b.punch = p; a.act = Act.DOWN; b.act = Act.CINEMATIC; b.t = a.t = 0; s.phase = Phase.COUNT;
    s.lastKd = { tick: 10000 + (cell.fall ?? 0) * 2, by: 1, punch: p, p: 0.1, bits: 3, top: 0, topP: 0.9, counter: false, setup: [] } as never;
    s.count = { side: 0, t: 0, n: 0, seq: [0, 0, 0, 0], pos: 0, misses: 0 };
    to = cnt ? 330 : +m[4]; const g = +m[4]; set = (t) => { s.tick = 10014 + (cell.fall ?? 0) * 2 + t; s.count!.t = t; if (cnt && t > 150) s.count!.pos = Math.round(g * 4); };
  } else if ((m = d.match(/^up@([\d.]+)$/))) { to = +m[1]; set = (t) => { a.act = Act.CINEMATIC; a.dur = 55; a.t = t; a.invuln = 75; }; }
  else if (d === 'win' || d === 'lose') { s.phase = Phase.OVER; s.winner = d === 'win' ? 0 : 1; a.act = b.act = Act.CINEMATIC; to = 90; }
  else if (d === 'corner') { s.phase = Phase.COUNT; s.count = { side: 1, t: 0, n: 0, seq: [0], pos: 0, misses: 0 }; a.act = Act.CINEMATIC; b.act = Act.DOWN; to = 90; }
  else if (d === 'stool') { s.phase = Phase.CORNER; a.act = b.act = Act.CINEMATIC; to = 90; }
  else if (d === 'intro') { s.phase = Phase.INTRO; to = 40; set = (t) => { s.pt = t; }; }
  else to = 30;
  return { s, from, to, set };
}

const CAMS: Record<string, [number, number, number, number, number, number, number]> = {
  // azimuth from his front, height, distance, target y, target z, fov, target x
  front: [0, 1.35, 5.2, 0.95, 0.1, 24, 0], tq: [38, 1.4, 5.2, 0.95, 0.15, 24, 0], side: [90, 1.3, 5.4, 0.95, 0.45, 25, 0], sideR: [-90, 1.3, 5.4, 0.95, 0.45, 25, 0], back: [160, 1.5, 5.2, 0.95, 0.1, 24, 0],
  bust: [12, 1.62, 1.9, 1.48, 0.1, 24, 0], bustq: [45, 1.60, 1.9, 1.46, 0.1, 24, 0], face: [8, 1.62, 1.15, 1.575, 0.12, 17, 0], face3: [40, 1.62, 1.15, 1.575, 0.12, 17, 0], faceS: [88, 1.62, 1.15, 1.575, 0.12, 17, 0], faceL: [25, 1.3, 1.15, 1.575, 0.12, 17, 0],
  elbow: [70, 1.2, 1.6, 1.15, 0.0, 20, 0.1], elbowB: [140, 1.3, 1.6, 1.2, 0.0, 22, 0.1], knee: [60, 0.7, 1.6, 0.5, 0.1, 20, 0], hips: [140, 1.0, 2.2, 0.85, 0, 22, 0],
  floor: [62, 1.5, 5.2, 0.35, -0.55, 26, 0], floorF: [15, 1.2, 5.0, 0.35, -0.3, 26, 0], floorT: [90, 4.4, 2.2, 0.1, -0.6, 32, 0], ribs: [60, 1.2, 2.4, 1.2, 0.1, 22, 0], glove: [20, 1.55, 1.2, 1.48, 0.3, 20, 0.05], backq: [150, 1.55, 2.2, 1.35, 0, 24, 0], legs: [30, 0.7, 2.6, 0.45, 0.1, 24, 0],
};

async function draw(cell: Cell, x: number, y: number, w: number, h: number): Promise<void> {
  const A = await rig(cell.a ?? 'std', cell.sp?.[0] ?? false, 0), B = await rig(cell.b ?? 'dark', cell.sp?.[1] ?? false, 1);
  for (const q of rigs.values()) q.object.removeFromParent();
  A.object.position.set(0, 0, -D / 2); B.object.position.set(0, 0, D / 2); A.object.rotation.y = 0; B.object.rotation.y = Math.PI;
  scene.add(A.object, B.object); A.setView('full'); B.setView('full'); B.object.visible = !cell.solo;
  const { s, from, to, set } = stage(cell);
  const warm = structuredClone(s); for (const f of warm.f) { f.act = Act.IDLE; f.t = 0; } if (!['stool', 'win', 'lose', 'corner', 'intro'].includes(cell.do)) { warm.phase = Phase.FIGHT; warm.count = null; }
  A.anim.cut(); B.anim.cut(); A.anim.damage = B.anim.damage = cell.dmg ?? 0;
  const both = (st: SimState, dt: number) => { A.update(st.f[0], st.f[0], st.f[1], st, 0, dt, D); B.update(st.f[1], st.f[1], st.f[0], st, 0, dt, D); };
  for (let i = 0; i < 24; i++) both(warm, 1 / 60);
  for (let t = from; ; t = Math.min(to, t + 1)) { set(t); both(s, 1 / 60); if (t >= to) break; }
  const [az, cy, dist, ty, tz, fov, tx] = CAMS[cell.cam] ?? CAMS.front;
  if (cell.cam === 'fp' || cell.cam === 'fp2') {
    A.setView('fp'); both(s, 1 / 60); const e = A.headWorld(new THREE.Vector3());
    if (cell.cam === 'fp') cam.position.set(e.x - 0.03, e.y + 0.075, e.z - 0.27); else cam.position.copy(e);
    cam.lookAt(0, 1.42, D / 2); cam.fov = 48;
  } else if (cell.cam === 'vs') { // what the other man sees coming
    B.setView('fp'); both(s, 1 / 60); const e = B.headWorld(new THREE.Vector3());
    cam.position.set(e.x + 0.03, e.y + 0.075, e.z + 0.27); cam.lookAt(0, 1.40, -D / 2); cam.fov = 46;
  } else {
    const an = THREE.MathUtils.degToRad(az), z0 = -D / 2;
    cam.position.set(Math.sin(an) * dist + tx, cy, Math.cos(an) * dist + z0 + tz); cam.lookAt(tx, ty, z0 + tz); cam.fov = fov;
    if (cell.cam.startsWith('head')) { // rides with the head
      const e = A.headWorld(new THREE.Vector3()), q = A.headQuat(new THREE.Quaternion()), a = { head: 0, headQ: 0.7, headS: 1.5 }[cell.cam] ?? 0;
      const o = new THREE.Vector3(Math.sin(a), 0.04, -Math.cos(a)).applyQuaternion(q); cam.position.copy(e).addScaledVector(o, 1.05); cam.lookAt(e.x, e.y - 0.03, e.z); cam.fov = 17;
    }
  }
  if (cell.do === 'rest') { const m = A.solver.sink.boneMatrices as Float32Array; m.fill(0); for (let i = 0; i < 36; i++) for (let k = 0; k < 4; k++) m[i * 16 + k * 5] = 1; A.solver.sink.touch(); }
  const ph = cell.phantom ? buildPhantom(A, 0x1f5bff) : null;
  if (ph) { A.object.add(ph.object); ph.set(...cell.phantom!); }
  key.target.position.set(0, 0.9, 0);
  cam.aspect = w / h; cam.updateProjectionMatrix();
  r.setViewport(x, y, w, h); r.setScissor(x, y, w, h); r.setScissorTest(true); r.clear(); r.render(scene, cam);
  ph?.dispose(); ph?.object.removeFromParent();
}
async function sheet(cells: Cell[], cols: number, w: number, h: number): Promise<void> {
  const rows = Math.ceil(cells.length / cols); r.setSize(cols * w, rows * h);
  for (let i = 0; i < cells.length; i++) await draw(cells[i], (i % cols) * w, (rows - 1 - Math.floor(i / cols)) * h, w, h);
}
/** Whole fights with random hands: how far does anything jump in one frame, does anything go through the floor, what does it cost. */
async function trial(fights: number): Promise<unknown> {
  const A = await rig('std', false, 0), B = await rig('dark', true, 1), R = [A, B];
  A.object.position.set(0, 0, -D / 2); B.object.position.set(0, 0, D / 2); A.object.rotation.y = 0; B.object.rotation.y = Math.PI;
  const worst: { d: number; what: string }[] = []; let ms = 0, n = 0, low = 9, contacts = 0, miss = 0, missMax = 0;
  const last = R.map(() => new Map<string, THREE.Vector3>()), was = ['', ''];
  for (let k = 0; k < fights; k++) {
    const s = createFight({ specs: [0, 1].map((i) => ({ id: String(i), body: { ...PLAYER_BODY, southpaw: i === 1 }, mind: PLAYER_MIND })) as never, noIntro: k % 2 === 0, seed: 77 + k * 31 } as never);
    let seed = 5 + k; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const m = [0, 0];
    last.forEach((q) => q.clear());
    for (let i = 0; i < 60 * 150 && !(s.phase === Phase.OVER && s.pt > 200); i++) {
      for (const j of [0, 1]) m[j] = rnd() < 0.09 ? 1 << Math.floor(rnd() * 10) : 0;
      step(s, m[0], m[1]);
      const t0 = performance.now(); A.update(s.f[0], s.f[0], s.f[1], s, 0, 1 / 60, D); B.update(s.f[1], s.f[1], s.f[0], s, 0, 1 / 60, D); ms += performance.now() - t0; n++;
      for (const j of [0, 1]) {
        const v = R[j].solver, f = s.f[j], tag = `${s.phase}/${f.act}.${f.punch}@${Math.round(f.t)}/${f.dur} t${s.tick} k${k}`;
        const pts: [string, THREE.Vector3][] = [['eye', v.eye], ['chin', v.chin], ['g0', v.glove[0]], ['g1', v.glove[1]], ['e0', v.elbow[0]], ['e1', v.elbow[1]], ['k0', v.knee[0]], ['k1', v.knee[1]]];
        for (const [nm, p] of pts) {
          const o = last[j].get(nm); if (o) { const d = o.distanceTo(p); if (d > (nm[0] === 'g' ? 0.22 : 0.12)) worst.push({ d: +d.toFixed(3), what: `${nm}${j} ${was[j]} -> ${tag}` }); o.copy(p); } else last[j].set(nm, p.clone());
          low = Math.min(low, p.y);
        }
        if (f.act === Act.WINDUP && f.t >= f.dur - 1 && s.f[1 - j].act === Act.IDLE) { const h = f.punch % 2 ? 1 : 0, g = R[j].gloveWorld(h ? 'rear' : 'lead', new THREE.Vector3()), c = f.punch === 4 ? null : R[1 - j].object.localToWorld(R[1 - j].solver.chin.clone()); if (c) { const d = g.distanceTo(c); contacts++; miss += d; missMax = Math.max(missMax, d); } }
        was[j] = tag;
      }
    }
  }
  worst.sort((a, b) => b.d - a.d);
  return { frames: n, msPerFrameBoth: +(ms / n).toFixed(3), lowest: +low.toFixed(3), contacts, meanGloveToChin: +(miss / contacts).toFixed(3), missMax: +missMax.toFixed(3), jumps: worst.length, worst: worst.slice(0, 24).map((q) => q.d + ' ' + q.what) };
}
declare global { interface Window { lab: unknown } }
// The real card, by index: r0, r1, ...
(await import('../src/brain/roster')).ROSTER.forEach((o: { look: Look }, i: number) => { LOOKS['r' + i] = o.look; });
window.lab = { sheet, trial, LOOKS, rigs, scene, r, step, IN };

if (!location.search.includes('headless')) {
  // Interactive: pick a state, orbit with the pointer.
  const states = ['idle', 'jab@1', 'cross@1', 'hook@1', 'upper@1', 'body@1', 'guard', 'duck@8', 'down:cross@80', 'stool', 'win'];
  const ui = document.getElementById('ui')!; const sel = document.createElement('select'); states.forEach((q) => sel.add(new Option(q))); ui.append(sel);
  const go = () => void sheet([{ do: sel.value, cam: 'front' }, { do: sel.value, cam: 'tq' }, { do: sel.value, cam: 'side' }, { do: sel.value, cam: 'face' }], 2, innerWidth / 2 | 0, innerHeight / 2 | 0);
  sel.onchange = go; go();
}
