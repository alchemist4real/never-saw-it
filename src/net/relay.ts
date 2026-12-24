import { Mqtt, type Broker } from './mqtt';
import { BaseLink, NetError, randomHex, sleep, type Link, type Listener, type Transport } from './transport';

/**
 * When two phones cannot reach each other, a public MQTT broker carries the bytes.
 *
 * The brokers are strangers' machines that anyone may listen on, so: the meeting topic is a hash of the address, both
 * sides exchange throwaway ECDH keys there, and the fight itself moves to topics and an AES-GCM key derived from
 * the shared secret. An eavesdropper sees noise and cannot inject. Somebody actively sitting on the meeting topic could still
 * impersonate a side; at stake is a boxing match with no account behind it.
 *
 * Both sides try every broker at once and the first answer wins, which also picks the fastest one for this pair.
 */
export const BROKERS: Broker[] = [
  { url: 'wss://public.cloud.shiftr.io', user: 'public', pass: 'public' }, // port 443: gets through hotel and campus firewalls
  { url: 'wss://broker.emqx.io:8084/mqtt' },
  { url: 'wss://broker.hivemq.com:8884/mqtt' },
  { url: 'wss://mqtt.eclipseprojects.io/mqtt' },
];

const enc = new TextEncoder(), dec = new TextDecoder();
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map((x) => parseInt(x, 16)));

async function meetingTopic(addr: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', enc.encode('nsi1 ' + addr));
  return 'nsi1/m/' + toHex(new Uint8Array(h, 0, 12));
}

interface Keys { priv: CryptoKey; pub: string }
async function makeKeys(): Promise<Keys> {
  const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  return { priv: k.privateKey, pub: toHex(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey))) };
}
interface Secret { key: CryptoKey; dialTopic: string; hostTopic: string }
async function agree(mine: Keys, theirs: string, addr: string): Promise<Secret> {
  const pub = await crypto.subtle.importKey('raw', fromHex(theirs), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, mine.priv, 256);
  const hk = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveBits']);
  const out = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode(addr), info: enc.encode('nsi1 session') }, hk, 512));
  return {
    key: await crypto.subtle.importKey('raw', out.slice(32), 'AES-GCM', false, ['encrypt', 'decrypt']),
    dialTopic: 'nsi1/s/' + toHex(out.subarray(0, 16)), hostTopic: 'nsi1/s/' + toHex(out.subarray(16, 32)),
  };
}

class RelayLink extends BaseLink {
  readonly kind = 'relay';
  /** Under 30 routine packets a second. Presses go out at once. We are guests on this broker. */
  readonly sendEvery = 36;
  private n = 0;
  private unsub: (() => void) | null = null;
  private offClose: () => void;
  constructor(private hub: Hub, private s: Secret, private host: boolean) {
    super();
    hub.hold();
    this.offClose = hub.mqtt.onClose(() => this.finish(true));
  }
  async start(): Promise<void> {
    this.unsub = await this.hub.mqtt.subscribe(this.host ? this.s.hostTopic : this.s.dialTopic, (d) => void this.recv(d));
    if (!this.open) this.unsub();
  }
  private async recv(d: Uint8Array) {
    if (d.length < 25 || d.length > 40000 || d[0] !== (this.host ? 0 : 1)) return;
    try {
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d.slice(0, 12) }, this.s.key, d.slice(12));
      this.take(new Uint8Array(pt));
    } catch { /* not from him */ }
  }
  send(data: Uint8Array): void {
    if (!this.open) return;
    const iv = new Uint8Array(12);
    iv[0] = this.host ? 1 : 0;
    new DataView(iv.buffer).setUint32(8, ++this.n);
    void crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.s.key, data as Uint8Array<ArrayBuffer>).then((ct) => {
      const out = new Uint8Array(12 + ct.byteLength);
      out.set(iv); out.set(new Uint8Array(ct), 12);
      this.hub.mqtt.publish(this.host ? this.s.dialTopic : this.s.hostTopic, out);
    });
  }
  close(): void { if (this.open) { setTimeout(() => this.finish(false), 200); } }
  private gone = false;
  private finish(remote: boolean) {
    if (this.gone) return;
    this.gone = true;
    this.offClose(); this.unsub?.();
    if (remote) this.ended(); else this.open = false;
    this.hub.release();
  }
}

/** One socket per broker, shared by everything this page is doing, closed when nothing needs it. */
class Hub {
  private users = 0;
  private bye: ReturnType<typeof setTimeout> | undefined;
  constructor(readonly mqtt: Mqtt) {}
  hold(): void { this.users++; clearTimeout(this.bye); }
  release(): void { if (--this.users <= 0) this.bye = setTimeout(() => this.mqtt.close(), 1000); }
}

interface Knock { k: 'knock' | 'open'; id: string; pub: string; to?: string }
function readKnock(d: Uint8Array): Knock | null {
  if (d.length > 400) return null;
  try {
    const m = JSON.parse(dec.decode(d)) as Knock;
    return (m.k === 'knock' || m.k === 'open') && /^[0-9a-f]{16}$/.test(m.id) && /^04[0-9a-f]{128}$/.test(m.pub) ? m : null;
  } catch { return null; }
}

export function createRelay(brokers: Broker[] = BROKERS): Transport {
  const hubs = new Map<string, Hub>();
  const mine = new Set<string>();

  const hubFor = (b: Broker): Hub => {
    const have = hubs.get(b.url);
    if (have) return have;
    const h = new Hub(new Mqtt(b));
    h.mqtt.onClose(() => { if (hubs.get(b.url) === h) hubs.delete(b.url); });
    hubs.set(b.url, h);
    return h;
  };

  /** Run `each` on every broker that answers. Resolves true once the first is up, false if none is. */
  const everywhere = (signal: AbortSignal, each: (h: Hub) => Promise<void>): Promise<boolean> => {
    if (!globalThis.crypto?.subtle) return Promise.resolve(false); // plain http on a LAN: no relay
    return Promise.any(brokers.map(async (b) => {
      const h = hubFor(b);
      h.hold();
      const drop = () => h.release();
      try { await h.mqtt.ready; } catch (e) { drop(); throw e; }
      if (signal.aborted) { drop(); throw 0; }
      signal.addEventListener('abort', drop, { once: true });
      await each(h);
      return true;
    })).catch(() => false);
  };

  return {
    kind: 'relay', exclusive: false,
    // A phone that changed networks keeps sockets that look open and are not. Old links keep theirs; new business gets new ones.
    refresh: () => hubs.clear(),

    async listen(addr, onLink, signal): Promise<Listener> {
      const topic = await meetingTopic(addr).catch(() => '');
      const ac = new AbortController();
      const stop = () => ac.abort();
      signal.addEventListener('abort', stop, { once: true });
      let paused = false, pending = 0;
      const ok = await everywhere(ac.signal, async (h) => {
        const seen = new Map<string, Promise<Knock>>();
        const off = await h.mqtt.subscribe(topic, (d) => {
          const m = readKnock(d);
          if (!m || m.k !== 'knock' || mine.has(m.id) || paused || ac.signal.aborted) return;
          if (!seen.has(m.id)) {
            if (pending >= 6 || seen.size > 200) return; // a crowd at the door, or somebody leaning on the bell
            pending++;
            setTimeout(() => pending--, 3000);
            seen.set(m.id, (async () => {
              const keys = await makeKeys();
              const link = new RelayLink(h, await agree(keys, m.pub, addr), true);
              await link.start();
              onLink(link);
              return { k: 'open', id: randomHex(8), pub: keys.pub, to: m.id };
            })());
          }
          seen.get(m.id)!.then((a) => h.mqtt.publish(`${topic}/${m.id}`, enc.encode(JSON.stringify(a))), () => {});
        });
        ac.signal.addEventListener('abort', off, { once: true });
        if (ac.signal.aborted) off();
      });
      if (!ok || signal.aborted) { ac.abort(); throw new NetError(signal.aborted ? 'cancelled' : 'down'); }
      return { pause: (on) => { paused = on; }, close: stop };
    },

    async dial(addr, signal): Promise<Link> {
      const ac = new AbortController();
      const stop = () => ac.abort();
      signal.addEventListener('abort', stop, { once: true });
      const id = randomHex(8);
      mine.add(id);
      try {
        const [topic, keys] = await Promise.all([meetingTopic(addr), makeKeys()]);
        const knock = enc.encode(JSON.stringify({ k: 'knock', id, pub: keys.pub } satisfies Knock));
        let won = false;
        let win!: (l: Link) => void;
        const link = new Promise<Link>((r) => { win = r; });
        const up = everywhere(ac.signal, async (h) => {
          const off = await h.mqtt.subscribe(`${topic}/${id}`, (d) => {
            const m = readKnock(d);
            if (!m || m.k !== 'open' || won || ac.signal.aborted) return;
            won = true;
            void (async () => {
              const l = new RelayLink(h, await agree(keys, m.pub, addr), false);
              await l.start();
              win(l);
            })().catch(() => { won = false; });
          });
          ac.signal.addEventListener('abort', off, { once: true });
          if (ac.signal.aborted) return off();
          h.mqtt.publish(topic, knock);
          const again = setInterval(() => { if (!won) h.mqtt.publish(topic, knock); }, 700);
          ac.signal.addEventListener('abort', () => clearInterval(again), { once: true });
        });
        const timeout = up.then(async (ok): Promise<never> => {
          if (!ok) throw new NetError('down');
          await sleep(4500, ac.signal);
          throw new NetError('nobody');
        });
        const cancelled = new Promise<never>((_, rej) => {
          if (signal.aborted) rej(new NetError('cancelled'));
          signal.addEventListener('abort', () => rej(new NetError('cancelled')), { once: true });
        });
        return await Promise.race([link, timeout, cancelled]);
      } catch (e) {
        throw e instanceof NetError ? e : new NetError('down');
      } finally {
        ac.abort();
        signal.removeEventListener('abort', stop);
        setTimeout(() => mine.delete(id), 5000);
      }
    },
  };
}
