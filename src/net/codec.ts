import {
  DEFENCE, GUARD_ROW, IN, MAX_BITS, PLAYER_BODY, PLAYER_MIND, PUNCH, Phase, T, cloneState, createFight, step,
  type FightConfig, type SimState,
} from '../sim';
import type { NetProfile } from '../contracts';

export const PROTO = 1;
export const INPUT_BITS = 0x7fff;
export const MAX_HISTORY = 64;

/* ---------- the packet that flies 60 times a second ---------- */

export interface Packet {
  /** Which fight of this session (rematches). */
  game: number;
  /** Bumped by every resync. */
  epoch: number;
  ready: boolean;
  /** Sender's current frame. */
  frame: number;
  /** Next frame of the receiver's input the sender is missing. */
  ack: number;
  /** inputs[0] is for this frame. Everything not yet acked is repeated, so a lost packet costs nothing. */
  start: number;
  inputs: number[];
  /** Sender's clock, the last stamp it heard, and how long it sat on it: ms. */
  stamp: number;
  echo: number;
  hold: number;
  /** How far ahead of us the sender thinks it is, frames. */
  lead: number;
  /** Latest confirmed checkpoint. frame 0 = none yet. */
  checkFrame: number;
  checkHash: number;
}

const HEAD = 39;
export const PACKET_TAG = 1;

export function encodePacket(p: Packet): Uint8Array {
  const n = Math.min(MAX_HISTORY, p.inputs.length);
  const out = new Uint8Array(HEAD + n * 2), v = new DataView(out.buffer);
  v.setUint8(0, PACKET_TAG); v.setUint8(1, p.game); v.setUint8(2, p.epoch); v.setUint8(3, p.ready ? 1 : 0);
  v.setUint32(4, p.frame); v.setUint32(8, p.ack); v.setUint32(12, p.start);
  v.setUint32(16, p.stamp); v.setUint32(20, p.echo); v.setUint16(24, Math.min(65535, p.hold));
  v.setInt32(26, Math.round(Math.max(-1000, Math.min(1000, p.lead)) * 256));
  v.setUint32(30, p.checkFrame); v.setUint32(34, p.checkHash); v.setUint8(38, n);
  for (let i = 0; i < n; i++) v.setUint16(HEAD + i * 2, p.inputs[i]);
  return out;
}

export function decodePacket(d: Uint8Array): Packet | null {
  if (d.byteLength < HEAD || d[0] !== PACKET_TAG) return null;
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength), n = v.getUint8(38);
  if (n > MAX_HISTORY || d.byteLength !== HEAD + n * 2) return null;
  const inputs: number[] = [];
  for (let i = 0; i < n; i++) inputs.push(v.getUint16(HEAD + i * 2) & INPUT_BITS);
  return {
    game: v.getUint8(1), epoch: v.getUint8(2), ready: (v.getUint8(3) & 1) === 1,
    frame: v.getUint32(4), ack: v.getUint32(8), start: v.getUint32(12), inputs,
    stamp: v.getUint32(16), echo: v.getUint32(20), hold: v.getUint16(24), lead: v.getInt32(26) / 256,
    checkFrame: v.getUint32(30), checkHash: v.getUint32(34),
  };
}

/* ---------- control messages: small JSON ---------- */

export type Control =
  | { t: 'hello'; v: number; sim: number; id: string; nonce: number; me: unknown }
  | { t: 'welcome'; v: number; sim: number; id: string; nonce: number; sid: string; me: unknown }
  | { t: 'no'; why: string }
  | { t: 'go' }
  | { t: 'back'; sid: string }
  | { t: 'bye'; why: string }
  | { t: 'again'; game: number }
  | { t: 'sync'; game: number; epoch: number; frame: number; check: number; hash: number; state: unknown };

const enc = new TextEncoder(), dec = new TextDecoder();
export const encodeControl = (m: Control): Uint8Array => enc.encode(JSON.stringify(m));

const hex = (v: unknown, n: number) => typeof v === 'string' && v.length === n && /^[0-9a-f]+$/.test(v);
const u32 = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffffff;
const str = (v: unknown) => typeof v === 'string' && v.length <= 24;

export function decodeControl(d: Uint8Array): Control | null {
  if (d[0] !== 0x7b || d.byteLength > 24576) return null;
  let m: Record<string, unknown>;
  try { m = JSON.parse(dec.decode(d)) as Record<string, unknown>; } catch { return null; }
  const ok = (() => {
    switch (m.t) {
      case 'hello': return u32(m.v) && u32(m.sim) && hex(m.id, 16) && u32(m.nonce);
      case 'welcome': return u32(m.v) && u32(m.sim) && hex(m.id, 16) && u32(m.nonce) && hex(m.sid, 32);
      case 'no': case 'bye': return str(m.why);
      case 'go': return true;
      case 'back': return hex(m.sid, 32);
      case 'again': return u32(m.game);
      case 'sync': return u32(m.game) && u32(m.epoch) && u32(m.frame) && u32(m.check) && u32(m.hash);
      default: return false;
    }
  })();
  return ok ? (m as Control) : null;
}

/* ---------- state ---------- */

const f64 = new Float64Array(1), u = new Uint32Array(f64.buffer);
const mix = (h: number, x: number) => { h = Math.imul(h ^ x, 0x01000193); return h ^ (h >>> 15); };

function walk(h: number, v: unknown): number {
  if (typeof v === 'number') { f64[0] = v + 0; return mix(mix(h, u[0]), u[1]); } // + 0 folds -0, which JSON cannot carry
  if (v === null || v === undefined) return mix(h, 0x9e37);
  if (typeof v === 'boolean') return mix(h, v ? 3 : 2);
  if (typeof v === 'string') { for (let i = 0; i < v.length; i++) h = mix(h, v.charCodeAt(i)); return mix(h, 7); }
  if (Array.isArray(v)) { for (const x of v) h = walk(h, x); return mix(h, v.length); }
  // Sorted, so two builds that declare fields in another order still agree.
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(o).sort()) h = walk(h, o[k]);
  return h;
}
export const hashOf = (v: unknown): number => walk(0x811c9dc5 | 0, v) >>> 0;

let simHashMemo = 0;
/** Fingerprint of the rules: the tables, plus the result of a scripted fight, so changed logic counts too. */
export function simHash(): number {
  if (simHashMemo) return simHashMemo;
  const spec = { id: 'x', body: PLAYER_BODY, mind: PLAYER_MIND };
  const s = createFight({ specs: [spec, spec], noIntro: true, roundTicks: 900 });
  let r = 20260101;
  for (let i = 0; i < 2400; i++) {
    r = (Math.imul(r, 1103515245) + 12345) >>> 0;
    const a = r >>> 28 === 0 ? 1 << ((r >>> 16) % 15) : 0, b = (r >>> 24) % 16 === 3 ? 1 << ((r >>> 12) % 15) : (r & 0x4000000 ? IN.GUARD : 0);
    step(s, a, b);
  }
  return (simHashMemo = hashOf([PROTO, PUNCH, T, DEFENCE, GUARD_ROW, MAX_BITS, PLAYER_BODY, PLAYER_MIND, s]) || 1);
}

export const fightConfig = (red: NetProfile, blue: NetProfile): FightConfig => ({
  specs: [
    { id: 'red', body: { ...PLAYER_BODY, southpaw: red.southpaw }, mind: PLAYER_MIND },
    { id: 'blue', body: { ...PLAYER_BODY, southpaw: blue.southpaw }, mind: PLAYER_MIND },
  ],
});

/** Fields that index tables or select branches. Anything outside these would crash or hang the sim. */
const INT: Record<string, [number, number]> = {
  act: [0, 9], punch: [0, 4], punchTop: [0, 4], reflexPunch: [0, 4], top: [0, 4], evade: [0, 3], verdict: [0, 2],
  last: [0, 5], last2: [0, 5], phase: [0, 4], by: [0, 1], side: [0, 1], pos: [0, 8], n: [0, 10],
};
const LIST: Record<string, [number, number, number]> = { thrown: [8, 0, 4], setup: [8, 0, 4], seq: [8, 0, 4], card: [16, 0, 10] };
const BAD = Symbol('bad');

/** Copy `v` in the shape of `like`. Throws BAD on any difference in shape or an out-of-range value. */
function shaped(like: unknown, v: unknown, key: string): unknown {
  if (typeof like === 'number') {
    if (typeof v !== 'number' || !Number.isFinite(v) || v > 1e9 || v < -1e6) throw BAD;
    const r = INT[key];
    if (r && (!Number.isInteger(v) || v < r[0] || v > r[1])) throw BAD;
    return v;
  }
  if (typeof like === 'boolean') { if (typeof v !== 'boolean') throw BAD; return v; }
  if (Array.isArray(like)) {
    if (!Array.isArray(v)) throw BAD;
    const l = LIST[key];
    if (l) {
      if (v.length > l[0] || !v.every((x) => Number.isInteger(x) && x >= l[1] && x <= l[2])) throw BAD;
      return v.slice();
    }
    if (v.length !== like.length) throw BAD;
    return like.map((x, i) => shaped(x, v[i], ''));
  }
  if (v === null || typeof v !== 'object' || like === null || typeof like !== 'object') throw BAD;
  const out: Record<string, unknown> = {}, src = v as Record<string, unknown>;
  for (const k of Object.keys(like)) {
    if (!Object.hasOwn(src, k)) throw BAD;
    out[k] = k in NULLABLE ? nullable(k, src[k]) : shaped((like as Record<string, unknown>)[k], src[k], k);
  }
  return out;
}

const NULLABLE: Record<string, unknown> = {
  count: { side: 0, t: 0, n: 0, seq: [], pos: 0, misses: 0 },
  lastKd: { tick: 0, by: 0, punch: 0, p: 0, bits: 0, top: 0, topP: 0, counter: false, setup: [] },
  winner: 0, method: '',
};
function nullable(k: string, v: unknown): unknown {
  if (v === null) return null;
  if (k === 'winner') { if (v !== 0 && v !== 1) throw BAD; return v; }
  if (k === 'method') { if (v !== 'KO' && v !== 'TKO' && v !== 'DEC' && v !== 'DRAW') throw BAD; return v; }
  return shaped(NULLABLE[k], v, k);
}

export const packState = (s: SimState): unknown => s;

/** A snapshot from the other side, rebuilt and checked against ours. null if it is not a state this fight could be in. */
export function unpackState(raw: unknown, mine: SimState, frame: number): SimState | null {
  try {
    const s = shaped(mine, raw, '') as SimState;
    if (s.tick !== frame || s.rounds !== mine.rounds || s.roundTicks !== mine.roundTicks || s.round < 1 || s.round > s.rounds) return null;
    if (s.phase === Phase.COUNT && (!s.count || s.count.pos >= s.count.seq.length)) return null;
    if (s.phase === Phase.OVER && s.method === null) return null;
    if (s.clock < 0 || s.clock > s.roundTicks || s.freeze < 0 || s.freeze > 60 || Math.abs(s.ground) > 100) return null;
    for (const i of [0, 1] as const) {
      const a = s.f[i], b = mine.f[i];
      if (hashOf(a.body) !== hashOf(b.body) || hashOf(a.mind.spec.prior) !== hashOf(b.mind.spec.prior)) return null;
      if (a.chin > 100 || a.chinCap > 100 || a.gas > 110 || a.gasCap > 110) return null;
      const { c0, c1, c2 } = a.mind;
      if (![c0, c1, c2].every((c) => c.every((x) => x >= 0 && x < 1e4))) return null;
    }
    return cloneState(s);
  } catch (e) { if (e === BAD) return null; throw e; }
}
