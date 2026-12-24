/**
 * Two of these pages, on two machines, prove the online code without the game around it.
 * URL: ?path=both|rtc|relay  &do=host|join|quick  &code=ACDEF  &name=Ann  &brokers=wss://a,wss://b  &corrupt=600 (host only)
 */
import type { NetProfile, OnlineMatch } from '../src/contracts';
import { createLobby, NetError, type OnlineMatch as NetMatch } from '../src/net';
import { TRANSPORTS } from '../src/net/transport';
import { cleanLook } from '../src/net/profile';
import { IN, Phase, type InputMask, type SimEvent } from '../src/sim';

const q = new URLSearchParams(location.search);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const t0 = performance.now();
const lab = {
  code: '', log: [] as string[], error: '', stats: null as NetMatch['stats'] | null, side: null as number | null, remote: '', kind: '',
  /** checkpoint frame -> fingerprint */
  hashes: {} as Record<number, number>, events: {} as Record<string, number>, phase: 0, score: '', matches: 0, matchedAt: 0, worstMs: 0, slow: 0, ticks: 0,
  match: null as NetMatch | null, rematch: () => {}, leave: () => {},
};
(window as unknown as { lab: typeof lab }).lab = lab;
const say = (s: string) => { lab.log.push(`${((performance.now() - t0) / 1000).toFixed(2)}s ${s}`); $('log').textContent = lab.log.slice(-30).join('\n'); };

const lobbyFor = (path: string) => {
  const urls = q.get('brokers')?.split(',');
  const relay = { kind: 'relay' as const, load: () => import('../src/net/relay').then((m) => m.createRelay(urls?.map((url) => m.BROKERS.find((b) => b.url === url) ?? { url }))), headStart: 2500, commitAfter: 8000 };
  const entries = [TRANSPORTS[0], relay].filter((e) => path === 'both' || e.kind === path);
  return createLobby({ transports: entries.map((e) => (entries.length === 1 ? { ...e, headStart: 0, commitAfter: 0 } : e)), onNote: (n) => say(n) });
};

const boxer = (m: OnlineMatch) => {
  let s = (Math.random() * 2 ** 32) >>> 0, wait = 30, g = 0;
  const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  return (): InputMask => {
    const c = m.cur, me = m.mySide!;
    if (c.phase === Phase.INTRO) return IN.READY;
    if (c.phase === Phase.CORNER) return c.pt === 80 ? IN.WATER << Math.floor(r() * 4) : 0;
    if (c.phase === Phase.COUNT) return c.count!.side === me && c.count!.t > 110 && c.count!.t % 14 === 0 ? 1 << c.count!.seq[c.count!.pos] : 0;
    if (g > 0) { g--; return IN.GUARD; }
    if (--wait > 0) return 0;
    wait = 8 + Math.floor(r() * 26);
    const x = r();
    if (x < 0.65) { if (r() < 0.12) g = 3; return 1 << (r() < 0.45 ? 0 : 1 + Math.floor(r() * 4)); }
    if (x < 0.88) return IN.SLIP_L << Math.floor(r() * 4);
    g = 20; return IN.GUARD;
  };
};

function play(match: OnlineMatch) {
  const m = (lab.match = match as NetMatch);
  lab.matches++; lab.side = m.mySide; lab.remote = JSON.stringify({ name: m.remote.name, southpaw: m.remote.southpaw }); lab.hashes = {}; lab.events = {};
  lab.matchedAt = performance.now() - t0; lab.kind = m.stats.kind;
  say(`matched with ${m.remote.name} over ${lab.kind}, corner ${m.mySide === 0 ? 'red' : 'blue'}`);
  m.onStatus((s, d) => say(`status ${s}${d ? `: ${d}` : ''}`));
  const input = boxer(m), corrupt = Number(q.get('corrupt') ?? 0);
  let last = performance.now(), hurt = false;
  const loop = (now: number) => {
    if (lab.match !== m) return;
    requestAnimationFrame(loop);
    const before = m.cur.tick, a = performance.now();
    if (corrupt && auto === 'host' && !hurt && before > corrupt) { hurt = true; const rb = (m as unknown as { rb: { cur: typeof m.cur; ring: (typeof m.cur)[] } }).rb; for (const s of [rb.cur, ...rb.ring]) if (s) s.f[0].mind.c0[1] += 1; say('state corrupted on purpose'); }
    const { events } = m.advance(Math.min(0.1, (now - last) / 1000), input);
    const took = performance.now() - a;
    lab.worstMs = Math.max(lab.worstMs, took); if (took > 4) lab.slow++;
    last = now; lab.ticks += m.cur.tick - before;
    for (const e of events as SimEvent[]) lab.events[e.k] = (lab.events[e.k] ?? 0) + 1;
    const st = (lab.stats = m.stats);
    if (st.checkFrame) lab.hashes[st.checkFrame] = st.checkHash;
    lab.phase = m.cur.phase; lab.score = m.cur.f.map((f) => `${f.nLanded}/${f.nThrown}`).join(' v '); lab.kind = st.kind;
    if (before % 10 === 0) $('now').textContent = `${JSON.stringify(st)}\nround ${m.cur.round}, ${lab.score}, chin ${m.cur.f.map((f) => f.chin.toFixed(0)).join(' v ')}`;
  };
  requestAnimationFrame(loop);
}
const wrong = (e: unknown) => { lab.error = e instanceof NetError ? e.code : String(e); say(`error ${lab.error}: ${(e as Error).message}`); };

let cancel = () => {};
const me = (): NetProfile => ({ name: q.get('name') ?? 'Lab', look: cleanLook({}), southpaw: q.has('southpaw') });
const go = {
  host: () => { lobbyFor($<HTMLSelectElement>('path').value).host(me()).then((h) => { cancel = h.cancel; lab.code = h.code; $<HTMLInputElement>('code').value = h.code; say(`room ${h.code}`); return h.match.then(play); }).catch(wrong); },
  join: () => { lobbyFor($<HTMLSelectElement>('path').value).join($<HTMLInputElement>('code').value, me()).then(play).catch(wrong); },
  quick: () => { const k = lobbyFor($<HTMLSelectElement>('path').value).quick(me()); cancel = k.cancel; k.match.then(play).catch(wrong); },
};
lab.rematch = () => { void lab.match?.rematch().then((n) => { if (n) play(n); else say('no rematch'); }); };
lab.leave = () => { cancel(); lab.match?.dispose(); lab.match = null; say('left'); };
for (const k of ['host', 'join', 'quick'] as const) $(k).onclick = go[k];
$('again').onclick = lab.rematch; $('leave').onclick = lab.leave;
if (q.get('path')) $<HTMLSelectElement>('path').value = q.get('path')!;
if (q.get('code')) $<HTMLInputElement>('code').value = q.get('code')!;
const auto = q.get('do'); if (auto === 'host' || auto === 'join' || auto === 'quick') go[auto]();
