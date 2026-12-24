import type { Look, NetProfile } from '../contracts';

/** Everything here comes from a stranger's machine. Rebuild it field by field; never pass theirs through. */

const HAIR = ['bald', 'crop', 'flat', 'afro', 'braids', 'mohawk', 'bun', 'slick'] as const;
const PATTERN = ['plain', 'side', 'band', 'check', 'split'] as const;
const TATTOO = ['none', 'chest', 'sleeve'] as const;

const obj = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown, lo: number, hi: number, dflt: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt;
const pick = <T extends string>(v: unknown, of: readonly T[], dflt: T): T => (of.includes(v as T) ? (v as T) : dflt);

/** Control characters, bidi overrides and zero-width marks have no business on a fight poster. */
const JUNK = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}\u2028\u2029]/gu;

export function cleanName(v: unknown): string {
  if (typeof v !== 'string') return 'Nobody';
  const s = v.slice(0, 200).normalize('NFC').replace(JUNK, '').replace(/\p{M}{3,}/gu, '').replace(/\s+/gu, ' ').trim();
  let out = '';
  // Whole code points, but 16 counted the way .length counts, so layouts can trust it.
  for (const ch of s) { if (out.length + ch.length > 16) break; out += ch; }
  return out.trim() || 'Nobody';
}

export function cleanLook(v: unknown): Look {
  const l = obj(v), t = obj(l.trunks);
  return {
    skin: num(l.skin, 0.12, 0.85, 0.45), mass: num(l.mass, -1, 1, 0), height: num(l.height, -1, 1, 0), cut: num(l.cut, 0, 1, 0.5),
    frame: pick(l.frame, ['m', 'f'] as const, 'm'),
    hair: pick(l.hair, HAIR, 'crop'), hairTone: num(l.hairTone, 0, 1, 0.1),
    beard: l.beard === 1 || l.beard === 2 ? l.beard : 0,
    brow: num(l.brow, 0, 1, 0.5), nose: num(l.nose, 0, 1, 0.3),
    trunks: { tone: num(t.tone, 0, 1, 0.9), trim: num(t.trim, 0, 1, 0.1), pattern: pick(t.pattern, PATTERN, 'plain') },
    gloveTone: num(l.gloveTone, 0, 1, 0.15), bootTone: num(l.bootTone, 0, 1, 0.1),
    tattoo: pick(l.tattoo, TATTOO, 'none'),
  };
}

export const cleanProfile = (v: unknown): NetProfile => {
  const p = obj(v);
  return { name: cleanName(p.name), look: cleanLook(p.look), southpaw: p.southpaw === true };
};
