/**
 * Player accounts. One JSON file per player in a private GitHub repository.
 *
 * An account is a 16-letter licence code and nothing else: no email, no password. The file is named after a hash of the
 * code, so reading the repository does not let anybody in. The code travels only in the Authorization header.
 *
 * ACCOUNTS_REPO   owner/name of the private repository
 * ACCOUNTS_TOKEN  fine-grained token: that one repository, Contents read and write
 * Without both, accounts are closed and the game says nothing about them.
 *
 * Self-contained on purpose: Vercel compiles this file alone, outside the web bundle.
 */
import { createHash, randomBytes } from 'node:crypto';

/** No letter or digit that looks like another one. */
const ALPHABET = 'ACDEFHJKMNPRTUVWXY3479';
const LENGTH = 16;
const MAX_BODY = 16_000;
const GITHUB = 'https://api.github.com';

export interface Stored { v: 1; at: string; save: Synced }
/** The part of a save that belongs to the player, not to the phone. */
export interface Synced {
  name: string; belief: 'full' | 'his' | 'off'; handed: 'right' | 'left';
  look: Record<string, unknown>; southpaw: boolean; gymDone: boolean;
  card: Record<string, { won: boolean; losses: number; best?: string }>;
  shadow: Record<string, unknown> | null;
}

/* ---------- what may be stored: nothing is copied that is not named here ---------- */

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : {});
const num = (x: unknown, lo: number, hi: number, or: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(Math.min(hi, Math.max(lo, x)) * 1000) / 1000 : or);
const one = <T extends string | number>(x: unknown, of: readonly T[]): T => (of.includes(x as T) ? (x as T) : of[0]);
const text = (x: unknown, n: number) => (typeof x === 'string' ? Array.from(x.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}<>&"'`\\]/gu, '').replace(/\s+/gu, ' ')).slice(0, n).join('') : '');
const nums = (x: unknown, n: number) => Array.from({ length: n }, (_, i) => num(Array.isArray(x) ? x[i] : 0, 0, 1000, 0));

function look(x: unknown): Obj {
  const l = obj(x), t = obj(l.trunks);
  return {
    skin: num(l.skin, 0.12, 0.85, 0.5), mass: num(l.mass, -1, 1, 0), height: num(l.height, -1, 1, 0), cut: num(l.cut, 0, 1, 0.6),
    frame: one(l.frame, ['m', 'f']), hair: one(l.hair, ['crop', 'bald', 'flat', 'afro', 'braids', 'mohawk', 'bun', 'slick']), hairTone: num(l.hairTone, 0, 1, 0.05),
    beard: one(l.beard, [0, 1, 2]), brow: num(l.brow, 0, 1, 0.5), nose: num(l.nose, 0, 1, 0.3),
    trunks: { tone: num(t.tone, 0, 1, 0.88), trim: num(t.trim, 0, 1, 0.05), pattern: one(t.pattern, ['side', 'plain', 'band', 'check', 'split']) },
    gloveTone: num(l.gloveTone, 0, 1, 0.12), bootTone: num(l.bootTone, 0, 1, 0.1), tattoo: one(l.tattoo, ['none', 'chest', 'sleeve']),
  };
}
export function clean(x: unknown): Synced {
  const s = obj(x), card: Synced['card'] = {};
  for (const [id, p] of Object.entries(obj(s.card)).filter(([id]) => /^[a-z]{2,16}$/.test(id)).slice(0, 16)) {
    const q = obj(p), best = typeof q.best === 'string' && /^(KO|TKO|DEC|DRAW) [1-9]\d?$/.test(q.best) ? q.best : undefined;
    card[id] = { won: q.won === true, losses: Math.floor(num(q.losses, 0, 99_999, 0)), ...(best && { best }) };
  }
  const d = s.shadow ? obj(s.shadow) : null;
  return {
    name: text(s.name, 16), belief: one(s.belief, ['full', 'his', 'off']), handed: one(s.handed, ['right', 'left']),
    look: look(s.look), southpaw: s.southpaw === true, gymDone: s.gymDone === true, card,
    shadow: d && {
      v: 1, name: text(d.name, 16), look: look(d.look), c2: nums(d.c2, 180), def: nums(d.def, 30),
      feint: num(d.feint, 0, 1, 0), gap: num(d.gap, 0, 600, 60), chain: num(d.chain, 0, 1, 0), fights: Math.floor(num(d.fights, 0, 99_999, 0)),
    },
  };
}

/* ---------- the repository ---------- */

class Closed extends Error {}
const config = () => {
  const repo = process.env.ACCOUNTS_REPO?.trim() ?? '', token = process.env.ACCOUNTS_TOKEN?.trim() ?? '';
  return /^[\w.-]+\/[\w.-]+$/.test(repo) && token ? { repo, token } : null;
};
const fileOf = (code: string) => { const h = createHash('sha256').update(`never-saw-it:${code}`).digest('hex'); return `players/${h.slice(0, 2)}/${h}.json`; };

async function github(method: string, path: string, body?: Obj): Promise<{ status: number; data: Obj }> {
  const c = config();
  if (!c) throw new Closed();
  const r = await fetch(`${GITHUB}/repos/${c.repo}/contents/${path}`, {
    method, signal: AbortSignal.timeout(8000), body: body && JSON.stringify(body),
    headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'never-saw-it', 'Content-Type': 'application/json' },
  });
  return { status: r.status, data: obj(await r.json().catch(() => null)) };
}
async function read(path: string): Promise<{ save: Synced; rev: string } | null> {
  const r = await github('GET', path);
  if (r.status === 404) return null;
  if (r.status !== 200) throw new Error(`read ${r.status}`);
  const file = JSON.parse(Buffer.from(String(r.data.content ?? ''), 'base64').toString('utf8')) as Stored;
  return { save: clean(file.save), rev: String(r.data.sha) };
}
/** Two players saving in the same second race for the branch and GitHub turns one away with 409. That one just goes again. */
async function commit(method: 'PUT' | 'DELETE', path: string, body: Obj, rev?: string): Promise<{ ok: true; rev: string } | { ok: false }> {
  for (let i = 0; ; i++) {
    const r = await github(method, path, { ...body, ...(rev && { sha: rev }) });
    if (r.status === 200 || r.status === 201) return { ok: true, rev: String(obj(r.data.content).sha ?? '') };
    if (r.status !== 409 && r.status !== 422) throw new Error(`${method} ${r.status}`);
    // Somebody else's commit, or a newer save of this very player?
    if ((await read(path))?.rev !== rev) return { ok: false };
    if (i === 4) throw new Error('busy');
    await new Promise((ok) => setTimeout(ok, 120 * 2 ** i * (0.5 + Math.random())));
  }
}
const pack = (save: Synced): string => Buffer.from(JSON.stringify({ v: 1, at: new Date().toISOString().slice(0, 10), save } satisfies Stored)).toString('base64');

/* ---------- the door ---------- */

/** The Android app calls from its own origin. */
const APP = /^(https?:\/\/tauri\.localhost|tauri:\/\/localhost)$/;
function reply(req: Request, status: number, body?: Obj): Response {
  const h = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' }), o = req.headers.get('origin');
  if (o && APP.test(o)) {
    h.set('Access-Control-Allow-Origin', o);
    h.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE');
    h.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    h.set('Access-Control-Max-Age', '86400');
  }
  return body ? Response.json(body, { status, headers: h }) : new Response(null, { status, headers: h });
}
const codeOf = (req: Request): string | null => {
  const c = /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1] ?? '';
  return c.length === LENGTH && [...c].every((x) => ALPHABET.includes(x)) ? c : null;
};
export function newCode(): string {
  let s = '';
  // 242 = 11 * 22: bytes past it would favour the first letters.
  while (s.length < LENGTH) for (const b of randomBytes(LENGTH)) if (b < 242 && s.length < LENGTH) s += ALPHABET[b % ALPHABET.length];
  return s;
}
/** A speed bump, not a wall: it lives as long as this instance does. Addresses are never written down. */
const seen = new Map<string, { n: number; until: number }>();
function tooMany(req: Request, what: string, max: number, seconds: number): boolean {
  const key = `${what} ${req.headers.get('x-real-ip') ?? '?'}`, now = Date.now();
  if (seen.size > 5000) for (const [k, v] of seen) if (v.until < now) seen.delete(k);
  let e = seen.get(key);
  if (!e || e.until < now) seen.set(key, (e = { n: 0, until: now + seconds * 1000 }));
  return ++e.n > max;
}
async function bodyOf(req: Request): Promise<Obj | null> {
  const t = await req.text();
  if (t.length > MAX_BODY) return null;
  try { const x: unknown = JSON.parse(t); return x && typeof x === 'object' ? obj(x) : null; } catch { return null; }
}
const guard = (f: (req: Request) => Promise<Response>) => async (req: Request): Promise<Response> => {
  try { return await f(req); } catch (e) {
    if (e instanceof Closed) return reply(req, 503, { error: 'closed' });
    console.error('account', e instanceof Error ? e.message : 'failed');
    return reply(req, 502, { error: 'storage' });
  }
};

export const OPTIONS = (req: Request): Response => reply(req, 204);

/** Without a code: is the office open? With one: the save. */
export const GET = guard(async (req) => {
  if (!req.headers.has('authorization')) return reply(req, 200, { open: config() !== null });
  if (tooMany(req, 'read', 60, 60)) return reply(req, 429, { error: 'slow' });
  const code = codeOf(req), got = code && (await read(fileOf(code)));
  return got ? reply(req, 200, got) : reply(req, 404, { error: 'unknown' });
});

/** A new account. */
export const POST = guard(async (req) => {
  if (tooMany(req, 'new', 5, 600)) return reply(req, 429, { error: 'slow' });
  const b = await bodyOf(req);
  if (!b) return reply(req, 400, { error: 'bad' });
  const code = newCode(), save = clean(b.save), r = await commit('PUT', fileOf(code), { message: 'New licence', content: pack(save) });
  return r.ok ? reply(req, 201, { code, rev: r.rev, save }) : reply(req, 502, { error: 'storage' });
});

/** Save. `rev` is the version this save was made from. 409 brings the newer one back so the game can merge the two. */
export const PUT = guard(async (req) => {
  if (tooMany(req, 'save', 30, 60)) return reply(req, 429, { error: 'slow' });
  const code = codeOf(req), b = await bodyOf(req);
  if (!code) return reply(req, 404, { error: 'unknown' });
  if (!b || typeof b.rev !== 'string' || !/^[0-9a-f]{40,64}$/.test(b.rev)) return reply(req, 400, { error: 'bad' });
  const path = fileOf(code), r = await commit('PUT', path, { message: 'Fight night', content: pack(clean(b.save)) }, b.rev);
  if (r.ok) return reply(req, 200, { rev: r.rev });
  const now = await read(path);
  return now ? reply(req, 409, now) : reply(req, 404, { error: 'unknown' });
});

export const DELETE = guard(async (req) => {
  if (tooMany(req, 'save', 30, 60)) return reply(req, 429, { error: 'slow' });
  const code = codeOf(req), path = code && fileOf(code);
  for (let i = 0; path && i < 3; i++) {
    const got = await read(path);
    if (!got) break;
    if ((await commit('DELETE', path, { message: 'Licence handed back' }, got.rev)).ok) return reply(req, 200, { gone: true });
  }
  return reply(req, 404, { error: 'unknown' });
});
