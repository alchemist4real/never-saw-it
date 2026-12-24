/**
 * The only thing the rest of the net code knows about the outside world.
 *
 * To add a first-party relay later: write one file that implements `Transport`, add one line to
 * `TRANSPORTS` below, done. Nothing above this layer cares how the bytes travel.
 */

export type NetErrorCode = 'nobody' | 'blocked' | 'down' | 'taken' | 'busy' | 'version' | 'cancelled' | 'code';

const SAY: Record<NetErrorCode, string> = {
  nobody: 'Nobody in that room.',
  blocked: 'Your networks will not talk to each other.',
  down: 'No line out. Check your connection.',
  taken: 'That room is taken.',
  busy: 'That fight already has two people in it.',
  version: 'You are on different versions of the game. Update and try again.',
  cancelled: 'Called off.',
  code: 'That is not a room code.',
};

export class NetError extends Error {
  constructor(readonly code: NetErrorCode, message = SAY[code]) { super(message); this.name = 'NetError'; }
}
export const asNetError = (e: unknown): NetError => (e instanceof NetError ? e : new NetError('down'));

export type LinkKind = 'rtc' | 'relay' | 'loop';

/** A pipe to exactly one peer. May lose, repeat or reorder anything not sent as `reliable`. */
export interface Link {
  readonly kind: LinkKind;
  readonly open: boolean;
  /** Smallest polite gap between routine packets, ms. */
  readonly sendEvery: number;
  send(data: Uint8Array, reliable?: boolean): void;
  /** Assigning a handler delivers anything that arrived before it. */
  onData: ((d: Uint8Array) => void) | null;
  onClose: (() => void) | null;
  /** Flushes what was sent, then hangs up. */
  close(): void;
}

export interface Listener {
  /** While paused, new arrivals are not answered. */
  pause(on: boolean): void;
  close(): void;
}

export interface Transport {
  readonly kind: LinkKind;
  /**
   * true: an address has one owner and listen() rejects with 'taken' (an atomic claim, which is what quick match races on).
   * false: any number of people may listen at one address; whoever answers a dial first gets it. Own dials never reach own listeners.
   */
  readonly exclusive: boolean;
  /** Stand at an address. Resolves once reachable. */
  listen(addr: string, onLink: (l: Link) => void, signal: AbortSignal): Promise<Listener>;
  /** Rejects with 'nobody' (address empty or stale), 'blocked' (someone is there, no route) or 'down' (no signalling). */
  dial(addr: string, signal: AbortSignal): Promise<Link>;
  /** The network may have changed under us: trust no signalling socket opened before now. */
  refresh?(): void;
}

export interface TransportEntry {
  kind: LinkKind;
  load(): Promise<Transport>;
  /** How long a dialler lets better transports go first, ms. */
  headStart: number;
  /** After this long the better transports are given up on and this one may commit, ms. */
  commitAfter: number;
}

/** In order of preference. */
export const TRANSPORTS: TransportEntry[] = [
  { kind: 'rtc', load: () => import('./rtc').then((m) => m.createRtc()), headStart: 0, commitAfter: 0 },
  { kind: 'relay', load: () => import('./relay').then((m) => m.createRelay()), headStart: 2500, commitAfter: 8000 },
];

/** Shared bookkeeping for links: queueing before a handler exists, closing once. */
export abstract class BaseLink implements Link {
  abstract readonly kind: LinkKind;
  abstract readonly sendEvery: number;
  open = true;
  private early: Uint8Array[] = [];
  private data: ((d: Uint8Array) => void) | null = null;
  onClose: (() => void) | null = null;
  get onData() { return this.data; }
  set onData(cb) {
    this.data = cb;
    if (cb) { const q = this.early; this.early = []; for (const d of q) cb(d); }
  }
  protected take(d: Uint8Array): void {
    if (!this.open || d.byteLength === 0 || d.byteLength > 32768) return;
    if (this.data) this.data(d);
    else if (this.early.length < 32) this.early.push(d);
  }
  /** The far end or the network ended it. */
  protected ended(): void { if (!this.open) return; this.open = false; this.onClose?.(); }
  abstract send(data: Uint8Array, reliable?: boolean): void;
  abstract close(): void;
}

export const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((res, rej) => {
    if (signal?.aborted) return rej(new NetError('cancelled'));
    const stop = () => { clearTimeout(t); rej(new NetError('cancelled')); };
    const t = setTimeout(() => { signal?.removeEventListener('abort', stop); res(); }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });

/** An AbortController that also follows a parent signal. */
export function childAbort(parent?: AbortSignal): AbortController {
  const c = new AbortController();
  if (parent?.aborted) c.abort();
  else parent?.addEventListener('abort', () => c.abort(), { once: true, signal: c.signal });
  return c;
}

export const randomHex = (bytes: number): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
