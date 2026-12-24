import { Peer, type DataConnection, type PeerOptions } from 'peerjs';
import { BaseLink, NetError, randomHex, type Link, type Listener, type Transport } from './transport';

/**
 * PeerJS: its free cloud broker introduces the two browsers, then a WebRTC data channel carries the fight directly.
 * STUN and TURN servers are PeerJS's own defaults. Peer ids on the broker are unique, which gives us an atomic claim for free.
 */
const PREFIX = 'nsi1-';
/** A live host answers an offer in a second or two. An id whose owner has vanished never does. */
const ANSWER_BY = 5000;
const CONNECT_BY = 8000;

class RtcLink extends BaseLink {
  readonly kind = 'rtc';
  readonly sendEvery = 15;
  private fast: RTCDataChannel | null = null;
  private slow: RTCDataChannel;
  constructor(private conn: DataConnection, private done: () => void) {
    super();
    this.slow = conn.dataChannel;
    conn.on('data', (d) => { if (d instanceof ArrayBuffer) this.take(new Uint8Array(d)); });
    conn.on('close', () => { this.ended(); this.done(); });
    conn.on('error', () => {});
    try {
      // PeerJS's own "unreliable" is only unordered: it still retransmits. This one lets lost packets stay lost. Both ends
      // declare the same id, so no second negotiation through the broker is needed.
      const f = conn.peerConnection.createDataChannel('fast', { negotiated: true, id: 101, ordered: false, maxRetransmits: 0 });
      f.binaryType = 'arraybuffer';
      f.onmessage = (e) => { if (e.data instanceof ArrayBuffer) this.take(new Uint8Array(e.data)); };
      this.fast = f;
    } catch { /* the ordered channel alone still works */ }
  }
  send(data: Uint8Array, reliable = false): void {
    if (!this.open) return;
    const ch = !reliable && this.fast?.readyState === 'open' ? this.fast : this.slow;
    if (ch.readyState !== 'open' || (!reliable && ch.bufferedAmount > 16384)) return;
    try { ch.send(data as Uint8Array<ArrayBuffer>); } catch { /* closing */ }
  }
  close(): void {
    if (!this.open) return;
    this.open = false;
    setTimeout(() => { this.conn.close(); this.done(); }, 300);
  }
}

export function createRtc(options: PeerOptions = {}): Transport {
  const peer = (id: string) => new Peer(id, { debug: 0, ...options });
  return {
    kind: 'rtc', exclusive: true,

    listen: (addr, onLink, signal) => new Promise<Listener>((res, rej) => {
      if (typeof RTCPeerConnection === 'undefined') return rej(new NetError('down'));
      const p = peer(PREFIX + addr);
      let up = false, closed = false, paused = false, live = 0;
      const tidy = () => { if (closed && live <= 0) p.destroy(); };
      const close = () => {
        if (closed) return;
        closed = true;
        // Frees the id at once; connections already made carry on. Give late ICE candidates a moment first if there are any.
        if (live > 0) setTimeout(() => { if (!p.destroyed) p.disconnect(); }, 200);
        tidy();
      };
      const fail = (e: NetError) => { clearTimeout(t); closed = true; p.destroy(); rej(e); };
      const t = setTimeout(() => fail(new NetError('down')), 7000);
      signal.addEventListener('abort', () => (up ? close() : fail(new NetError('cancelled'))), { once: true });
      if (signal.aborted) return fail(new NetError('cancelled'));
      p.on('open', () => { if (up) return; up = true; clearTimeout(t); res({ close, pause: (on) => { paused = on; } }); });
      p.on('connection', (c) => {
        if (closed || paused || live > 6) { c.on('open', () => c.close()); return; }
        live++;
        let counted = true;
        const done = () => { if (counted) { counted = false; live--; tidy(); } };
        const late = setTimeout(() => { c.close(); done(); }, 12000);
        c.on('open', () => {
          clearTimeout(late);
          const link = new RtcLink(c, done);
          if (closed) link.close(); else onLink(link);
        });
      });
      p.on('error', (e) => {
        if (up) return;
        fail(new NetError((e as { type?: string }).type === 'unavailable-id' ? 'taken' : 'down'));
      });
      // The broker dropped us while we wait. Same id, same token: it lets us back in.
      p.on('disconnected', () => { if (up && !closed) setTimeout(() => { if (!closed && !p.destroyed && p.disconnected) p.reconnect(); }, 1500); });
    }),

    dial: (addr, signal) => new Promise<Link>((res, rej) => {
      if (typeof RTCPeerConnection === 'undefined') return rej(new NetError('down'));
      const p = peer(`${PREFIX}g-${randomHex(8)}`);
      let settled = false, conn: DataConnection | null = null;
      const timers: ReturnType<typeof setTimeout>[] = [];
      const finish = () => { settled = true; timers.forEach(clearTimeout); };
      const fail = (e: NetError) => { if (settled) return; finish(); p.destroy(); rej(e); };
      const answered = () => !!conn?.peerConnection?.remoteDescription;
      timers.push(setTimeout(() => { if (!conn) fail(new NetError('down')); }, 6000));
      signal.addEventListener('abort', () => fail(new NetError('cancelled')), { once: true });
      if (signal.aborted) return fail(new NetError('cancelled'));
      p.on('open', () => {
        if (conn || settled) return;
        conn = p.connect(PREFIX + addr, { reliable: true, serialization: 'raw', label: 'n' });
        timers.push(setTimeout(() => { if (!answered()) fail(new NetError('nobody')); }, ANSWER_BY));
        timers.push(setTimeout(() => fail(new NetError('blocked')), CONNECT_BY));
        conn.on('open', () => {
          if (settled) return;
          finish();
          const link = new RtcLink(conn!, () => { if (!p.destroyed) p.destroy(); });
          setTimeout(() => { if (!p.destroyed) p.disconnect(); }, 5000); // the introduction is over
          res(link);
        });
        conn.on('close', () => fail(new NetError(answered() ? 'blocked' : 'nobody')));
        conn.on('error', () => fail(new NetError('blocked')));
      });
      p.on('error', (e) => fail(new NetError((e as { type?: string }).type === 'peer-unavailable' ? 'nobody' : 'down')));
    }),
  };
}
