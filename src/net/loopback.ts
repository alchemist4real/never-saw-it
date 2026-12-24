import { BaseLink, NetError, type Link, type Listener, type Transport } from './transport';

export interface LoopOptions {
  /** One way, ms. */
  latency: number;
  /** Extra 0..jitter per packet. Unreliable packets may overtake each other because of it. */
  jitter: number;
  loss: number;
  /** Chance that a packet is held back by a further two jitters. */
  reorder: number;
  /** Chance that a packet arrives twice. */
  duplicate: number;
  seed: number;
}

class LoopLink extends BaseLink {
  readonly kind = 'loop';
  readonly sendEvery = 15;
  peer: LoopLink | null = null;
  private order = 0;
  constructor(private net: LoopNet) { super(); }
  send(data: Uint8Array, reliable = false): void {
    if (!this.open) return;
    const { opt } = this.net, r = this.net.rnd, copy = data.slice(), to = this.peer!;
    if (this.net.cut) return;
    if (!reliable && r() < opt.loss) return;
    let wait = opt.latency + r() * opt.jitter + (r() < opt.reorder ? opt.jitter * 2 : 0);
    if (reliable) {
      if (r() < opt.loss) wait += opt.latency * 2 + 50; // a retransmission
      const at = Math.max(this.order, performance.now() + wait);
      this.order = at; wait = at - performance.now();
    }
    const deliver = () => { if (!this.net.cut) to.take(this.net.tamper ? this.net.tamper(copy) : copy); };
    setTimeout(deliver, wait);
    if (!reliable && r() < opt.duplicate) setTimeout(deliver, wait + r() * 40);
  }
  /** Pull the cable: both ends notice. */
  sever(): void { this.ended(); this.peer?.ended(); }
  close(): void {
    if (!this.open) return;
    this.open = false;
    setTimeout(() => { if (!this.net.cut) this.peer?.ended(); }, this.net.opt.latency + this.net.opt.jitter * 3 + 5);
  }
}

/** A whole internet in memory, as bad as you like. */
export class LoopNet {
  opt: LoopOptions;
  /** true: nothing gets through and nobody can be found. */
  cut = false;
  tamper: ((d: Uint8Array) => Uint8Array) | null = null;
  readonly links: LoopLink[] = [];
  private rooms = new Map<string, { onLink: (l: Link) => void; paused: boolean; owner: object }[]>();
  private s: number;
  constructor(opt: Partial<LoopOptions> = {}) {
    this.opt = { latency: 30, jitter: 0, loss: 0, reorder: 0, duplicate: 0, seed: 1, ...opt };
    this.s = this.opt.seed >>> 0 || 1;
  }
  rnd = (): number => { this.s = (Math.imul(this.s, 1664525) + 1013904223) >>> 0; return this.s / 4294967296; };

  /** One per player. `exclusive` picks which of the two kinds of address book to imitate. */
  transport(exclusive = true): Transport {
    const me = {};
    const rooms = this.rooms, wait = () => new Promise<void>((r) => setTimeout(r, this.opt.latency * 2));
    return {
      kind: 'loop', exclusive,
      listen: async (addr, onLink, signal): Promise<Listener> => {
        await wait();
        if (this.cut) throw new NetError('down');
        if (signal.aborted) throw new NetError('cancelled');
        const at = rooms.get(addr) ?? [];
        if (exclusive && at.length) throw new NetError('taken');
        const entry = { onLink, paused: false, owner: me };
        rooms.set(addr, [...at, entry]);
        return {
          pause: (on) => { entry.paused = on; },
          close: () => { const left = (rooms.get(addr) ?? []).filter((e) => e !== entry); if (left.length) rooms.set(addr, left); else rooms.delete(addr); },
        };
      },
      dial: async (addr, signal): Promise<Link> => {
        await wait();
        if (this.cut) throw new NetError('down');
        const there = (rooms.get(addr) ?? []).filter((e) => !e.paused && e.owner !== me);
        if (signal.aborted) throw new NetError('cancelled');
        if (!there.length) { await wait(); throw new NetError('nobody'); }
        const a = new LoopLink(this), b = new LoopLink(this);
        a.peer = b; b.peer = a;
        this.links.push(a);
        there[Math.floor(this.rnd() * there.length)].onLink(b);
        return a;
      },
    };
  }
}
