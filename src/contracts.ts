/**
 * Module boundaries. Every heavy module is reached through a dynamic import() of its index
 * and talks only in these types + src/sim. Change this file only by agreement with the lead.
 */
import type { FighterSpec, InputMask, Punch, Side, SimEvent, SimState } from './sim';

/* ---------- people ---------- */

/** Appearance. Greyscale world: tones are 0 (black) .. 1 (white). */
export interface Look {
  /** Skin albedo 0.12..0.85 */
  skin: number;
  /** -1 wiry .. +1 heavyweight */
  mass: number;
  /** -1 short .. +1 tall */
  height: number;
  /** 0 smooth .. 1 shredded */
  cut: number;
  /** Body type of the sculpt. */
  frame: 'm' | 'f';
  hair: 'bald' | 'crop' | 'flat' | 'afro' | 'braids' | 'mohawk' | 'bun' | 'slick';
  hairTone: number;
  beard: 0 | 1 | 2;
  brow: number; // 0 soft .. 1 heavy
  nose: number; // 0 straight .. 1 broken
  trunks: { tone: number; trim: number; pattern: 'plain' | 'side' | 'band' | 'check' | 'split' };
  gloveTone: number;
  bootTone: number;
  tattoo?: 'none' | 'chest' | 'sleeve';
}

export interface Opponent {
  spec: FighterSpec;
  look: Look;
  name: string; // "Abel Okoro"
  nick: string; // "Honest"
  from: string;
  record: string; // "9-14-2"
  /** One line: how this mind works, as a riddle, not a manual. */
  tagline: string;
  /** Cornerman's scouting note, plain, 1-2 sentences. */
  scouting: string;
  /** Said by the cornerman between rounds, chosen by the actual state of the fight. */
  win: string;
  lose: string;
  /** Newspaper headlines if you knock them out / they knock you out. */
  headlineWin: string[];
  headlineLose: string[];
  makeBrain(seed: number): Brain;
}

/** Anything that produces inputs for a side. Runs outside the sim, only on the local machine. */
export interface Brain {
  think(s: SimState, me: Side): InputMask;
}

/* ---------- a fight in progress ---------- */

export interface Match {
  /** Which corner is the person at this device? null = spectating. */
  readonly mySide: Side | null;
  prev: SimState;
  cur: SimState;
  /** Advance by wall-clock dt (seconds). `input` is sampled once per simulated tick. */
  advance(dt: number, input: () => InputMask): { alpha: number; events: SimEvent[] };
  dispose(): void;
}

export interface FrameInfo {
  prev: SimState;
  cur: SimState;
  alpha: number;
  events: SimEvent[];
  dt: number;
  mySide: Side | null;
}

/* ---------- view (src/view/index.ts exports createView) ---------- */

/** 'solo' = the look editor: side 0 alone, in stance, slowly turning, right of centre. */
export type Pov = 'fighter' | 'broadcast' | 'menu' | 'corner' | 'solo';
export type Quality = 'low' | 'medium' | 'high';

export interface FightView {
  /** Resolves when both rigs are on screen. */
  setFighters(looks: [Look, Look], southpaw: [boolean, boolean]): Promise<void>;
  setPov(pov: Pov): void;
  setQuality(q: Quality): void;
  /** Draw one frame. */
  frame(f: FrameInfo): void;
  /**
   * The signature replay: the last ~1.2 s before the knockdown, in slow motion, from the LOSER'S eyes,
   * phantom in his colour, then a whip to ringside + flashbulb freeze.
   * The view keeps its own ring buffer of recent states. Resolves with the photograph.
   */
  playKnockout(): Promise<Blob>;
  resize(): void;
  dispose(): void;
}
export type CreateView = (canvas: HTMLCanvasElement, opts?: { quality?: Quality }) => Promise<FightView>;

/* ---------- audio (src/audio/index.ts exports createAudio) ---------- */

export interface GameAudio {
  /** Call from a user gesture. */
  unlock(): Promise<void>;
  frame(f: FrameInfo): void;
  ui(sound: 'tick' | 'select' | 'back' | 'type' | 'press' | 'stamp'): void;
  scene(s: 'menu' | 'fight' | 'corner' | 'replay' | 'paper' | 'silence'): void;
  setVolume(master: number, music: number): void;
  dispose(): void;
}
export type CreateAudio = () => GameAudio;

/* ---------- input (src/input/index.ts exports createInput) ---------- */

export interface InputSource {
  /** Consume edges gathered since the last call, plus levels. Called once per tick. */
  sample(): InputMask;
  /** Inject from on-screen UI (corner picks, READY). */
  press(mask: InputMask): void;
  readonly lastDevice: 'keyboard' | 'touch' | 'gamepad';
  setEnabled(on: boolean): void;
  dispose(): void;
}
export type CreateInput = (surface: HTMLElement) => InputSource;

/* ---------- net (src/net/index.ts) ---------- */

export type NetStatus = 'idle' | 'connecting' | 'waiting' | 'found' | 'playing' | 'reconnecting' | 'lost' | 'error';
export interface NetProfile { name: string; look: Look; southpaw: boolean }
export interface OnlineMatch extends Match {
  readonly rtt: number;
  readonly remote: NetProfile;
  onStatus(cb: (s: NetStatus, detail?: string) => void): () => void;
  /** Resolves true when both want it; a fresh OnlineMatch is then returned by the lobby. */
  rematch(): Promise<OnlineMatch | null>;
}
export interface Lobby {
  /** Create a room, get a short code (5 chars, unambiguous alphabet). */
  host(me: NetProfile): Promise<{ code: string; match: Promise<OnlineMatch>; cancel(): void }>;
  join(code: string, me: NetProfile): Promise<OnlineMatch>;
  /** Anyone, anywhere. */
  quick(me: NetProfile): { match: Promise<OnlineMatch>; cancel(): void };
}

/* ---------- shadow (src/brain/shadow.ts) ---------- */

/** A person's habits, learned from their fights. Fits in a URL. */
export interface ShadowData {
  v: 1;
  name: string;
  look: Look;
  /** order-2 punch counts [36*5] seen across their fights */
  c2: number[];
  /** how they answer each incoming punch: [5 punches][none, slipL, slipR, duck, pull, guard] */
  def: number[];
  /** feint rate, mean gap between punches (ticks), chain rate */
  feint: number;
  gap: number;
  chain: number;
  fights: number;
}

/* ---------- shell <-> UI ---------- */

/** Per-frame bus so HUD elements can write to the DOM directly without React re-renders. */
export interface FrameBus {
  on(cb: (f: FrameInfo) => void): () => void;
}

export interface FightResult {
  won: boolean | null;
  method: 'KO' | 'TKO' | 'DEC' | 'DRAW';
  round: number;
  /** seconds elapsed in the round */
  time: number;
  mySide: Side;
  kd: { punch: Punch; p: number; bits: number; top: Punch; topP: number; setup: Punch[] } | null;
  stats: [FightStats, FightStats];
  photo: Blob | null;
  names: [string, string];
  headline: string;
}
export interface FightStats { thrown: number; landed: number; read: number; feints: number; bites: number; bestBits: number; cards: number[] }
