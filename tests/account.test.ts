import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../api/account';
import { DEFAULT_LOOK } from '../src/app/store';
import type * as Client from '../src/app/account';
import type * as Store from '../src/app/store';

vi.hoisted(() => {
  Object.assign(globalThis, { matchMedia: () => ({ matches: false }), document: Object.assign(new EventTarget(), { hidden: false }), location: new URL('https://never-saw-it.vercel.app/') });
  Object.assign(globalThis, { addEventListener: () => undefined });
});

/* ---------- GitHub, in a Map ---------- */
const files = new Map<string, { text: string; sha: string }>(), messages: string[] = [], asked: Request[] = [];
let rev = 0, races = 0, broken = 0;
async function github(req: Request): Promise<Response> {
  asked.push(req);
  if (broken) return Response.json({ message: 'no' }, { status: broken });
  const path = new URL(req.url).pathname.replace('/repos/me/vault/contents/', ''), f = files.get(path);
  if (req.method === 'GET') return f ? Response.json({ content: Buffer.from(f.text).toString('base64').replace(/(.{60})/g, '$1\n'), sha: f.sha }) : Response.json({}, { status: 404 });
  const b = (await req.json()) as { content?: string; sha?: string; message: string };
  if (races > 0) { races--; return Response.json({ message: 'is at x but expected y' }, { status: 409 }); }
  if (f?.sha !== b.sha) return Response.json({}, { status: f && !b.sha ? 422 : 409 });
  messages.push(b.message);
  if (req.method === 'DELETE') { files.delete(path); return Response.json({ content: null }); }
  const sha = (++rev).toString(16).padStart(40, '0');
  files.set(path, { text: Buffer.from(b.content!, 'base64').toString(), sha });
  return Response.json({ content: { sha } }, { status: f ? 200 : 201 });
}
const door = (req: Request) => api[req.method as 'GET'](req);
let ip = 0;
const call = async (method: string, code?: string, body?: unknown, headers: Record<string, string> = {}) => {
  const r = await door(new Request('https://never-saw-it.vercel.app/api/account', { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body), headers: { 'x-real-ip': String(ip), ...(code && { authorization: `Bearer ${code}` }), ...headers } }));
  return { status: r.status, headers: r.headers, data: (await r.json().catch(() => null)) as any };
};
let line = true;
beforeEach(() => {
  files.clear(); messages.length = asked.length = 0; races = broken = 0; ip++; line = true;
  vi.stubEnv('ACCOUNTS_REPO', 'me/vault'); vi.stubEnv('ACCOUNTS_TOKEN', 'tkn');
  vi.stubGlobal('fetch', async (u: string, o: RequestInit) => {
    if (u.startsWith('https://api.github.com/')) return github(new Request(u, o));
    if (!line) throw new TypeError('Failed to fetch');
    const { keepalive: _, ...rest } = o;
    return door(new Request(new URL(u, 'https://never-saw-it.vercel.app'), { ...rest, headers: { ...rest.headers, 'x-real-ip': String(ip) } }));
  });
});
const save = { name: 'Robin', belief: 'his', handed: 'left', look: DEFAULT_LOOK, southpaw: true, gymDone: true, card: { okoro: { won: true, losses: 2, best: 'KO 2' } }, shadow: null };

describe('the licence office', () => {
  it('gives out a code and brings the save back', async () => {
    const a = await call('POST', undefined, { save });
    expect(a.status).toBe(201);
    expect(a.data.code).toMatch(/^[ACDEFHJKMNPRTUVWXY3479]{16}$/);
    expect((await call('GET', a.data.code)).data).toEqual({ save, rev: a.data.rev });
  });
  it('the repository never learns the code', async () => {
    const { data } = await call('POST', undefined, { save });
    await call('PUT', data.code, { rev: data.rev, save });
    expect(JSON.stringify([...files]) + messages.join()).not.toContain(data.code);
    expect(asked.every((r) => !r.url.includes(data.code))).toBe(true);
  });
  it('is shut without its settings, and says so', async () => {
    expect((await call('GET')).data).toEqual({ open: true });
    vi.stubEnv('ACCOUNTS_TOKEN', '');
    expect((await call('GET')).data).toEqual({ open: false });
    expect((await call('POST', undefined, { save })).status).toBe(503);
  });
  it('stores nothing it was not asked to store', async () => {
    const { data } = await call('POST', undefined, { save: { ...save, email: 'x@y.z', name: '<b>\u202eRobin the very long name', look: { hair: 'wig', skin: 1e9, evil: 1 }, card: { okoro: { won: 'yes', losses: -4, best: '<img>' }, __proto__x: {}, 'a/b': { won: true } }, shadow: { c2: ['x', 5e9], name: 7 } } });
    const s = data.save;
    expect(Object.keys(s).sort()).toEqual(Object.keys(save).sort());
    expect(s.name).toBe('bRobin the very '); expect(s.look.hair).toBe('crop'); expect(s.look.skin).toBe(0.85); expect(s.look.evil).toBeUndefined();
    expect(s.card).toEqual({ okoro: { won: false, losses: 0 } });
    expect(s.shadow.c2).toHaveLength(180); expect(s.shadow.c2[1]).toBe(1000); expect(s.shadow.def).toHaveLength(30);
  });
  it('turns away bad codes, bad bodies and huge ones', async () => {
    for (const c of ['nope', 'A'.repeat(15), 'A'.repeat(17), '../../../etc/pass', 'O'.repeat(16)]) expect((await call('GET', c)).status).toBe(404);
    expect(asked.length).toBe(0);
    expect((await call('GET', 'A'.repeat(16))).status).toBe(404);
    for (const b of ['{', '7', 'x'.repeat(20_000)]) expect((await call('POST', undefined, b)).status).toBe(400);
    expect((await call('PUT', 'A'.repeat(16), { save, rev: '../x' })).status).toBe(400);
  });
  it('waits its turn when two players save at once', async () => {
    const { data } = await call('POST', undefined, { save });
    races = 2;
    expect((await call('PUT', data.code, { rev: data.rev, save })).status).toBe(200);
  });
  it('an old version gets the newer one back, not the last word', async () => {
    const { data } = await call('POST', undefined, { save });
    const b = await call('PUT', data.code, { rev: data.rev, save: { ...save, name: 'Second' } });
    const c = await call('PUT', data.code, { rev: data.rev, save: { ...save, name: 'Third' } });
    expect(c.status).toBe(409); expect(c.data.rev).toBe(b.data.rev); expect(c.data.save.name).toBe('Second');
  });
  it('tears it up when asked', async () => {
    const { data } = await call('POST', undefined, { save });
    expect((await call('DELETE', data.code)).status).toBe(200);
    expect(files.size).toBe(0); expect((await call('GET', data.code)).status).toBe(404);
  });
  it('slows down whoever wants a hundred', async () => {
    const all = []; for (let i = 0; i < 8; i++) all.push((await call('POST', undefined, { save })).status);
    expect(all).toEqual([201, 201, 201, 201, 201, 429, 429, 429]);
  });
  it('a dead GitHub is a plain 502 with nothing in it', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    broken = 401;
    const r = await call('POST', undefined, { save });
    expect(r.status).toBe(502); expect(r.data).toEqual({ error: 'storage' });
    expect(JSON.stringify(quiet.mock.calls)).not.toContain('tkn'); quiet.mockRestore();
  });
  it('lets the Android app in, and no other site', async () => {
    expect((await call('GET', undefined, undefined, { origin: 'http://tauri.localhost' })).headers.get('access-control-allow-origin')).toBe('http://tauri.localhost');
    expect((await call('GET', undefined, undefined, { origin: 'https://evil.example' })).headers.get('access-control-allow-origin')).toBeNull();
  });
});

/* ---------- two real phones ---------- */
interface Phone { a: typeof Client; s: typeof Store; disk: Map<string, string> }
async function phone(disk = new Map<string, string>()): Promise<Phone> {
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) });
  vi.resetModules();
  const s = await import('../src/app/store'), a = await import('../src/app/account');
  await a.start();
  return { a, s, disk };
}
const named = (p: Phone, name: string) => p.s.patchSave({ settings: { ...p.s.getSave().settings, name } });

describe('one player, two phones', () => {
  it('signing in brings the record over and keeps what was won before', async () => {
    const one = await phone(); named(one, 'Robin'); one.s.patchSave({ southpaw: true, card: { okoro: { won: true, losses: 1, best: 'KO 1' } } });
    await one.a.create();
    const two = await phone(); named(two, 'Phone'); two.s.patchSave({ card: { okoro: { won: false, losses: 3 }, varas: { won: true, losses: 0, best: 'DEC 3' } } });
    await two.a.signIn(one.a.showCode(one.a.getAccount().code!).toLowerCase());
    const s = two.s.getSave();
    expect(s.settings.name).toBe('Robin'); expect(s.southpaw).toBe(true);
    expect(s.card).toEqual({ okoro: { won: true, losses: 3, best: 'KO 1' }, varas: { won: true, losses: 0, best: 'DEC 3' } });
    // Phone one, holding an old version, saves something new: neither side loses.
    named(one, 'Robin II'); await one.a.push();
    expect(one.s.getSave().card.varas.won).toBe(true); expect(one.a.getAccount().sync).toBe('saved');
    expect(JSON.parse([...files.values()][0].text).save.name).toBe('Robin II');
  });
  it('a phone that was off catches up when the game starts', async () => {
    const one = await phone(); await one.a.create();
    const two = await phone(); await two.a.signIn(one.a.getAccount().code!);
    named(two, 'New name'); await two.a.push();
    const again = await phone(one.disk);
    expect(again.s.getSave().settings.name).toBe('New name'); expect(again.a.getAccount().sync).toBe('saved');
  });
  it('a win without a signal goes up later', async () => {
    const one = await phone(); await one.a.create();
    line = false; one.s.patchSave({ card: { okoro: { won: true, losses: 0, best: 'KO 1' } } }); await one.a.push();
    expect(one.a.getAccount().sync).toBe('offline');
    line = true;
    await phone(one.disk);
    expect(JSON.parse([...files.values()][0].text).save.card.okoro.won).toBe(true);
  });
  it('a wrong code changes nothing', async () => {
    const one = await phone(); named(one, 'Robin');
    await expect(one.a.signIn('ACDE')).rejects.toMatchObject({ why: 'unknown' });
    await expect(one.a.signIn('A'.repeat(16))).rejects.toMatchObject({ why: 'unknown' });
    expect(one.s.getSave().settings.name).toBe('Robin'); expect(one.a.getAccount().code).toBeNull();
  });
  it('torn up on one phone, forgotten by the other, and the progress stays', async () => {
    const one = await phone(); one.s.patchSave({ gymDone: true }); await one.a.create();
    const two = await phone(); await two.a.signIn(one.a.getAccount().code!);
    await two.a.remove();
    const again = await phone(one.disk);
    expect(again.a.getAccount().code).toBeNull(); expect(again.s.getSave().gymDone).toBe(true);
  });
});
