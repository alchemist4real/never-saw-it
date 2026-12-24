/** Just enough MQTT 3.1.1 over WebSocket: connect, subscribe, publish at QoS 0, ping. */

export interface Broker { url: string; user?: string; pass?: string }

const enc = new TextEncoder(), dec = new TextDecoder();
const text = (s: string): number[] => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };

export function frame(head: number, body: Uint8Array): Uint8Array {
  const len: number[] = [];
  let n = body.length;
  do { let b = n & 127; n >>= 7; if (n) b |= 128; len.push(b); } while (n);
  const out = new Uint8Array(1 + len.length + body.length);
  out[0] = head; out.set(len, 1); out.set(body, 1 + len.length);
  return out;
}

/** Cuts a byte stream into MQTT packets. WebSocket message boundaries mean nothing to MQTT. */
export class Deframer {
  private buf = new Uint8Array(0);
  constructor(private onPacket: (head: number, body: Uint8Array) => void, private onBad: () => void) {}
  push(d: Uint8Array): void {
    if (this.buf.length) { const j = new Uint8Array(this.buf.length + d.length); j.set(this.buf); j.set(d, this.buf.length); d = j; }
    let at = 0;
    for (;;) {
      let len = 0, i = at + 1, shift = 0, done = false;
      for (; i < d.length && shift < 28; i++, shift += 7) { len |= (d[i] & 127) << shift; if (!(d[i] & 128)) { done = true; i++; break; } }
      if (!done) { if (shift >= 28) return this.onBad(); break; }
      if (len > 65536) return this.onBad();
      if (i + len > d.length) break;
      this.onPacket(d[at], d.subarray(i, i + len));
      at = i + len;
    }
    this.buf = d.slice(at);
  }
}

export class Mqtt {
  private ws: WebSocket;
  private subs = new Map<string, Set<(d: Uint8Array) => void>>();
  private acks = new Map<number, () => void>();
  private id = 0;
  private ping: ReturnType<typeof setInterval> | undefined;
  private heard = 0;
  private up = false;
  private dead = false;
  private onDown = new Set<() => void>();
  readonly ready: Promise<void>;

  constructor(broker: Broker, timeout = 7000) {
    this.ws = new WebSocket(broker.url, 'mqtt');
    this.ws.binaryType = 'arraybuffer';
    this.ready = new Promise((res, rej) => {
      const fail = () => { rej(new Error('broker')); this.close(); };
      const t = setTimeout(fail, timeout);
      const parse = new Deframer((h, b) => {
        this.heard = Date.now();
        if (h >> 4 === 2) { clearTimeout(t); if (b[1] !== 0) return fail(); this.up = true; this.keepAlive(); res(); } else this.packet(h, b);
      }, () => this.close());
      this.ws.onopen = () => {
        const id = 'n' + Array.from(crypto.getRandomValues(new Uint8Array(9)), (x) => (x % 36).toString(36)).join('');
        const flags = 2 | (broker.user ? 0x80 : 0) | (broker.pass ? 0x40 : 0);
        this.ws.send(frame(0x10, new Uint8Array([...text('MQTT'), 4, flags, 0, 30, ...text(id), ...(broker.user ? text(broker.user) : []), ...(broker.pass ? text(broker.pass) : [])])) as Uint8Array<ArrayBuffer>);
      };
      this.ws.onmessage = (e) => { if (e.data instanceof ArrayBuffer) parse.push(new Uint8Array(e.data)); };
      this.ws.onclose = () => { clearTimeout(t); rej(new Error('broker')); this.close(); };
    });
    this.ready.catch(() => {});
  }
  get open(): boolean { return this.up && !this.dead; }

  private keepAlive() {
    this.ping = setInterval(() => {
      if (Date.now() - this.heard > 32_000) return this.close();
      this.raw(frame(0xc0, new Uint8Array(0)));
    }, 12_000);
  }
  private packet(h: number, b: Uint8Array) {
    if (h >> 4 === 9 && b.length >= 3) { const k = (b[0] << 8) | b[1]; this.acks.get(k)?.(); this.acks.delete(k); }
    if (h >> 4 !== 3 || b.length < 2) return;
    const n = (b[0] << 8) | b[1], at = 2 + n + (h & 6 ? 2 : 0);
    if (at > b.length) return;
    const set = this.subs.get(dec.decode(b.subarray(2, 2 + n)));
    if (set) { const d = b.slice(at); for (const cb of [...set]) cb(d); }
  }
  private raw(d: Uint8Array) { if (!this.dead && this.ws.readyState === 1) this.ws.send(d as Uint8Array<ArrayBuffer>); }

  /** Resolves when the broker has acknowledged it. */
  async subscribe(topic: string, cb: (d: Uint8Array) => void): Promise<() => void> {
    const set = this.subs.get(topic) ?? new Set();
    const first = set.size === 0;
    set.add(cb); this.subs.set(topic, set);
    if (first) {
      const id = (this.id = (this.id % 65535) + 1);
      await new Promise<void>((res) => {
        this.acks.set(id, res);
        setTimeout(res, 3000);
        this.raw(frame(0x82, new Uint8Array([id >> 8, id & 255, ...text(topic), 0])));
      });
    }
    return () => {
      set.delete(cb);
      if (set.size || this.subs.get(topic) !== set) return;
      this.subs.delete(topic);
      const id = (this.id = (this.id % 65535) + 1);
      this.raw(frame(0xa2, new Uint8Array([id >> 8, id & 255, ...text(topic)])));
    };
  }
  publish(topic: string, d: Uint8Array): void {
    if (this.ws.bufferedAmount > 32768) return; // a clogged line must not queue the past
    const t = text(topic), b = new Uint8Array(t.length + d.length);
    b.set(t); b.set(d, t.length);
    this.raw(frame(0x30, b));
  }
  onClose(cb: () => void): () => void { this.onDown.add(cb); return () => this.onDown.delete(cb); }
  close(): void {
    if (this.dead) return;
    if (this.up) this.raw(new Uint8Array([0xe0, 0]));
    this.dead = true;
    clearInterval(this.ping);
    try { this.ws.close(); } catch { /* never opened */ }
    for (const cb of [...this.onDown]) cb();
  }
}
