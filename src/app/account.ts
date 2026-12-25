/** The player's licence: one code that carries the record, the boxer and the shadow from phone to phone. See api/account.ts. */
import type { Look, ShadowData } from '../contracts';
import { isNative } from '../native/share';
import { site } from './links';
import { getSave, patchSave, subscribeSave, type Progress, type Save, type Settings } from './store';

export const CODE_LETTERS = 'ACDEFHJKMNPRTUVWXY3479';
export const CODE_LENGTH = 16;
/** Accepts what people type and paste: dashes, spaces, small letters. */
export const cleanCode = (s: string): string => [...s.toUpperCase()].filter((c) => CODE_LETTERS.includes(c)).join('').slice(0, CODE_LENGTH);
export const showCode = (c: string): string => c.match(/.{1,4}/g)?.join('-') ?? '';

export interface Synced {
  name: string; belief: Settings['belief']; handed: Settings['handed'];
  look: Look; southpaw: boolean; gymDone: boolean; card: Record<string, Progress>; shadow: ShadowData | null;
}
export const pick = (s: Save): Synced => ({
  name: s.settings.name, belief: s.settings.belief, handed: s.settings.handed,
  look: s.look, southpaw: s.southpaw, gymDone: s.gymDone, card: s.card, shadow: s.shadow,
});

/** Nothing won is ever lost. Taste (name, boxer, hands) follows whoever is `boss`; the record is the best of both. */
export function merge(boss: Synced, two: Synced): Synced {
  const card: Record<string, Progress> = {};
  for (const id of new Set([...Object.keys(boss.card), ...Object.keys(two.card)])) {
    const a = boss.card[id], b = two.card[id];
    const best = (a?.won ? a.best : undefined) ?? (b?.won ? b.best : undefined);
    card[id] = { won: !!(a?.won || b?.won), losses: Math.max(a?.losses ?? 0, b?.losses ?? 0), ...(best && { best }) };
  }
  return { ...boss, gymDone: boss.gymDone || two.gymDone, card, shadow: (two.shadow?.fights ?? 0) > (boss.shadow?.fights ?? 0) ? two.shadow : boss.shadow };
}

/* ---------- what this phone knows ---------- */

export type Sync = 'idle' | 'busy' | 'saved' | 'offline';
export interface Account { code: string | null; open: boolean; sync: Sync }
interface Kept { code: string; rev: string; dirty: boolean }

const KEY = 'never-saw-it-licence';
const load = (): Kept | null => {
  try { const k = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Kept | null; return k && cleanCode(k.code).length === CODE_LENGTH ? k : null; } catch { return null; }
};
let kept = load();
let state: Account = { code: kept?.code ?? null, open: false, sync: 'idle' };
const subs = new Set<() => void>();
export const getAccount = (): Account => state;
export const subscribeAccount = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
function set(p: Partial<Account>): void { state = { ...state, ...p }; subs.forEach((f) => f()); }
function keep(k: Kept | null): void {
  kept = k;
  try { if (k) localStorage.setItem(KEY, JSON.stringify(k)); else localStorage.removeItem(KEY); } catch { /* it lasts as long as the tab */ }
  if (state.code !== (k?.code ?? null)) set({ code: k?.code ?? null });
}

export type Trouble = 'unknown' | 'slow' | 'offline';
export class AccountError extends Error { constructor(readonly why: Trouble) { super(why); } }

interface Answer { status: number; data: { open?: boolean; code?: string; rev?: string; save?: Synced } }
async function call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', code?: string, body?: unknown, keepalive = false): Promise<Answer> {
  let r: Response;
  try {
    r = await fetch(`${isNative() ? site() : ''}/api/account`, {
      method, keepalive, signal: AbortSignal.timeout(20_000), body: body === undefined ? undefined : JSON.stringify(body),
      headers: { ...(code && { Authorization: `Bearer ${code}` }), ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    });
  } catch { throw new AccountError('offline'); }
  const data = (await r.json().catch(() => null)) as Answer['data'] | null;
  if (r.status === 429) throw new AccountError('slow');
  if (!data || (r.status >= 400 && r.status !== 404 && r.status !== 409)) throw new AccountError('offline');
  return { status: r.status, data };
}

/* ---------- in and out ---------- */

/** Put a merged save on this phone without mistaking it for something the player just did. */
let quiet = false;
function wear(s: Synced): void {
  quiet = true;
  const now = getSave();
  patchSave({
    settings: { ...now.settings, name: s.name, belief: s.belief, handed: s.handed },
    look: { ...now.look, ...s.look }, southpaw: s.southpaw, gymDone: s.gymDone, card: s.card, shadow: s.shadow,
  });
  quiet = false; last = JSON.stringify(pick(getSave()));
}

export async function isOpen(): Promise<boolean> {
  if (!state.open) { const open = await call('GET').then((r) => r.data.open === true, () => false); if (open) set({ open }); }
  return state.open;
}
export async function create(): Promise<void> {
  const r = await call('POST', undefined, { save: pick(getSave()) });
  if (!r.data.code || !r.data.rev) throw new AccountError('offline');
  keep({ code: r.data.code, rev: r.data.rev, dirty: false });
  set({ sync: 'saved' });
}
export async function signIn(typed: string): Promise<void> {
  const code = cleanCode(typed);
  const r = code.length === CODE_LENGTH ? await call('GET', code) : null;
  if (!r || r.status !== 200 || !r.data.save || !r.data.rev) throw new AccountError('unknown');
  // The licence says who you are. What you won on this phone before signing in still counts.
  wear(merge(r.data.save, pick(getSave())));
  keep({ code, rev: r.data.rev, dirty: true });
  await push();
}
/** This phone forgets the code. The licence, and the progress on this phone, stay. */
export function signOut(): void { clearTimeout(timer); keep(null); set({ sync: 'idle' }); }
export async function remove(): Promise<void> {
  if (kept) await call('DELETE', kept.code);
  signOut();
}

/* ---------- keeping up ---------- */

let timer: ReturnType<typeof setTimeout> | undefined, running: Promise<void> | null = null, last = '';
export function push(leaving = false): Promise<void> {
  return (running ??= send(leaving).finally(() => { running = null; }));
}
async function send(leaving: boolean): Promise<void> {
  clearTimeout(timer);
  set({ sync: 'busy' });
  try {
    for (let i = 0; kept?.dirty && i < 4; i++) {
      const { code, rev } = kept, sent = pick(getSave()), mark = JSON.stringify(sent);
      const r = await call('PUT', code, { rev, save: sent }, leaving);
      if (kept?.code !== code) return;
      if (r.status === 404) { signOut(); return; }
      if (r.status === 409 && r.data.save) { wear(merge(pick(getSave()), r.data.save)); keep({ code, rev: r.data.rev!, dirty: true }); continue; }
      keep({ code, rev: r.data.rev!, dirty: JSON.stringify(pick(getSave())) !== mark });
    }
    set({ sync: 'saved' });
  } catch { set({ sync: 'offline' }); soon(60_000); }
}
const soon = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => { if (kept?.dirty) void push(); }, ms); };

let started = false;
/** Fetch what the other phone did, then send up what happens here: a while after each change, and on the way out. */
export async function start(): Promise<void> {
  if (started) return;
  started = true;
  last = JSON.stringify(pick(getSave()));
  subscribeSave(() => {
    if (quiet || !kept) return;
    const now = JSON.stringify(pick(getSave()));
    if (now === last) return;
    last = now; keep({ ...kept, dirty: true }); soon(8000);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && kept?.dirty) void push(true); });
  addEventListener('online', () => { if (kept?.dirty) void push(); });
  if (!kept) return;
  const { code } = kept;
  try {
    const r = await call('GET', code);
    if (kept?.code !== code) return;
    if (r.status === 404) { signOut(); return; }
    if (!r.data.save || !r.data.rev) return;
    const mine = pick(getSave()), dirty = kept.dirty;
    wear(dirty ? merge(mine, r.data.save) : merge(r.data.save, mine));
    keep({ code, rev: r.data.rev, dirty });
    if (dirty) await push(); else set({ sync: 'saved' });
  } catch { set({ sync: 'offline' }); if (kept?.dirty) soon(60_000); }
}
