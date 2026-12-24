import type { Look, ShadowData } from '../contracts';

export interface Settings {
  master: number; music: number;
  quality: 'auto' | 'low' | 'medium' | 'high';
  haptics: boolean; reducedMotion: boolean;
  belief: 'full' | 'his' | 'off';
  handed: 'right' | 'left';
  name: string;
}
export interface Progress { won: boolean; best?: string; losses: number }
export interface Save {
  v: 1;
  settings: Settings;
  look: Look;
  southpaw: boolean;
  gymDone: boolean;
  card: Record<string, Progress>;
  shadow: ShadowData | null;
}

export const DEFAULT_LOOK: Look = {
  skin: 0.5, mass: 0, height: 0, cut: 0.6, frame: 'm', hair: 'crop', hairTone: 0.05, beard: 0, brow: 0.5, nose: 0.3,
  trunks: { tone: 0.88, trim: 0.05, pattern: 'side' }, gloveTone: 0.12, bootTone: 0.1, tattoo: 'none',
};

const KEY = 'never-saw-it';
const fresh = (): Save => ({
  v: 1,
  settings: {
    master: 0.9, music: 0.6, quality: 'auto', haptics: true,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches, belief: 'full', handed: 'right', name: '',
  },
  look: DEFAULT_LOOK, southpaw: false, gymDone: false, card: {}, shadow: null,
});

function load(): Save {
  const base = fresh();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Save> | null;
    if (!raw || raw.v !== 1) return base;
    return { ...base, ...raw, settings: { ...base.settings, ...raw.settings }, look: { ...base.look, ...raw.look } };
  } catch { return base; }
}

let save = load();
const subs = new Set<() => void>();
export const getSave = (): Save => save;
export function patchSave(p: Partial<Save>): void {
  save = { ...save, ...p };
  // Private mode and full disks throw. The game carries on, it just will not remember.
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* nothing to do */ }
  subs.forEach((f) => f());
}
export const subscribeSave = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
