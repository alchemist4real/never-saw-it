/** FightView: puts the hall, two men, what they believe, a camera and a darkroom together. */
import { PCFShadowMap, Scene, Vector3, WebGLRenderer, type DataTexture } from 'three';
import type { FightView, FrameInfo, Look, Pov, Quality } from '../contracts';
import { Act, Phase, cloneState, onRopes, type KnockdownRecord, type Side, type SimEvent, type SimState } from '../sim';
import { Belief, inkOf } from './belief';
import { Cameras } from './cameras';
import { BLUE, Effects, RED } from './effects';
import { FIGHT_DISTANCE, createFighterRig, createPhantom, type FighterRig } from './fighter';
import { Floor } from './floor';
import { Post, neutralLook, type Look2D } from './post';
import { Referee } from './referee';
import { Tape, copyInto, type Frame } from './tape';
import { noiseTexture } from './textures';
import { ROPE, World } from './world';

const TIER: Record<Quality, { dpr: number; samples: number; echoes: number }> = {
  low: { dpr: 1, samples: 2, echoes: 0 }, medium: { dpr: 1.5, samples: 4, echoes: 1 }, high: { dpr: 2, samples: 4, echoes: 2 },
};
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const a1 = new Vector3(), a2 = new Vector3(), a3 = new Vector3(), a4 = new Vector3();

export class Stage implements FightView {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly cams = new Cameras();
  readonly world: World;
  private readonly noise: DataTexture;
  private readonly post: Post;
  private readonly fx: Effects;
  private readonly ref: Referee;
  private readonly floor = new Floor(FIGHT_DISTANCE);
  private rigs: [FighterRig, FighterRig] | null = null;
  private belief: Belief | null = null;
  private pov: Pov = 'fighter';
  private fp: Side | null = null;
  private readonly L: Look2D = neutralLook();
  private ghost = 0; private kick = 0; private hurt = 0; private t = 0;
  private lastTick = -1; private lastPhase: Phase | -1 = -1;
  private live = new Tape(260); private kept = new Tape(260);
  private keepAt = -1; private keptKd: KnockdownRecord | null = null;
  private pops: number[] = [];
  private readonly refAt = new Vector3();
  private lost = false; private dead = false; private token = 0;
  private dpr = 1; private scale = 1; private q: Quality;
  /** Turn off in the lab: software GL would always end on the lowest rung. */
  auto = true;
  /** What the settings asked for. `q` may have come down from there on its own, and stays down. */
  private asked: Quality;
  private slowT = 0; private frames = 0; private bad = 0;
  private ko: Replay | null = null;

  constructor(private readonly canvas: HTMLCanvasElement, quality: Quality) {
    this.q = this.asked = quality;
    const r = (this.renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' }));
    r.setClearColor(0x000000, 1); r.shadowMap.enabled = true; r.shadowMap.type = PCFShadowMap; r.info.autoReset = false;
    canvas.addEventListener('webglcontextlost', this.onLost); canvas.addEventListener('webglcontextrestored', this.onBack);
    this.noise = noiseTexture();
    this.world = new World(this.scene, this.noise, quality);
    this.fx = new Effects(this.scene); this.ref = new Referee(this.scene);
    this.post = new Post(r, this.noise);
    this.resize();
  }
  private onLost = (e: Event) => { e.preventDefault(); this.lost = true; };
  private onBack = () => { this.lost = false; };

  async setFighters(looks: [Look, Look], southpaw: [boolean, boolean]): Promise<void> {
    const mine = ++this.token;
    const pair = await Promise.all([createFighterRig(looks[0], southpaw[0]), createFighterRig(looks[1], southpaw[1])]);
    if (mine !== this.token || this.dead) { pair[0].dispose(); pair[1].dispose(); return; }
    const swap = this.pov === 'solo' && this.rigs !== null;
    this.strike();
    this.rigs = pair;
    for (const p of pair) this.scene.add(p.object);
    this.belief = new Belief(pair, createPhantom, TIER[this.q].echoes, this.fx);
    // In the look editor only the man changes, not the picture around him.
    if (!swap) this.newFight();
    // Pay for shaders now, not on the first punch.
    this.placeRigs(0, 0);
    if (!this.lost) await this.renderer.compileAsync(this.scene, this.cams.cam).catch(() => undefined);
  }
  private strike(): void {
    if (!this.rigs) return;
    this.belief?.dispose(); this.belief = null;
    for (const r of this.rigs) { r.object.removeFromParent(); r.dispose(); }
    this.rigs = null; this.fp = null;
  }

  private newFight(): void {
    this.floor.reset(0.6 + ((this.token * 1.7) % 6.28)); this.cams.reset(); this.belief?.reset(); this.fx.clear(); this.world.clearFlashes();
    this.live.clear(); this.kept.clear(); this.keepAt = -1; this.keptKd = null; this.lastTick = -1; this.lastPhase = -1;
    this.ghost = this.kick = this.hurt = 0; this.pops.length = 0; this.world.excite = 0;
  }

  setPov(p: Pov): void { if (p !== this.pov) { this.pov = p; this.cams.snap(); } }
  setQuality(q: Quality): void {
    if (q === this.asked) return;
    this.q = this.asked = q; this.scale = 1; this.bad = 0; this.world.setQuality(q); this.resize();
  }
  resize(): void {
    const w = this.canvas.clientWidth || this.canvas.width || 1, h = this.canvas.clientHeight || this.canvas.height || 1, T = TIER[this.q];
    this.dpr = Math.min(globalThis.devicePixelRatio || 1, T.dpr) * this.scale;
    this.renderer.setPixelRatio(this.dpr); this.renderer.setSize(w, h, false);
    this.post.resize(w * this.dpr, h * this.dpr, T.samples, this.q === 'low');
    this.cams.aspect = w / h;
  }

  /** Only one man is ever hollow: the one whose eyes we are using. */
  private setFp(side: Side | null): void {
    if (side === this.fp || !this.rigs) return;
    if (this.fp !== null) this.rigs[this.fp].setView('full');
    if (side !== null) this.rigs[side].setView('fp');
    this.fp = side;
  }

  private placeRigs(jitter: number, who: number): void {
    const R = this.rigs!;
    for (const i of [0, 1] as const) {
      const p = this.floor.spot[i], o = R[i].object, j = i === who ? jitter : 0;
      o.position.set(p.x + j * Math.sin(this.t * 211), 0, p.z + j * Math.cos(this.t * 173)); o.rotation.set(0, p.yaw, 0); o.updateMatrixWorld();
    }
  }

  private ropes(s: SimState): void {
    for (let i = 0; i < 4; i++) this.world.lean(i, 0, 0);
    for (const i of [0, 1] as const) {
      const p = this.floor.spot[i], ax = Math.abs(p.x), az = Math.abs(p.z), m = Math.max(ax, az), back = (m + 0.3 - ROPE) / 0.12;
      if (back < 0.05) continue;
      const side = ax > az ? (p.x > 0 ? 1 : 3) : p.z > 0 ? 0 : 2;
      const u = (side === 0 ? p.x : side === 1 ? -p.z : side === 2 ? -p.x : p.z) / ROPE;
      const hit = s.f[i].act === Act.STUN ? 1 - clamp(s.f[i].t / Math.max(1, s.f[i].dur)) : 0;
      this.world.lean(side, u, clamp(back) * (0.1 + 0.2 * hit) * (onRopes(s, i) || hit ? 1 : 0.4));
    }
  }
  private twang(side: Side, a: number): void { const p = this.floor.spot[side]; this.world.twang(Math.abs(p.x) > Math.abs(p.z) ? (p.x > 0 ? 1 : 3) : p.z > 0 ? 0 : 2, a); }

  private happen(e: SimEvent, s: SimState, me: Side | null): void {
    this.belief?.onEvent(e); this.cams.onEvent(e);
    const W = this.world, R = this.rigs!;
    switch (e.k) {
      case 'hit': {
        const j: Side = e.side === 0 ? 1 : 0, clean = e.result !== 'block', big = clamp((e.dmg - 1) / 20);
        const dx = this.floor.dx * (e.side === 0 ? 1 : -1), dz = this.floor.dz * (e.side === 0 ? 1 : -1);
        if (clean) {
          R[j].headWorld(a1); if (e.punch === 4) a1.y -= 0.45;
          a1.x -= dx * 0.08; a1.z -= dz * 0.08;
          const sw = e.punch === 2 ? 0.75 : 0, up = e.punch === 3 ? 1.1 : 0.15;
          const lead = s.f[e.side].body.southpaw ? -1 : 1;
          this.fx.sweat(a1, dx * (1 - sw * 0.6) - dz * sw * lead, up, dz * (1 - sw * 0.6) + dx * sw * lead, 0.15 + big);
          this.kick = Math.max(this.kick, 0.25 + big * 0.75);
          W.excite = Math.min(1.1, W.excite + 0.08 + big * 0.7);
          if (e.dmg > 4.5) this.pop(0.35 + big * 0.7, 0.02);
          if (e.dmg > 13) { this.pop(0.8, 0.11); this.pop(0.6, 0.2); }
          this.twang(j, 0.2 + big);
          if (me === j) {
            const lead2 = e.punch === 1 || e.punch === 4 ? -1 : 1;
            this.cams.rock(e.punch, 0.25 + big, lead2 * (s.f[e.side].body.southpaw ? -1 : 1));
            this.ghost = Math.min(1, this.ghost + big * 1.15); this.hurt = Math.min(1, this.hurt + big * 0.9);
          } else this.cams.jolt(0.12 + big * 0.55);
        } else { this.cams.jolt(me === j ? 0.3 : 0.1); if (me === j) this.cams.rock(e.punch, 0.12, 1); this.fx.sweat(R[j].headWorld(a1), dx, 0.2, dz, 0.05); }
        break;
      }
      case 'miss': if (e.how === 'evade' && s.f[e.side === 0 ? 1 : 0].evade <= 1) this.floor.turn(s.f[e.side === 0 ? 1 : 0].evade === 0 ? 0.2 : -0.2); break;
      case 'ropes': this.twang(e.side, 1.1); W.excite = Math.min(1, W.excite + 0.25); break;
      case 'down': {
        W.excite = 1.25; this.kick = 1; this.pop(1.2, 0); this.pop(1, 0.09); this.pop(0.9, 0.21); this.pop(0.8, 0.38); this.pop(0.7, 0.7);
        this.keptKd = e.kd; this.keepAt = e.kd.tick + 34; this.dustIn = 0.42; this.dustSide = e.side; this.twang(e.side, 1);
        break;
      }
      case 'up': W.excite = 0.8; this.pop(0.5, 0.1); break;
      case 'over': W.excite = 1.2; for (let i = 0; i < 6; i++) this.pop(0.7, 0.2 + i * 0.31); break;
      case 'bell': W.excite = Math.max(W.excite, 0.5); break;
      default:
    }
  }
  private dustIn = 0; private dustSide: Side = 0;
  /** Bulbs do not all fire on the same instant. */
  private pop(power: number, delay: number): void { this.pops.push(this.t + delay, power); }

  /** The hall reacts, whatever is driving it. */
  private ambience(dt: number): void {
    this.t += dt;
    for (let i = this.pops.length - 2; i >= 0; i -= 2) if (this.pops[i] <= this.t) { this.world.flash(this.pops[i + 1], this.cams.cam.position); this.pops.splice(i, 2); }
    if (this.dustIn > 0 && (this.dustIn -= dt) <= 0) { const p = this.floor.spot[this.dustSide], q = this.floor.spot[this.dustSide === 0 ? 1 : 0]; this.fx.dust(p.x + (p.x - q.x) * 0.5, p.z + (p.z - q.z) * 0.5, 1.5); this.cams.jolt(0.8); }
    this.kick *= Math.exp(-dt * 8); this.ghost *= Math.exp(-dt * 1.7); this.hurt *= Math.exp(-dt * 1.5);
    this.fx.update(dt); this.world.update(dt, this.cams.aspect);
  }

  /** Key over the lens shoulder, kicker straight across from it: every body gets an edge against the black. */
  private lights(dt: number): void {
    const c = this.cams.cam.position, S = this.cams.subject, W = this.world;
    let x = c.x - S.x, z = c.z - S.z; const l = Math.hypot(x, z) || 1; x /= l; z /= l;
    const solo = this.pov === 'solo', A = solo ? 0.6 : 0.75, out = solo ? 3.3 : 2.3, kx = x * Math.cos(A) + z * Math.sin(A), kz = z * Math.cos(A) - x * Math.sin(A);
    const k = 1 - Math.exp(-dt * 6);
    // Being looked at, a lamp low enough to find a face behind its own gloves.
    a1.set(S.x * 0.75 + kx * out, solo ? 4.3 : 5.3, S.z * 0.75 + kz * out);
    if (W.key.position.distanceTo(a1) > 2.2 || dt === 0) W.key.position.copy(a1); else W.key.position.lerp(a1, k);
    W.key.target.position.set(S.x * 0.8, 0.9, S.z * 0.8);
    a2.set(S.x - x * 5 + z * 2.8, 3.3, S.z - z * 5 - x * 2.8);
    if (W.rim.position.distanceTo(a2) > 3 || dt === 0) W.rim.position.copy(a2); else W.rim.position.lerp(a2, k);
    W.rim.target.position.set(S.x, 1.1, S.z);
  }

  frame(f: FrameInfo): void {
    if (this.lost || this.dead || !this.rigs || !this.belief || this.ko) return;
    const s = f.cur, me = f.mySide, dt = Math.min(f.dt, 0.1), R = this.rigs;
    if (s.tick < this.lastTick - 30 && this.pov !== 'solo') this.newFight();
    if (this.lastPhase !== -1 && s.phase !== this.lastPhase && (s.phase === Phase.CORNER || this.lastPhase === Phase.CORNER)) { this.cams.snap(); this.fx.clear(); }
    this.lastTick = s.tick; this.lastPhase = s.phase;

    this.floor.update(s, dt); this.world.stools.visible = s.phase === Phase.CORNER;
    if (this.pov === 'solo') { this.floor.spot[0].x = 0; this.floor.spot[0].z = 0; }
    const victim = s.f[0].act === Act.STUN || s.f[0].act === Act.DOWN ? 0 : 1;
    this.placeRigs(s.freeze > 0 ? 0.0011 * Math.min(8, s.freeze) : 0, victim);
    this.ropes(s);
    R[0].update(s.f[0], f.prev.f[0], s.f[1], s, f.alpha, dt, this.floor.dist);
    R[1].update(s.f[1], f.prev.f[1], s.f[0], s, f.alpha, dt, this.floor.dist);
    for (const e of f.events) this.happen(e, s, me);

    const mine = this.pov === 'fighter' && me !== null;
    this.gain[0] = !mine ? 0.9 : me === 0 ? 1 : 0.5; this.gain[1] = !mine ? 0.9 : me === 1 ? 1 : 0.5;
    R[1].object.visible = this.pov !== 'solo';
    if ((this.cams.shot !== 'eyes' && mine) || this.pov === 'solo') this.gain[0] = this.gain[1] = 0;
    this.belief.update(s, f.alpha, dt, this.gain);
    this.live.push(s, this.floor, this.belief.top, this.belief.topP);
    if (this.keepAt >= 0 && s.tick >= this.keepAt) this.bank();

    const counting = s.phase === Phase.COUNT && s.count !== null && s.pt > 24;
    if (s.phase === Phase.COUNT || (s.phase === Phase.OVER && s.method !== 'DEC' && s.method !== 'DRAW')) this.standRef();
    this.ref.update(counting, dt, s.count?.n ?? 0, this.refAt.x, this.refAt.z, this.lay.x, this.lay.z);
    this.ambience(dt);
    this.cams.update(this.pov, s, me, R, this.floor, this.refAt, dt);
    const shot = this.cams.shot;
    this.setFp(me !== null && (shot === 'eyes' || shot === 'canvas') ? me : null);
    this.lights(dt);
    this.grade(s, shot === 'eyes' || shot === 'canvas' ? me : null);
    this.draw(dt);
    if (dt > 0) this.watch(f.dt);
  }
  private readonly gain: [number, number] = [1, 1];
  private readonly lay = new Vector3();

  private bank(): void { const k = this.kept; this.kept = this.live; this.live = k; this.live.clear(); this.keepAt = -1; }

  /** The referee goes to the shoulder of the man on the floor. */
  private standRef(): void {
    const F = this.floor.spot, down = this.lastDown(), M = F[down], O = F[down === 0 ? 1 : 0];
    let dx = O.x - M.x, dz = O.z - M.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    this.lay.set(M.x - dx * 0.75, 0, M.z - dz * 0.75);
    const sg = (this.keptKd?.tick ?? 0) & 1 ? -1 : 1;
    this.refAt.set(clamp(M.x + dx * 0.1 - dz * 1.12 * sg, -2.65, 2.65), 0, clamp(M.z + dz * 0.1 + dx * 1.12 * sg, -2.65, 2.65));
  }
  private lastDown(): Side { return this.keptKd ? (this.keptKd.by === 0 ? 1 : 0) : 0; }

  private grade(s: SimState, me: Side | null): void {
    const L = this.L; L.kick = this.kick; L.white = 0; L.dark = 0; L.age = 0; L.ink = 1; L.silver = 0; L.exposure = s.phase === Phase.CORNER ? 0.66 : this.pov === 'solo' ? 0.78 : 1;
    L.tearR = this.belief!.tear[0]; L.tearB = this.belief!.tear[1]; L.tunnel = 0; L.ghost = 0; L.mine = -1;
    if (me === null) return;
    L.mine = me;
    const f = s.f[me];
    if (f.act === Act.DOWN) {
      // Clears as you remember.
      const c = s.count, k = c && c.side === me ? 1 - c.pos / Math.max(1, c.seq.length) : 1;
      L.tunnel = 0.3 + 0.3 * k + 0.06 * Math.sin(this.t * 2.1); L.ghost = 0.12 + 0.5 * k * (0.6 + 0.4 * Math.sin(this.t * 0.8)); return;
    }
    const low = clamp((42 - f.chin) / 42), beat = Math.pow(0.5 + 0.5 * Math.sin(this.t * (6 + low * 3)), 4);
    L.tunnel = clamp(low * (0.5 + 0.12 * beat) + this.hurt * 0.75, 0, 0.92);
    L.ghost = clamp(this.ghost * 0.9 + low * low * 0.22);
  }

  /** The lab reads these. */
  stats = { calls: 0, tris: 0, cpu: 0 };
  drawing = true;
  private draw(dt: number): void {
    if (!this.drawing) return;
    const t0 = performance.now();
    this.renderer.info.reset();
    this.post.render(this.scene, this.cams.cam, this.L, dt, this.dpr);
    this.stats.calls = this.renderer.info.render.calls; this.stats.tris = this.renderer.info.render.triangles; this.stats.cpu = performance.now() - t0;
  }

  /** If this machine cannot hold the frame, give up pixels first and effects second. */
  private watch(dt: number): void {
    if (!this.auto || dt > 0.3) return;
    this.slowT += dt;
    // Eight frames in a row at a crawl (dt is capped at a tenth of a second) is a verdict. No second opinion.
    const crawl = ++this.frames === 8 && this.slowT > 0.64;
    if (!crawl && this.frames < 90 && this.slowT < 2) return;
    const avg = this.slowT / this.frames; this.frames = 0; this.slowT = 0;
    this.bad = avg > 1 / 47 ? this.bad + 1 : 0;
    if (!crawl && this.bad < 2) return;
    this.bad = 0;
    // Far off the pace there is no point in walking down one step at a time.
    if (avg > 1 / 25 && this.q !== 'low') { this.q = 'low'; this.scale = 1; this.world.setQuality('low'); }
    else if (this.scale > 0.72) this.scale *= 0.84;
    else if (this.q !== 'low') { this.q = this.q === 'high' ? 'medium' : 'low'; this.scale = this.q === 'low' ? 0.9 : 0.85; this.world.setQuality(this.q); }
    else return;
    this.resize();
  }

  /* ---------- the signature ---------- */

  beginKnockout(): Replay | null {
    if (!this.rigs || !this.belief || !this.keptKd) return null;
    if (this.keepAt >= 0) this.bank();
    if (this.kept.n < 4) return null;
    return (this.ko = new Replay(this, this.kept, this.keptKd));
  }
  playKnockout(): Promise<Blob> {
    const r = this.beginKnockout();
    if (!r) return Promise.reject(new Error('no knockdown on tape'));
    // The last live frame is from someone else's eyes. Black goes up now, not on the next refresh.
    try { r.step(0); } catch (e) { this.endKnockout(); return Promise.reject(e as Error); }
    return new Promise((res, rej) => {
      let last = performance.now();
      const tick = (now: number) => {
        if (this.dead) { this.ko = null; rej(new Error('disposed')); return; }
        // A dropped frame must not eat the punch, and the first refresh can be stamped earlier than the call.
        const dt = clamp((now - last) / 1000, 0, 0.05); last = now;
        let more: boolean;
        try { more = this.lost || r.step(dt); } catch (e) { this.endKnockout(); rej(e as Error); return; }
        if (more) requestAnimationFrame(tick); else { this.endKnockout(); r.photo.then(res, rej); }
      };
      requestAnimationFrame(tick);
    });
  }
  endKnockout(): void { this.ko = null; this.belief?.reset(); this.belief?.hide(); this.cams.snap(); this.setFp(null); this.world.studio(null, 0); }

  private sa: SimState | null = null; private sb: SimState | null = null;
  /** Used by Replay: show one instant of the tape. */
  show(A: Frame, B: Frame, alpha: number, dt: number): void {
    const F = this.floor, R = this.rigs!, m = (p: number, q: number) => p + (q - p) * alpha;
    F.spot[0].x = m(A.x0, B.x0); F.spot[0].z = m(A.z0, B.z0); F.spot[1].x = m(A.x1, B.x1); F.spot[1].z = m(A.z1, B.z1);
    F.theta = m(A.yaw, B.yaw); F.spot[0].yaw = F.theta; F.spot[1].yaw = F.theta + Math.PI; F.dx = Math.sin(F.theta); F.dz = Math.cos(F.theta); F.dist = m(A.dist, B.dist);
    // The rigs know each other by the identity of their states, so the tape is played through one pair.
    const a = (this.sa ??= cloneState(A.s)), b = (this.sb ??= cloneState(B.s)); copyInto(a, A.s); copyInto(b, B.s);
    this.placeRigs(0, 0); this.ropes(b);
    R[0].update(b.f[0], a.f[0], b.f[1], b, alpha, dt, F.dist);
    R[1].update(b.f[1], a.f[1], b.f[0], b, alpha, dt, F.dist);
  }
  /** Everything Replay needs, without making it public API. */
  get kit() { return { rigs: this.rigs!, belief: this.belief!, cams: this.cams, floor: this.floor, fx: this.fx, look: this.L, world: this.world, ref: this.ref, post: this.post, scene: this.scene }; }
  fpFor(side: Side | null): void { this.setFp(side); }
  hall(dt: number): void { this.ambience(dt); this.lights(dt); }
  expose(dt: number): void { this.draw(dt); }

  dispose(): void {
    if (this.dead) return;
    this.dead = true; this.token++;
    this.canvas.removeEventListener('webglcontextlost', this.onLost); this.canvas.removeEventListener('webglcontextrestored', this.onBack);
    this.strike(); this.fx.dispose(); this.ref.dispose(); this.world.dispose(); this.post.dispose(); this.noise.dispose(); this.renderer.dispose();
  }
}

/** Through the eyes of the man who lost, then the picture that ran in the morning edition. */
export class Replay {
  photo: Promise<Blob>;
  private give!: (b: Blob) => void; private fail!: (e: Error) => void;
  t = 0;
  private readonly C: number; private readonly W: number; private readonly S: number;
  private readonly loser: Side;
  private stage3 = false; private burst = false;
  private readonly t1: number; private readonly t2: number; private readonly t3: number; private readonly t4: number;
  private readonly cp = new Vector3(); private readonly cl = new Vector3(); private cf = 30;

  constructor(private readonly v: Stage, private readonly tape: Tape, private readonly kd: KnockdownRecord) {
    this.photo = new Promise((a, b) => { this.give = a; this.fail = b; });
    this.loser = kd.by === 0 ? 1 : 0;
    this.C = kd.tick;
    // Walk back to where the punch began.
    let i = tape.find(kd.tick - 1);
    while (i > 0 && tape.at(i - 1).s.f[kd.by].act === Act.WINDUP && tape.at(i - 1).s.f[kd.by].punch === kd.punch && kd.tick - tape.at(i - 1).tick < 40) i--;
    this.W = Math.min(kd.tick - 8, tape.at(i).tick);
    this.S = Math.max(tape.at(0).tick, this.W - 52);
    this.t1 = (this.W - this.S) / 52 * 0.95 + 0.05;
    this.t2 = this.t1 + 1.55; this.t3 = this.t2 + 0.26; this.t4 = this.t3 + 1.4;
    const K = v.kit; K.fx.clear(); K.world.clearFlashes(); K.cams.reset(); K.belief.reset(); K.ref.update(false, 0, 0, 0, 0, 0, 0);
    v.fpFor(this.loser);
    // Let the springs in the bodies settle into the first pose.
    for (let k = 0; k < 24; k++) this.at(this.S, 1 / 60);
  }

  private at(T: number, dt: number): void {
    const tp = this.tape, i = tp.find(T), A = tp.at(i), B = tp.at(Math.min(tp.n - 1, i + 1));
    const al = B.tick === A.tick ? 1 : clamp((T - A.tick) / (B.tick - A.tick));
    this.v.show(A, B, al, dt);
  }

  /** Returns false when the freeze is over. */
  step(dt: number): boolean {
    this.t += dt;
    const { belief, cams, floor, rigs, look: L, fx, world } = this.v.kit, t = this.t, by = this.kd.by, l = this.loser, ink = l;
    L.kick = 0; L.ghost = 0; L.white = 0; L.dark = 0; L.ink = 1; L.exposure = 1; L.age = 0.55; L.tearR = L.tearB = 0; L.silver = 0; L.mine = -1;
    const sure = Math.max(0.62, inkOf(this.kd.topP));
    if (t < this.t2) {
      const pre = t < this.t1, u = pre ? t / this.t1 : (t - this.t1) / (this.t2 - this.t1);
      const T = pre ? this.S + (this.W - this.S) * u : this.W + (this.C - this.W) * Math.pow(u, 1.22);
      this.at(T, dt * (pre ? 0.9 : 0.3));
      const f = this.tape.at(this.tape.find(T));
      if (pre) { const ph = ((T - this.S) / 52 * 1.35) % 1, top = by === 0 ? f.top0 : f.top1, p = by === 0 ? f.p0 : f.p1; belief.pose(by, top, clamp(ph / 0.6), inkOf(p) * clamp(ph * 9) * (1 - clamp((ph - 0.8) * 5)), 1); }
      else belief.pose(by, this.kd.top, clamp(Math.pow(u, 1.22) * 1.12), sure, 1.15);
      cams.eyes(l, rigs, floor, dt); cams.finish(dt);
      L.dark = clamp(1 - (t - 0.05) / 0.2); L.tunnel = pre ? 0.42 + 0.2 * u : 0.62 + 0.2 * u; L.silver = pre ? 0.12 * u : 0.12 + 0.12 * (1 - u); L.kick = pre ? 0 : 0.12 * u;
      this.v.hall(dt * (pre ? 0.8 : 0.22));
    } else if (t < this.t3) {
      const u = (t - this.t2) / (this.t3 - this.t2);
      if (!this.burst) {
        this.burst = true; cams.rock(this.kd.punch, 1.2, 1);
        if (this.kd.top !== this.kd.punch) belief.break(by, this.kd.top, this.kd.topP);
      }
      this.at(this.C + 3 * u, dt * 0.35);
      belief.pose(by, this.kd.top, 1, sure, 1.1);
      if (this.kd.top !== this.kd.punch) { if (ink === 0) L.tearR = 0.1 + u; else L.tearB = 0.1 + u; }
      cams.eyes(l, rigs, floor, dt); cams.finish(dt);
      L.white = u < 0.24 ? 1 : clamp(1 - (u - 0.24) * 2.1) * 0.8; L.tunnel = 0.6; L.ghost = 0.8; L.kick = 1; if (u > 0.86) L.white = 1;
      this.v.hall(dt * 0.35);
    } else {
      const k = t - this.t3;
      if (!this.stage3) this.compose();
      // A still. Only the darkroom moves: the print comes up, the easel creeps in.
      const push = clamp(k / 1.4);
      a1.copy(this.cp).lerp(this.cl, push * 0.035);
      cams.set(a1, this.cl, this.framed(cams.aspect), 0.02); cams.finish(0);
      L.white = clamp(1 - k * 4.2); L.tunnel = 0; L.age = 0.25; L.ink = 0; L.exposure = 0.78;
    }
    this.v.expose(dt);
    if (t >= this.t4) { world.studio(null, 0); return false; }
    void fx; void RED; void BLUE;
    return true;
  }

  private framed(aspect: number): number { return aspect >= 4 / 3 ? this.cf : (2 * Math.atan((Math.tan((this.cf * Math.PI) / 360) * (4 / 3) * 0.92) / aspect) * 180) / Math.PI; }

  /** Pick the pressman who got it. */
  private compose(): void {
    this.stage3 = true;
    const { belief, cams, floor, rigs, fx, world, look: L, post, scene } = this.v.kit, by = this.kd.by, l = this.loser;
    this.v.fpFor(null); belief.hide(); world.clearFlashes(); fx.clear();
    // Hold the pose of contact and let the bodies finish arriving in it.
    // The rules put the loser on the floor the instant he is hit; the picture is the instant before that:
    // arm at full reach, head already going.
    const src = this.tape.at(this.tape.find(this.C - 1)), hit = cloneState(src.s), was = cloneState(src.s);
    const w0 = hit.f[by], l0 = hit.f[l]; w0.act = Act.WINDUP; w0.punch = this.kd.punch; w0.t = Math.max(1, w0.dur || 1); w0.dur = w0.t; hit.phase = Phase.FIGHT; hit.freeze = 0;
    was.f[by].act = Act.WINDUP; was.f[by].punch = this.kd.punch; was.f[by].t = w0.t; was.f[by].dur = w0.t;
    const still: Frame = { ...src, s: hit }, prev: Frame = { ...src, s: was };
    for (let k = 0; k < 22; k++) {
      if (k === 10) { l0.act = Act.STUN; l0.dur = 32; l0.t = 0; }
      if (k > 10) { was.f[l].act = Act.STUN; was.f[l].dur = 32; was.f[l].t = l0.t; l0.t = Math.min(7, l0.t + 1); }
      this.v.show(prev, still, 1, 1 / 60);
    }
    const W = rigs[by].headWorld(a1), H = rigs[l].headWorld(a2), sp = floor.spot;
    const hand = this.kd.punch === 0 || this.kd.punch === 2 ? 'lead' : 'rear', G = rigs[by].gloveWorld(hand, a3);
    const mx = (W.x + H.x) / 2, mz = (W.z + H.z) / 2, fyaw = sp[l].yaw;
    let best = -1e9;
    for (let i = 0; i < 24; i++) {
      const th = (i / 24) * Math.PI * 2, x = Math.sin(th), z = Math.cos(th);
      const R = 3.3, cx = mx + x * R, cz = mz + z * R;
      const sep = Math.abs((H.x - W.x) * z - (H.z - W.z) * x);
      const face = Math.sin(fyaw) * x + Math.cos(fyaw) * z, wface = Math.sin(sp[by].yaw) * x + Math.cos(sp[by].yaw) * z;
      const block = (P: Vector3, Q: { x: number; z: number }) => { const ex = P.x - cx, ez = P.z - cz, L2 = ex * ex + ez * ez, k = ((Q.x - cx) * ex + (Q.z - cz) * ez) / L2; if (k <= 0 || k >= 0.97) return 0; const px = cx + ex * k - Q.x, pz = cz + ez * k - Q.z; return clamp(1 - Math.hypot(px, pz) / 0.34); };
      // Both men in profile, a little more of the loser's face than the winner's, nothing in front of the glove.
      const sc = sep * 1.7 - Math.abs(face - 0.34) * 0.8 - Math.max(0, -wface) * 0.3 - block(G, sp[by]) * 1.6 - block(H, sp[by]) * 1.6 - block(G, sp[l]) * 1.2
        - Math.max(0, Math.max(Math.abs(cx), Math.abs(cz)) - 4.9) * 0.8 - (Math.max(Math.abs(cx), Math.abs(cz)) > 2.7 && Math.max(Math.abs(cx), Math.abs(cz)) < 3.25 ? 0.5 : 0);
      if (sc > best) { best = sc; this.cp.set(cx, 1.42, cz); }
    }
    const low = this.kd.punch === 3 ? -0.22 : 0; this.cp.y += low;
    this.cl.set(mx * 0.86 + H.x * 0.14, 1.3, mz * 0.86 + H.z * 0.14);
    this.cf = (2 * Math.atan(0.76 / this.cp.distanceTo(this.cl)) * 180) / Math.PI;
    // Sweat hangs where the glove found him.
    const dx = floor.dx * (by === 0 ? 1 : -1), dz = floor.dz * (by === 0 ? 1 : -1), hook = this.kd.punch === 2 ? 0.7 : 0, sg = this.v.kit.rigs && hand === 'lead' ? 1 : -1;
    a4.copy(H); a4.y += 0.03; if (this.kd.punch === 4) a4.y -= 0.45;
    fx.sweat(a4, dx * (1 - hook) - dz * hook * sg, this.kd.punch === 3 ? 1.3 : 0.35, dz * (1 - hook) + dx * hook * sg, 1); fx.sweat(a4, dx * 0.5, 0.9, dz * 0.5, 0.7);
    fx.update(0.085);
    cams.reset(); cams.set(this.cp, this.cl, this.cf, 0.02);
    const asp = cams.aspect; cams.aspect = 4 / 3; cams.finish(0); cams.subject.set(mx, 1.25, mz);
    this.v.hall(0);
    // Flash on the bracket, left of the lens, a touch high.
    const vx = this.cl.x - this.cp.x, vz = this.cl.z - this.cp.z, vl = Math.hypot(vx, vz) || 1;
    world.studio(a4.set(this.cp.x + (vz / vl) * 0.8, 2.15, this.cp.z - (vx / vl) * 0.8), 1.0);
    L.white = 0; L.tunnel = 0; L.ghost = 0; L.dark = 0; L.silver = 0; L.ink = 0; L.age = 0.1; L.kick = 0; L.exposure = 0.78; L.tearR = L.tearB = 0;
    try {
      const cv = post.photograph(scene, cams.cam, L, 1200, 900);
      cv.toBlob((b) => (b ? this.give(b) : this.fail(new Error('photograph'))), 'image/jpeg', 0.9);
    } catch (e) { this.fail(e as Error); }
    cams.aspect = asp;
  }
}
