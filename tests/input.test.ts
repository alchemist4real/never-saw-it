import { afterEach, describe, expect, it, vi } from 'vitest';
import { IN, PUNCH, T } from '../src/sim';
import { Edges } from '../src/input/edges';
import { Stick, STICK_EVADE } from '../src/input/gamepad';
import { Gestures, type Role } from '../src/input/gestures';

const NAME: Record<number, string> = {
  [IN.JAB]: 'JAB', [IN.CROSS]: 'CROSS', [IN.HOOK]: 'HOOK', [IN.UPPER]: 'UPPER', [IN.BODY]: 'BODY',
  [IN.SLIP_L]: 'SLIP_L', [IN.SLIP_R]: 'SLIP_R', [IN.DUCK]: 'DUCK', [IN.PULL]: 'PULL',
};

/** Plays traces the way a phone does: samples at `hz`, the game ticking at 60. */
function rig() {
  const log: { what: string; t: number }[] = [];
  let now = 0;
  const g = new Gestures({
    fire: (b) => log.push({ what: NAME[b], t: now }),
    guard: (on) => log.push({ what: on ? 'GUARD' : 'guard off', t: now }),
  });
  const tick = (to: number) => { while (Math.floor(now / 16.67) < Math.floor(to / 16.67)) { now = (Math.floor(now / 16.67) + 1) * 16.67; g.tick(now); } now = to; };
  return {
    g, log, tick,
    at: (t: number, f: () => void) => { tick(t); f(); },
    names: () => log.map((l) => l.what),
    punches: () => log.map((l) => l.what).filter((w) => !/guard/i.test(w)),
  };
}

type P = [t: number, x: number, y: number];
function play(points: P[], role: Role = 'punch', thumb: -1 | 0 | 1 = role === 'punch' ? 1 : -1, r = rig(), id = 1) {
  points.forEach(([t, x, y], i) => r.at(t, () => {
    if (i === 0) r.g.down(id, role, x, y, t, thumb);
    else if (i === points.length - 1) r.g.up(id, x, y, t);
    else r.g.move(id, x, y, t);
  }));
  return r;
}

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** A human flick: lands, presses, accelerates, decelerates, wobbles, and arcs around the base of the thumb. */
function flick(deg: number, o: { len?: number; ms?: number; press?: number; hz?: number; arc?: number; noise?: number; t0?: number } = {}): P[] {
  const { len = 60, ms = 90, press = 20, hz = 120, arc = 0, noise = 0.8, t0 = 5 } = o;
  const x0 = 280, y0 = 600, pts: P[] = [[t0, x0, y0]];
  for (let t = 1000 / hz; t < press + ms; t += 1000 / hz) {
    const u = Math.max(0, (t - press) / ms), s = u * u * (3 - 2 * u);
    const a = ((deg + arc * s) * Math.PI) / 180;
    pts.push([t0 + t, x0 + Math.cos(a) * len * s + (rnd() - 0.5) * 2 * noise, y0 - Math.sin(a) * len * s + (rnd() - 0.5) * 2 * noise]);
  }
  const e = pts[pts.length - 1];
  pts.push([e[0] + 8, e[1], e[2]]);
  return pts;
}

describe('right thumb', () => {
  it('a tap is a jab, on release', () => {
    const r = play([[0, 280, 600], [30, 281, 601], [55, 281.5, 601]]);
    expect(r.names()).toEqual(['JAB']);
    expect(r.log[0].t).toBeLessThanOrEqual(56);
  });

  it('a press that does not let go is a jab anyway, once', () => {
    const r = play([[0, 280, 600], [20, 281, 600], [400, 281, 600]]);
    expect(r.names()).toEqual(['JAB']);
    expect(r.log[0].t).toBeLessThan(120);
  });

  it('a fat, rolling tap is still a jab', () => {
    expect(play([[0, 280, 600], [16, 282, 603], [32, 284, 606], [60, 285, 608]]).names()).toEqual(['JAB']);
  });

  it('knows every direction, before the thumb lifts', () => {
    for (const [deg, want] of [[180, 'CROSS'], [0, 'HOOK'], [90, 'UPPER'], [270, 'BODY']] as const) {
      const pts = flick(deg), r = play(pts);
      expect(r.names()).toEqual([want]);
      expect(r.log[0].t).toBeLessThan(pts[pts.length - 1][0] - 20);
    }
  });

  it('fires within 45 ms of a normal flick starting to move', () => {
    const r = play(flick(180, { press: 0, t0: 0 }));
    expect(r.log[0].t).toBeLessThan(45);
  });

  it('survives 4000 sloppy flicks', () => {
    let wrong = 0, extra = 0;
    const N = 4000;
    for (let i = 0; i < N; i++) {
      const k = i & 3;
      // A sideways grip: off by up to 28 degrees, mostly the way the joint bends.
      const r = play(flick(k * 90 - 12 + (rnd() - 0.5) * 56, {
        len: 28 + rnd() * 90, ms: 55 + rnd() * 110, press: rnd() * 45, hz: [60, 90, 120, 240][(rnd() * 4) | 0], arc: (rnd() - 0.5) * 40, noise: rnd() * 1.4,
      }));
      const p = r.punches();
      if (p[0] !== ['HOOK', 'UPPER', 'CROSS', 'BODY'][k]) wrong++;
      if (p.length > 1) extra++;
    }
    expect(wrong / N).toBeLessThan(0.01);
    expect(extra / N).toBeLessThan(0.01);
  });

  it('survives 2000 sloppy taps', () => {
    let bad = 0;
    for (let i = 0; i < 2000; i++) {
      const ms = 25 + rnd() * 130, a = rnd() * 6.28, roll = rnd() * 7, pts: P[] = [[0, 280, 600]];
      for (let t = 8; t < ms; t += 8) pts.push([t, 280 + Math.cos(a) * roll * (t / ms) + rnd(), 600 + Math.sin(a) * roll * (t / ms) + rnd()]);
      pts.push([ms, pts[pts.length - 1][1], pts[pts.length - 1][2]]);
      if (play(pts).names().join() !== 'JAB') bad++;
    }
    expect(bad).toBe(0);
  });

  it('press, hesitate a moment, then swipe: only the swipe', () => {
    for (const [deg, want] of [[180, 'CROSS'], [0, 'HOOK']] as const) expect(play(flick(deg, { press: 75, ms: 110 })).names()).toEqual([want]);
  });

  it('a slow, unsure swipe is one swipe and no jab', () => {
    const pts: P[] = [[0, 280, 600]];
    for (let t = 16; t <= 240; t += 16) pts.push([t, 280 - t * 0.13, 600 + t * 0.01]);
    pts.push([250, 249, 602]);
    expect(play(pts).names()).toEqual(['CROSS']);
  });

  const stroke = (from: P, dx: number, dy: number, ms: number, n = 8): P[] =>
    Array.from({ length: n }, (_, i) => [from[0] + (ms * (i + 1)) / n, from[1] + (dx * (i + 1)) / n, from[2] + (dy * (i + 1)) / n]);
  const last = (p: P[]) => p[p.length - 1];
  const chain = (...s: [number, number, number][]) => {
    const pts: P[] = [[0, 280, 600]];
    for (const [dx, dy, ms] of s) pts.push(...stroke(last(pts), dx, dy, ms));
    return pts;
  };
  const lift = (p: P[]): P[] => [...p, [last(p)[0] + 5, last(p)[1], last(p)[2]]];

  it('flick, come home, flick again: two crosses, and no hook in between', () => {
    expect(play(lift(chain([-50, 4, 70], [44, -2, 90], [-50, 3, 70]))).names()).toEqual(['CROSS', 'CROSS']);
  });
  it('left then all the way right is cross, hook', () => {
    expect(play(lift(chain([-45, 0, 70], [90, 5, 110]))).names()).toEqual(['CROSS', 'HOOK']);
  });
  it('left, then back at speed and off the glass is cross, hook too', () => {
    expect(play(lift(chain([-45, 0, 70], [42, 5, 70]))).names()).toEqual(['CROSS', 'HOOK']);
  });
  it('turns a corner: hook then uppercut', () => {
    expect(play(lift(chain([48, -4, 70], [-4, -50, 70]))).names()).toEqual(['HOOK', 'UPPER']);
  });
  it('press, wait, then swipe: the one-two without lifting', () => {
    const p: P[] = [[0, 280, 600], [100, 280.5, 600], [250, 280.5, 601]];
    p.push(...stroke(last(p), -40, 0, 60));
    expect(play(lift(p)).names()).toEqual(['JAB', 'CROSS']);
  });
  it('one long curling swipe is one punch', () => {
    const pts: P[] = [[0, 300, 500]];
    for (let i = 1; i <= 20; i++) { const a = ((90 + i * 4.2) * Math.PI) / 180; pts.push([i * 8, 300 + 110 * Math.cos(a), 610 - 110 * Math.sin(a)]); }
    expect(play(lift(pts)).names()).toEqual(['CROSS']);
  });
  it('pointercancel throws nothing', () => {
    const r = rig();
    r.at(0, () => r.g.down(1, 'punch', 280, 600, 0, 1));
    r.at(30, () => r.g.cancel(1));
    r.tick(300);
    expect(r.log).toEqual([]);
  });
});

describe('left thumb', () => {
  it('guards on contact and lets go on release', () => {
    const r = play([[0, 90, 600], [300, 90, 601], [400, 90, 601]], 'guard');
    expect(r.log).toEqual([{ what: 'GUARD', t: 0 }, { what: 'guard off', t: 400 }]);
  });
  it('swipes out of the guard, and shells up again if the thumb stays', () => {
    const r = rig();
    const pts = flick(180, { t0: 0 });
    pts.pop();
    pts.push([600, last2(pts)[0], last2(pts)[1]]);
    play(pts, 'guard', -1, r);
    expect(r.names()).toEqual(['GUARD', 'guard off', 'SLIP_L', 'GUARD', 'guard off']);
  });
  it('every defence, mirrored for the other thumb', () => {
    for (const [deg, want] of [[190, 'SLIP_L'], [14, 'SLIP_R'], [104, 'PULL'], [284, 'DUCK']] as const) {
      expect(play(flick(deg, { arc: 15 }), 'guard').punches()).toEqual([want]);
    }
  });
  it('a slip straight after a punch does not pull the punch', () => {
    const r = rig();
    play([[0, 280, 600], [40, 280, 600]], 'punch', 1, r, 1);
    play(flick(180, { t0: 100, press: 15 }), 'guard', -1, r, 2);
    expect(r.names()).toEqual(['JAB', 'SLIP_L']);
  });
  it('a guard touch straight after a punch is a feint, in time for a jab', () => {
    const r = rig();
    play([[0, 280, 600], [40, 280, 600]], 'punch', 1, r, 1);
    play([[90, 90, 600], [250, 90, 600]], 'guard', -1, r, 2);
    expect(r.names()).toEqual(['JAB', 'GUARD', 'guard off']);
    const windowMs = (PUNCH[0].windup * T.feintUntil * 1000) / 60;
    expect(r.log[1].t - r.log[0].t).toBeLessThan(windowMs);
  });
  it('even a quick tap is one guard edge', () => {
    const r = rig();
    play([[0, 280, 600], [40, 280, 600]], 'punch', 1, r, 1);
    play([[60, 90, 600], [85, 90, 600]], 'guard', -1, r, 2);
    expect(r.names()).toEqual(['JAB', 'GUARD', 'guard off']);
  });
  it('both thumbs at once', () => {
    const r = rig();
    r.at(0, () => r.g.down(1, 'guard', 90, 600, 0, -1));
    play(flick(0, { t0: 50 }), 'punch', 1, r, 2);
    r.at(400, () => r.g.up(1, 90, 600, 400));
    expect(r.names()).toEqual(['GUARD', 'HOOK', 'guard off']);
  });
});
const last2 = (p: P[]): [number, number] => [p[p.length - 1][1], p[p.length - 1][2]];

describe('what the sim is fed', () => {
  it('one edge per tick, in order', () => {
    const e = new Edges();
    e.push(IN.CROSS, 0); e.push(IN.HOOK, 5);
    expect([e.take(16), e.take(16), e.take(16)]).toEqual([IN.CROSS, IN.HOOK, 0]);
  });
  it('a slip and a punch in one chord come out slip first', () => {
    const e = new Edges();
    e.push(IN.SLIP_L | IN.JAB, 0);
    expect([e.take(1), e.take(1)]).toEqual([IN.SLIP_L, IN.JAB]);
  });
  it('guard is a level, a flash of guard still counts, a re-grip shows its gap', () => {
    const e = new Edges();
    e.guard('touch', true);
    expect([e.take(1), e.take(2)]).toEqual([IN.GUARD, IN.GUARD]);
    e.guard('touch', false); e.guard('touch', true);
    expect([e.take(3), e.take(4)]).toEqual([0, IN.GUARD]);
    e.guard('touch', false);
    expect(e.take(5)).toBe(0);
    e.guard('Space', true); e.guard('Space', false);
    expect([e.take(6), e.take(7)]).toEqual([IN.GUARD, 0]);
  });
  it('two hands on the guard: letting one go is not letting go', () => {
    const e = new Edges();
    e.guard('Space', true); e.guard('touch', true); e.guard('Space', false);
    expect(e.take(1)).toBe(IN.GUARD);
  });
  it('old presses go stale, injected ones do not', () => {
    const e = new Edges();
    e.push(IN.JAB, 0); e.inject(IN.WATER);
    expect(e.take(5000)).toBe(IN.WATER);
  });
  it('a stick fires on the way out, once, and again when swung', () => {
    const s = new Stick(STICK_EVADE), xs: [number, number][] = [[-0.2, 0], [-0.5, 0], [-0.8, 0], [-1, 0.1], [-0.45, 0], [-0.9, 0], [0, 0.95], [0, 0], [0, 1]];
    expect(xs.map(([x, y]) => s.read(x, y))).toEqual([0, 0, IN.SLIP_L, 0, 0, 0, IN.DUCK, 0, IN.DUCK]);
  });
});

/** The real createInput, on a fake pane of glass. */
async function glass(W: number, H: number, coarse = true) {
  vi.resetModules();
  const docs = new EventTarget(), win = new EventTarget();
  const stage = { style: {} as Record<string, string> };
  vi.stubGlobal('innerWidth', W); vi.stubGlobal('innerHeight', H);
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: coarse && /coarse/.test(q) }));
  vi.stubGlobal('addEventListener', win.addEventListener.bind(win)); vi.stubGlobal('removeEventListener', win.removeEventListener.bind(win));
  vi.stubGlobal('Element', class {}); vi.stubGlobal('HTMLElement', class {});
  vi.stubGlobal('document', Object.assign(docs, { hidden: false, getElementById: () => stage, documentElement: { classList: { toggle() {} } } }));
  const { initOrientation, isTurned } = await import('../src/app/orient');
  const { createInput } = await import('../src/input');
  initOrientation();
  const surface = Object.assign(new EventTarget(), { style: { setProperty() {} }, setPointerCapture() {} });
  const input = createInput(surface as unknown as HTMLElement);
  const now = performance.now();
  const send = (type: string, id: number, x: number, y: number, ms: number) => {
    const e = new Event(type, { cancelable: true });
    for (const [k, v] of Object.entries({ pointerId: id, pointerType: 'touch', button: 0, clientX: x, clientY: y, timeStamp: now + ms })) Object.defineProperty(e, k, { value: v });
    surface.dispatchEvent(e);
  };
  const swipe = (x: number, y: number, dx: number, dy: number, id = 1) => {
    send('pointerdown', id, x, y, 0);
    for (let i = 1; i <= 6; i++) send('pointermove', id, x + (dx * i) / 6, y + (dy * i) / 6, i * 10);
    send('pointerup', id, x + dx, y + dy, 66);
    const got = [input.sample(), input.sample()].map((m) => m & ~IN.GUARD).filter(Boolean);
    return got.map((m) => NAME[m]).join();
  };
  return { input, send, swipe, win, isTurned };
}

describe('createInput', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('phone held sideways: right half punches, left half defends', async () => {
    const g = await glass(844, 390);
    expect(g.isTurned()).toBe(false);
    expect([g.swipe(700, 280, -50, 0), g.swipe(700, 280, 50, 0), g.swipe(700, 280, 0, -50), g.swipe(700, 280, 0, 50)]).toEqual(['CROSS', 'HOOK', 'UPPER', 'BODY']);
    expect([g.swipe(130, 280, -50, 0), g.swipe(130, 280, 50, 0), g.swipe(130, 280, 0, -50), g.swipe(130, 280, 0, 50)]).toEqual(['SLIP_L', 'SLIP_R', 'PULL', 'DUCK']);
  });

  it('phone held upright, page turned a quarter: the same gestures, as the player sees them', async () => {
    const g = await glass(390, 844);
    expect(g.isTurned()).toBe(true);
    // The stage reads clockwise: its right is the bottom of the glass, its up is the right of the glass.
    const R = [110, 700] as const, L = [110, 130] as const;
    const right = [0, 50] as const, left = [0, -50] as const, up = [50, 0] as const, down = [-50, 0] as const;
    expect([left, right, up, down].map((d) => g.swipe(R[0], R[1], d[0], d[1]))).toEqual(['CROSS', 'HOOK', 'UPPER', 'BODY']);
    expect([left, right, up, down].map((d) => g.swipe(L[0], L[1], d[0], d[1]))).toEqual(['SLIP_L', 'SLIP_R', 'PULL', 'DUCK']);
  });

  it('ignores the outermost edge, forgets everything on blur', async () => {
    const g = await glass(844, 390);
    expect(g.swipe(840, 200, -80, 0)).toBe('');
    g.send('pointerdown', 3, 120, 300, 0);
    expect(g.input.sample()).toBe(IN.GUARD);
    g.win.dispatchEvent(new Event('blur'));
    expect(g.input.sample()).toBe(0);
  });

  it('a lost touch is not a punch', async () => {
    const g = await glass(844, 390);
    g.send('pointerdown', 1, 700, 280, 0); g.send('pointercancel', 1, 700, 280, 20);
    expect([g.input.sample(), g.input.sample()]).toEqual([0, 0]);
  });
});
