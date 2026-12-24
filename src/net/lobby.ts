import type { Lobby, NetProfile, OnlineMatch } from '../contracts';
import { PROTO, decodeControl, encodeControl, simHash, type Control } from './codec';
import { NetMatch } from './online';
import { cleanProfile } from './profile';
import { Session, now, type Bond } from './session';
import { NetError, TRANSPORTS, asNetError, childAbort, randomHex, sleep, type Link, type Listener, type Transport, type TransportEntry } from './transport';

/** No 0 O, 1 I L, 2 Z, 5 S, 8 B, Q, G 6 confusion when somebody reads it out loud across a room. */
export const ALPHABET = 'ACDEFHJKMNPRTUVWXY3479';
export const CODE_LENGTH = 5;
/** Quick match waiting spots. A spot is held only while somebody waits in it, so a few are plenty. */
const SLOTS = 8;

export const makeCode = (): string => {
  let s = '';
  // Rejection sampling: 242 is the largest multiple of 22 below 256.
  while (s.length < CODE_LENGTH) for (const b of crypto.getRandomValues(new Uint8Array(8))) if (b < 242 && s.length < CODE_LENGTH) s += ALPHABET[b % ALPHABET.length];
  return s;
};
export const cleanCode = (raw: string): string | null => {
  const s = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length === CODE_LENGTH && [...s].every((c) => ALPHABET.includes(c)) ? s : null;
};

/** What a pre-match screen may want to print. */
export type LobbyNote = 'waiting' | 'looking' | 'relay' | 'shaking hands';
export interface LobbyOptions { transports?: TransportEntry[]; onNote?: (n: LobbyNote) => void }

type Reply = { ok: true; bond: Bond } | { ok: false; why: 'busy' | 'version' | 'gone' };

/**
 * One person looking for one opponent, by however many doors. Only one handshake may be under way at a time:
 * hello -> welcome -> go. The dialler commits on welcome, the host on go (or on the first packet of the fight).
 */
class Desk {
  readonly id = randomHex(8);
  private host: Link | null = null;
  private outgoing: Link | null = null;
  private done = false;
  private listeners = new Set<Listener>();
  readonly ac: AbortController;
  readonly match: Promise<NetMatch>;
  private win!: (m: NetMatch) => void;
  private lose!: (e: NetError) => void;

  constructor(readonly me: NetProfile, private transports: () => Promise<Transport>[], signal?: AbortSignal) {
    this.ac = childAbort(signal);
    this.match = new Promise((res, rej) => { this.win = res; this.lose = rej; });
    this.match.catch(() => {}); // a cancelled search is not an unhandled error
    this.ac.signal.addEventListener('abort', () => { if (!this.done) { this.done = true; this.closeAll(); this.lose(new NetError('cancelled')); } });
  }
  get free(): boolean { return !this.done && !this.host; }
  get over(): boolean { return this.done; }

  addListener(l: Listener): void { if (this.done) l.close(); else { this.listeners.add(l); l.pause(!!this.host); } }
  private closeAll() { for (const l of this.listeners) l.close(); this.listeners.clear(); }

  fail(e: NetError): void { if (this.done) return; this.done = true; this.closeAll(); this.ac.abort(); this.lose(e); }
  private finish(bond: Bond, link: Link) {
    if (this.done) return false;
    this.done = true;
    const m = new NetMatch(new Session(bond, link, this.transports));
    this.win(m);
    this.closeAll();
    this.ac.abort();
    return true;
  }

  /** Somebody walked up to one of our doors. */
  arrive = (link: Link): void => {
    let timer = setTimeout(() => link.close(), 6000);
    let bond: Bond | null = null, reply: Uint8Array | null = null, beat: ReturnType<typeof setInterval> | undefined;
    const release = () => {
      clearTimeout(timer); clearInterval(beat);
      if (this.host === link) { this.host = null; for (const l of this.listeners) l.pause(false); }
    };
    link.onClose = release;
    link.onData = (d) => {
      const m = decodeControl(d);
      if (bond) {
        // "go", or fight packets that overtook it.
        if (m?.t === 'hello') { link.send(reply!, true); return; }
        release();
        link.onClose = null;
        if (!this.finish(bond, link)) link.close();
        return;
      }
      if (m?.t !== 'hello') return;
      const refuse = (why: string) => { clearTimeout(timer); link.send(encodeControl({ t: 'no', why }), true); link.close(); };
      if (m.id === this.id) return link.close();
      if (m.v !== PROTO || m.sim !== simHash()) return refuse('version');
      // Two people dialling each other at the same instant: the higher id becomes the host, the lower keeps dialling.
      if (this.done || this.host || (this.outgoing && m.id > this.id)) return refuse('busy');
      this.outgoing?.close(); this.outgoing = null;
      this.host = link;
      for (const l of this.listeners) l.pause(true);
      const sid = randomHex(16), nonce = parseInt(randomHex(4), 16);
      bond = { sid, role: 'host', red: ((nonce ^ m.nonce) & 1) === 0, me: this.me, remote: cleanProfile(m.me) };
      reply = encodeControl({ t: 'welcome', v: PROTO, sim: simHash(), id: this.id, nonce, sid, me: this.me });
      link.send(reply, true);
      beat = setInterval(() => link.send(reply!, true), 500);
      clearTimeout(timer);
      timer = setTimeout(() => { release(); link.close(); }, 5000);
    };
  };

  /** We walked up to somebody's door. */
  greet(link: Link): Promise<Reply> {
    if (!this.free || this.outgoing) { link.close(); return Promise.resolve({ ok: false, why: 'busy' }); }
    this.outgoing = link;
    return new Promise((res) => {
      const nonce = parseInt(randomHex(4), 16);
      const hello = encodeControl({ t: 'hello', v: PROTO, sim: simHash(), id: this.id, nonce, me: this.me });
      const end = (r: Reply) => {
        clearInterval(beat); clearTimeout(timer);
        if (this.outgoing === link) this.outgoing = null;
        link.onData = null; link.onClose = null;
        if (!r.ok) link.close();
        res(r);
      };
      const beat = setInterval(() => { if (link.open) link.send(hello, true); else end({ ok: false, why: 'gone' }); }, 400);
      const timer = setTimeout(() => end({ ok: false, why: 'gone' }), 5000);
      link.onClose = () => end({ ok: false, why: 'gone' });
      link.onData = (d) => {
        const m: Control | null = decodeControl(d);
        if (m?.t === 'no') return end({ ok: false, why: m.why === 'version' ? 'version' : 'busy' });
        if (m?.t !== 'welcome') return;
        if (m.v !== PROTO || m.sim !== simHash()) return end({ ok: false, why: 'version' });
        if (this.done || this.outgoing !== link) return end({ ok: false, why: 'busy' });
        const bond: Bond = { sid: m.sid, role: 'guest', red: ((nonce ^ m.nonce) & 1) === 1, me: this.me, remote: cleanProfile(m.me) };
        link.send(encodeControl({ t: 'go' }), true);
        end({ ok: true, bond });
        if (!this.finish(bond, link)) link.close();
      };
      link.send(hello, true);
    });
  }
}

export function makeLobby(opts: LobbyOptions = {}): Lobby {
  const entries = opts.transports ?? TRANSPORTS;
  const loaded = new Map<TransportEntry, Promise<Transport>>();
  const load = (e: TransportEntry) => {
    let p = loaded.get(e);
    if (!p) { p = e.load(); p.catch(() => loaded.delete(e)); loaded.set(e, p); }
    return p;
  };
  const all = () => entries.map(load);
  const note = (n: LobbyNote) => opts.onNote?.(n);

  /** Dial one address by every road, the good ones first. Returns the first link that may be used. */
  const reach = (addr: string, parent: AbortSignal): Promise<Link> => new Promise((res, rej) => {
    const ac = childAbort(parent);
    let left = entries.length, settled = false, worst: NetError = new NetError('down');
    const t0 = now();
    const pending = new Set(entries); // better roads still being tried
    const spare: { e: TransportEntry; l: Link }[] = [];
    const wake: (() => void)[] = [];
    const settle = (l: Link) => { settled = true; res(l); for (const s of spare) if (s.l !== l) s.l.close(); ac.abort(); };
    const rank: Record<string, number> = { cancelled: 5, blocked: 4, nobody: 3, busy: 2, down: 1 };
    /** A lesser road waits until every better one has failed, or its patience is up. */
    const consider = () => {
      if (settled) return;
      for (const s of spare) {
        const better = entries.slice(0, entries.indexOf(s.e)).some((e) => pending.has(e));
        if (!better || now() - t0 >= s.e.commitAfter) return settle(s.l);
      }
      if (left === 0 && !spare.length) { settled = true; ac.abort(); rej(worst); }
    };
    parent.addEventListener('abort', () => { if (settled) return; settled = true; for (const s of spare) s.l.close(); rej(new NetError('cancelled')); }, { once: true });
    if (parent.aborted) return rej(new NetError('cancelled'));
    for (const e of entries) void (async () => {
      try {
        // A head start for the better road, cut short if it fails early.
        if (e.headStart) await Promise.race([sleep(e.headStart, ac.signal), new Promise<void>((r) => wake.push(r))]);
        const t = await load(e);
        const l = await t.dial(addr, ac.signal);
        if (settled) return l.close();
        spare.push({ e, l });
        if (e.commitAfter) setTimeout(consider, Math.max(0, e.commitAfter - (now() - t0)) + 1);
        if (e.kind === 'relay') note('relay');
      } catch (x) {
        const err = asNetError(x);
        if ((rank[err.code] ?? 0) > (rank[worst.code] ?? 0)) worst = err;
        wake.forEach((w) => w());
      } finally { pending.delete(e); left--; consider(); }
    })();
  });

  return {
    async host(raw) {
      const desk = new Desk(cleanProfile(raw), all);
      const { signal } = desk.ac;
      let code = makeCode();
      /** Stand at the door on every transport. Resolves with how each went. */
      const stand = (e: TransportEntry) => load(e).then((t) => t.listen(`r-${code}`, desk.arrive, signal)).then((l) => desk.addListener(l));
      const [first, ...rest] = entries;
      let up = false;
      for (let tries = 0; tries < 5 && !up; tries++) {
        try { await stand(first); up = true; }
        catch (e) { if (asNetError(e).code !== 'taken') break; code = makeCode(); }
      }
      // The spare doors open behind the first one; only if that one is shut do we have to wait for them.
      const others = Promise.any(rest.map(stand));
      if (!up) {
        try { await others; } catch { desk.fail(new NetError('down')); throw new NetError('down'); }
        // Meanwhile keep trying the good door: his phone may only know that one.
        void (async () => { while (!signal.aborted) { await sleep(5000, signal); if (await stand(first).then(() => true, () => false)) return; } })().catch(() => {});
      } else others.catch(() => {});
      note('waiting');
      return { code, match: desk.match as Promise<OnlineMatch>, cancel: () => desk.ac.abort() };
    },

    async join(raw, me) {
      const code = cleanCode(raw);
      if (!code) throw new NetError('code');
      const desk = new Desk(cleanProfile(me), all);
      note('looking');
      try {
        for (let tries = 0; ; tries++) {
          const link = await reach(`r-${code}`, desk.ac.signal);
          note('shaking hands');
          const r = await desk.greet(link);
          if (r.ok) return await desk.match;
          if (r.why === 'version') throw new NetError('version');
          if (tries >= 1) throw new NetError(r.why === 'busy' ? 'busy' : 'nobody');
          await sleep(700);
        }
      } catch (e) { const err = asNetError(e); desk.fail(err); throw err; }
    },

    quick(me) {
      const desk = new Desk(cleanProfile(me), all);
      const { signal } = desk.ac;
      // Different rules never meet: the fingerprint is part of the address.
      const tag = `q${PROTO}-${simHash().toString(16).padStart(8, '0')}`;
      const wobble = (a: number, b: number) => sleep(a + Math.random() * (b - a), signal);

      /** Addresses with one owner: claim the first free spot, or challenge whoever holds it. The broker settles ties. */
      const slots = async (t: Transport) => {
        let k = 0, misses = 0;
        while (!desk.over) {
          const addr = (i: number) => `${tag}-${i}`;
          try {
            desk.addListener(await t.listen(addr(k), desk.arrive, signal));
            note('waiting');
            // Waiting. A lower spot may have been a ghost that has since expired, with a living person in it now: go and look.
            // Only ever downwards, so two people never wait for each other in a circle.
            while (!desk.over) {
              await wobble(5000, 8000);
              if (!desk.free) continue;
              for (let j = 0; j < k && desk.free; j++) { const l = await t.dial(addr(j), signal).catch(() => null); if (l) await desk.greet(l); }
            }
          } catch (e) {
            const code = asNetError(e).code;
            if (signal.aborted) return;
            if (code !== 'taken') { slotsDown = true; await wobble(3000, 5000); continue; }
            slotsDown = false;
            const l = await t.dial(addr(k), signal).catch(() => null);
            const r = l && desk.free ? await desk.greet(l) : (l?.close(), null);
            if (r?.ok) return;
            k = (k + 1) % SLOTS;
            if (++misses % SLOTS === 0) await wobble(500, 2500);
          }
        }
      };
      let slotsDown = false;

      /** Addresses anyone may share: everybody listens and everybody dials the same one. */
      const crowd = async (t: Transport, after: number) => {
        for (let w = 0; w < after && !slotsDown; w += 250) await sleep(250, signal);
        while (!desk.over) {
          try { desk.addListener(await t.listen(tag, desk.arrive, signal)); break; } catch { await wobble(3000, 5000); }
        }
        while (!desk.over) {
          if (desk.free) {
            const l = await t.dial(tag, signal).catch(() => null);
            if (l) await desk.greet(l);
          }
          await wobble(300, 1200);
        }
      };
      note('looking');
      // Someone reachable directly beats someone reachable through a relay, so the crowd opens later.
      for (const e of entries) void load(e).then((t) => (t.exclusive ? slots(t) : crowd(t, e.commitAfter))).catch(() => { slotsDown = true; });
      return { match: desk.match as Promise<OnlineMatch>, cancel: () => desk.ac.abort() };
    },
  };
}
