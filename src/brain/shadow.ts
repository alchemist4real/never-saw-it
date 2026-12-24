import type { FrameInfo, Look, Opponent, ShadowData } from '../contracts';
import {
  Act, IN, JAB, OPEN, PLAYER_BODY, PLAYER_MIND, contextOf, other,
  type Evade, type InputMask, type Punch, type Side, type SimEvent,
} from '../sim';
import { Fighter, Got, type Plan } from './brain';
import { temper } from './roster';

const C2 = 180, DEF = 30;
/** OPENER_AFTER plus the hit-stop that event ticks include and `sinceThrow` does not. */
const PAUSE = 54;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

/* ---------- watching ---------- */

/** Sits in one corner and writes down what that person does. */
export class ShadowRecorder {
  private c2 = new Array<number>(C2).fill(0);
  private def = new Array<number>(DEF).fill(0);
  private thrown = 0;
  private feints = 0;
  private chains = 0;
  private gapSum = 0;
  private gapN = 0;
  private last: number = OPEN;
  private last2: number = OPEN;
  private lastTick = -999;
  private evade: Evade = 0;
  private evadeTick = -999;
  private inTick = -1;
  private inFree = false;
  /** Rollback may replay an event. Its id does not change. */
  private seen = new Set<string>();

  constructor(private side: Side) {}

  frame(f: FrameInfo): void {
    for (const e of f.events) {
      const id = `${e.id}:${f.cur.round}`;
      if (this.seen.has(id)) continue;
      if (this.seen.size > 600) this.seen.clear();
      this.seen.add(id);
      this.event(e, f);
    }
  }

  private event(e: SimEvent, f: FrameInfo): void {
    const me = this.side;
    switch (e.k) {
      case 'bell': case 'up': this.last = this.last2 = OPEN; this.lastTick = -999; this.inTick = -1; break;
      case 'throw': {
        if (e.side !== me) {
          const a = f.cur.f[me].act;
          this.inTick = e.tick;
          this.inFree = a === Act.IDLE || a === Act.GUARD || a === Act.REFLEX || a === Act.EVADE;
          break;
        }
        const wait = e.tick - this.lastTick, fresh = wait > PAUSE;
        const row = fresh ? OPEN * 6 + OPEN : this.last2 * 6 + this.last;
        this.c2[row * 5 + e.punch]++; this.thrown++;
        if (wait < 22) this.chains++;
        else if (wait < 240) { this.gapSum += wait; this.gapN++; }
        if (fresh) this.last = this.last2 = OPEN;
        break;
      }
      case 'feint': if (e.side === me) { this.feints++; this.showed(e.punch, e.tick); } break;
      case 'evade': if (e.side === me) { this.evade = e.evade; this.evadeTick = e.tick; } break;
      case 'hit': case 'miss':
        if (e.side === me) { this.showed(e.punch, e.tick); break; }
        if (this.inTick >= 0 && this.inFree) {
          const s = f.cur.f[me];
          const how = this.evadeTick >= this.inTick - 14 ? 1 + this.evade : s.act === Act.GUARD || s.guardHeld ? 5 : 0;
          this.def[e.punch * 6 + how]++;
        }
        this.inTick = -1;
        break;
      default:
    }
  }
  private showed(p: Punch, tick: number) { this.last2 = this.last; this.last = p; this.lastTick = tick; }

  finish(name: string, look: Look): ShadowData {
    const n = Math.max(1, this.thrown);
    return {
      v: 1, name: cleanName(name), look, c2: this.c2.slice(), def: this.def.slice(),
      feint: this.feints / n, gap: this.gapN ? this.gapSum / this.gapN : 60, chain: this.chains / n, fights: 1,
    };
  }
}

/** Newer fights count for more: people change. */
export function mergeShadow(old: ShadowData | null, fresh: ShadowData): ShadowData {
  if (!old) return fresh;
  const w = Math.min(old.fights, 5), avg = (a: number, b: number) => (a * w + b) / (w + 1);
  return {
    ...fresh,
    c2: fresh.c2.map((x, i) => x + 0.8 * (old.c2[i] ?? 0)),
    def: fresh.def.map((x, i) => x + 0.8 * (old.def[i] ?? 0)),
    feint: avg(old.feint, fresh.feint), gap: avg(old.gap, fresh.gap), chain: avg(old.chain, fresh.chain),
    fights: old.fights + 1,
  };
}

/* ---------- the link ---------- */

/** Counts live on a rough logarithmic ladder: four bits each, and re-encoding a decoded shadow is lossless. */
const LADDER = [0, 1, 2, 3, 4, 6, 8, 11, 15, 20, 27, 36, 48, 64, 85, 113];
const FRAME = ['m', 'f'] as const;
const HAIR = ['bald', 'crop', 'flat', 'afro', 'braids', 'mohawk', 'bun', 'slick'] as const;
const PATTERN = ['plain', 'side', 'band', 'check', 'split'] as const;
const TATTOO = ['none', 'chest', 'sleeve'] as const;
const VERSION = 1, LOOK_BYTES = 13, TAIL = 4 + (C2 + DEF) / 2 + 2, NAME_MAX = 40;

/** Printable, single-spaced, sixteen characters. Names arrive from strangers. */
export function cleanName(x: string): string {
  const s = Array.from(x.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}<>&"'`\\]/gu, '').replace(/\s+/gu, ' ').trim()).slice(0, 16).join('').trim();
  return s || 'Somebody';
}

function rung(x: number): number {
  let k = 0;
  while (k < 15 && Math.abs(LADDER[k + 1] - x) <= Math.abs(LADDER[k] - x)) k++;
  return k;
}
const q = (x: number, a: number, b: number) => Math.round(((clamp(Number.isFinite(x) ? x : a, a, b) - a) / (b - a)) * 255);
const uq = (n: number, a: number, b: number) => a + (n / 255) * (b - a);

function checksum(b: Uint8Array, n: number): number {
  let h = 0x1505;
  for (let i = 0; i < n; i++) h = ((h << 5) + h + b[i]) & 0xffff;
  return h;
}

export function encodeShadow(d: ShadowData): string {
  // Accents may take two or three bytes each: drop whole characters until it fits.
  let name = new TextEncoder().encode(cleanName(d.name));
  for (let c = Array.from(cleanName(d.name)); name.length > NAME_MAX; ) { c = c.slice(0, -1); name = new TextEncoder().encode(c.join('')); }
  const b = new Uint8Array(2 + name.length + LOOK_BYTES + TAIL), l = d.look;
  let i = 0;
  b[i++] = VERSION; b[i++] = name.length; b.set(name, i); i += name.length;
  for (const x of [l.skin, l.cut, l.hairTone, l.brow, l.nose, l.trunks.tone, l.trunks.trim, l.gloveTone, l.bootTone]) b[i++] = q(x, 0, 1);
  b[i++] = q(l.mass, -1, 1); b[i++] = q(l.height, -1, 1);
  b[i++] = Math.max(0, FRAME.indexOf(l.frame)) | (Math.max(0, HAIR.indexOf(l.hair)) << 1) | (clamp(l.beard | 0, 0, 2) << 4);
  b[i++] = Math.max(0, PATTERN.indexOf(l.trunks.pattern)) | (Math.max(0, TATTOO.indexOf(l.tattoo ?? 'none')) << 3);
  b[i++] = q(d.feint, 0, 1); b[i++] = q(d.gap, 0, 255); b[i++] = q(d.chain, 0, 1); b[i++] = clamp(Math.round(d.fights), 1, 255);
  let top = 1;
  for (const x of d.c2) top = Math.max(top, x);
  for (const x of d.def) top = Math.max(top, x);
  const k = Math.min(1, 113 / top), at = (n: number) => rung((n < C2 ? d.c2[n] : d.def[n - C2]) * k || 0);
  for (let n = 0; n < C2 + DEF; n += 2) b[i++] = at(n) | (at(n + 1) << 4);
  const h = checksum(b, i);
  b[i++] = h & 255; b[i++] = h >> 8;
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Anything can be pasted into an address bar. Every byte is checked, or the whole thing is refused. */
export function decodeShadow(s: string): ShadowData | null {
  if (typeof s !== 'string' || s.length < 60 || s.length > 260 || !/^[A-Za-z0-9_-]+$/.test(s)) return null;
  let b: Uint8Array;
  try { b = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)); } catch { return null; }
  if (b[0] !== VERSION || b[1] < 1 || b[1] > NAME_MAX || b.length !== 2 + b[1] + LOOK_BYTES + TAIL) return null;
  if (checksum(b, b.length - 2) !== (b[b.length - 2] | (b[b.length - 1] << 8))) return null;
  let i = 2 + b[1], name: string;
  try { name = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(2, i)); } catch { return null; }
  if (cleanName(name) !== name) return null;
  const f: number[] = [];
  for (let n = 0; n < 9; n++) f.push(uq(b[i++], 0, 1));
  const mass = uq(b[i++], -1, 1), height = uq(b[i++], -1, 1), e1 = b[i++], e2 = b[i++];
  const beard = e1 >> 4, pattern = PATTERN[e2 & 7], tattoo = TATTOO[e2 >> 3];
  if (beard > 2 || !pattern || !tattoo) return null;
  const look: Look = {
    skin: f[0], cut: f[1], hairTone: f[2], brow: f[3], nose: f[4], trunks: { tone: f[5], trim: f[6], pattern }, gloveTone: f[7], bootTone: f[8],
    mass, height, frame: FRAME[e1 & 1], hair: HAIR[(e1 >> 1) & 7], beard: beard as 0 | 1 | 2, tattoo,
  };
  const feint = uq(b[i++], 0, 1), gap = b[i++], chain = uq(b[i++], 0, 1), fights = b[i++];
  if (fights < 1) return null;
  const all: number[] = [];
  for (let n = 0; n < C2 + DEF; n += 2) { all.push(LADDER[b[i] & 15], LADDER[b[i] >> 4]); i++; }
  return { v: 1, name, look, c2: all.slice(0, C2), def: all.slice(C2), feint, gap, chain, fights };
}

/* ---------- fighting it ---------- */

const ANSWERS: InputMask[] = [-1, IN.SLIP_L, IN.SLIP_R, IN.DUCK, IN.PULL, IN.GUARD];

/** That person's habits, on a body that knows the basics. */
class Habit implements Plan {
  private readonly c1 = new Array<number>(30).fill(0);
  private readonly c0 = [0.6, 0.3, 0.3, 0.15, 0.2];
  private readonly w = [0, 0, 0, 0, 0];
  constructor(private d: ShadowData) {
    for (let r = 0; r < 36; r++) for (let x = 0; x < 5; x++) { const n = d.c2[r * 5 + x]; this.c1[(r % 6) * 5 + x] += n; this.c0[x] += n; }
  }
  /** Same back-off as the sim's minds, so the shadow is wrong in the places a mind would expect. */
  private habit(me: Fighter, not = -1): Punch {
    const [a, b] = contextOf(me.f), { c1, c0, w, d } = this, r1 = b * 5, r2 = (a * 6 + b) * 5;
    let n0 = 0, n1 = 0, n2 = 0, sum = 0;
    for (let i = 0; i < 5; i++) { n0 += c0[i]; n1 += c1[r1 + i]; n2 += d.c2[r2 + i]; }
    for (let i = 0; i < 5; i++) {
      const p1 = (c1[r1 + i] + 2 * (c0[i] / n0)) / (n1 + 2);
      w[i] = i === not ? 0 : (d.c2[r2 + i] + 2 * p1) / (n2 + 2);
      sum += w[i];
    }
    let x = me.rng.next() * sum;
    for (let i = 0; i < 5; i++) { x -= w[i]; if (x <= 0 && i !== not) return i as Punch; }
    return not === JAB ? 1 : JAB;
  }
  open(me: Fighter) {
    if (me.rng.chance(Math.min(0.5, this.d.feint))) me.say(this.habit(me), true).improvise();
    else me.say(this.habit(me));
  }
  follow(me: Fighter) {
    if (me.rng.chance(me.got === Got.LANDED ? Math.max(0.2, this.d.chain) : this.d.chain * 0.6)) me.say(this.habit(me, me.threw));
  }
  rest(me: Fighter): number { return clamp(this.d.gap, 20, 150) * me.rng.between(0.5, 1.15); }
  counter(me: Fighter): Punch { return me.rng.chance(0.5) ? this.habit(me) : me.sting(0.3); }
  answer(me: Fighter, p: Punch): InputMask {
    const { def } = this.d, r = p * 6;
    let n = 0;
    for (let i = 0; i < 6; i++) n += def[r + i];
    // Too little to go on, or a moment of plain competence.
    if (n < 3 || me.rng.chance(0.25)) return 0;
    let x = me.rng.next() * n;
    for (let i = 0; i < 6; i++) { x -= def[r + i]; if (x < 0) return ANSWERS[i]; }
    return -1;
  }
}

export function shadowOpponent(d: ShadowData): Opponent {
  const N = d.name.toUpperCase();
  return {
    spec: { id: 'shadow', body: { ...PLAYER_BODY }, mind: { ...PLAYER_MIND, prior: [...PLAYER_MIND.prior] } },
    look: d.look, name: d.name, nick: 'The Shadow', from: 'Wherever you left them', record: `${d.fights} on film`,
    tagline: 'You have met. This is what is left when the person goes home.',
    scouting: `Every habit here belongs to ${d.name}. If you know ${d.name}, you know what is coming.`,
    win: `You know ${d.name}. Keep betting on it.`,
    lose: `${d.name} is not even in the building.`,
    headlineWin: ['SHADOW PUT TO BED', `${N} KNOWN BY HEART`, 'OLD HABITS DIE'],
    headlineLose: [`${N} WINS WITHOUT TURNING UP`, 'BEATEN BY A HABIT', 'FLOORED BY AN ABSENTEE'],
    makeBrain: (seed) => new Fighter(seed, temper({ react: 17, evade: 0.5, err: 0.1, guard: 0.3, guess: 0, counter: 0.75, counterLag: 7, reserve: 26, memory: 0.85, recall: 38 }), new Habit(d)),
  };
}
