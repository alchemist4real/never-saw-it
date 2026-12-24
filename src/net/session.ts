import type { NetProfile } from '../contracts';
import { decodeControl, decodePacket, encodeControl, type Control, type Packet } from './codec';
import { startTicker } from './ticker';
import { childAbort, sleep, type Link, type LinkKind, type Listener, type Transport } from './transport';

export const now = (): number => performance.now();

export const SILENT_AFTER = 1000;
export const REDIAL_AFTER = 2000;
export const GIVE_UP_AFTER = 8000;

export interface Bond {
  /** 128 random bits known only to the two of us. Names the place where we find each other again. */
  sid: string;
  role: 'host' | 'guest';
  /** Do I start in the red corner? */
  red: boolean;
  me: NetProfile;
  remote: NetProfile;
}

export interface SessionClient {
  onPacket(p: Packet): void;
  onControl(m: Control): void;
  onTick(): void;
  /** true = silent long enough to say so, false = he is back. */
  onSilence(silent: boolean): void;
  /** The line is gone for good. `mine`: as far as we can tell, it was our end that dropped. */
  onDead(mine: boolean): void;
}

/** One relationship between two people. Outlives any single link, and any single fight. */
export class Session {
  client: SessionClient | null = null;
  private links = new Set<Link>();
  private active: Link;
  private heard = now();
  private polled = now();
  private silent = false;
  private dead = false;
  private redial: AbortController | null = null;
  /** Did any signalling answer us while we were looking for him? */
  private sawWorld = false;
  private slept = false;
  private stopTicker: () => void;

  constructor(readonly bond: Bond, link: Link, private transports: () => Promise<Transport>[]) {
    this.active = link;
    this.attach(link);
    this.stopTicker = startTicker(50, this.poll);
    if (typeof addEventListener === 'function') addEventListener('pagehide', this.pagehide);
  }

  get kind(): LinkKind { return this.active.kind; }
  get sendEvery(): number { return this.active.sendEvery; }
  get isDead(): boolean { return this.dead; }

  private attach(l: Link) {
    this.links.add(l);
    l.onClose = () => { this.links.delete(l); if (l === this.active) for (const o of this.links) this.active = o; };
    l.onData = (d) => this.take(l, d);
    if (!l.open) this.links.delete(l);
  }

  private take(l: Link, d: Uint8Array) {
    if (this.dead) return;
    const p = decodePacket(d), m = p ? null : decodeControl(d);
    if (!p && !m) return;
    this.heard = now();
    this.active = l;
    if (this.silent) {
      this.silent = false;
      this.redial?.abort(); this.redial = null; this.slept = false;
      this.client?.onSilence(false);
    }
    if (p) return this.client?.onPacket(p);
    // He never heard our last word of the handshake.
    if (m!.t === 'welcome') return l.send(encodeControl({ t: 'go' }), true);
    if (m!.t === 'back') { if (m!.sid === this.bond.sid && this.bond.role === 'host') l.send(encodeControl({ t: 'back', sid: this.bond.sid }), true); return; }
    this.client?.onControl(m!);
  }

  send(d: Uint8Array, reliable = false): void {
    if (this.dead) return;
    // While we are not sure which line works, use them all. Packets are idempotent.
    if (this.silent) for (const l of this.links) l.send(d, reliable);
    else if (this.active.open) this.active.send(d, reliable);
  }
  control(m: Control): void { this.send(encodeControl(m), true); }

  private poll = () => {
    if (this.dead) return;
    const t = now();
    if (t - this.polled > 3000) { this.slept = true; this.heard = Math.max(this.heard, t - REDIAL_AFTER); } // the OS froze us; look before judging
    this.polled = t;
    const quiet = t - this.heard;
    if (!this.silent && (quiet > SILENT_AFTER || (this.links.size === 0 && quiet > 200))) { this.silent = true; this.sawWorld = false; this.client?.onSilence(true); }
    if (this.silent && !this.redial && (quiet > REDIAL_AFTER || this.links.size === 0)) this.look();
    if (quiet > GIVE_UP_AFTER) {
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const c = this.client, mine = this.slept || offline || !this.sawWorld;
      this.end();
      c?.onDead(mine);
      return;
    }
    this.client?.onTick();
  };

  /** Find him again: the host stands at the secret address on every transport, the guest dials it. */
  private look() {
    const ac = (this.redial = childAbort());
    const addr = `s-${this.bond.sid.slice(0, 20)}`;
    const back = encodeControl({ t: 'back', sid: this.bond.sid });
    const greet = (l: Link) => {
      let known = false;
      const drop = setTimeout(() => { if (!known) l.close(); }, 5000);
      l.onData = (d) => {
        const m = decodeControl(d);
        if (m?.t !== 'back' || m.sid !== this.bond.sid) return;
        known = true; clearTimeout(drop);
        if (this.dead) return l.close();
        this.attach(l); this.active = l;
        this.take(l, d);
      };
      if (this.bond.role === 'guest') void (async () => { while (!known && l.open && !this.dead) { l.send(back, true); await sleep(300); } })();
    };
    for (const tp of this.transports()) void (async () => {
      const t = await tp;
      t.refresh?.();
      while (!ac.signal.aborted) {
        try {
          if (this.bond.role === 'host') {
            const li: Listener = await t.listen(addr, greet, ac.signal);
            this.sawWorld = true;
            ac.signal.addEventListener('abort', () => li.close(), { once: true });
            if (ac.signal.aborted) li.close();
            return;
          }
          greet(await t.dial(addr, ac.signal));
          this.sawWorld = true;
          await sleep(2500, ac.signal);
        } catch (e) {
          if (ac.signal.aborted) return;
          if ((e as { code?: string }).code !== 'down') this.sawWorld = true;
          await sleep(400, ac.signal).catch(() => {});
        }
      }
    })().catch(() => {});
  }

  private pagehide = (e: PageTransitionEvent) => { if (!e.persisted) this.bye('left'); };

  /** Hang up politely. Said a few times because the last word is the one that gets lost. */
  bye(why: string): void {
    if (this.dead) return;
    for (let i = 0; i < 3; i++) this.control({ t: 'bye', why });
    this.end();
  }
  end(): void {
    if (this.dead) return;
    this.dead = true;
    this.stopTicker();
    this.redial?.abort();
    if (typeof removeEventListener === 'function') removeEventListener('pagehide', this.pagehide);
    for (const l of this.links) { l.onData = null; l.onClose = null; l.close(); }
    this.links.clear();
  }
}
