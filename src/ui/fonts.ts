import wood from '@fontsource/league-gothic/files/league-gothic-latin-400-normal.woff2?url';
import text from '@fontsource/old-standard-tt/files/old-standard-tt-latin-400-normal.woff2?url';
import './theme.css';

export const WOOD = "'League Gothic', 'Impact', sans-serif";
export const TEXT = "'Old Standard TT', 'Georgia', serif";

const preload = (href: string) => {
  if (document.querySelector(`link[href="${href}"]`)) return;
  const l = document.createElement('link');
  Object.assign(l, { rel: 'preload', as: 'font', type: 'font/woff2', crossOrigin: 'anonymous', href });
  document.head.append(l);
};

/** Call once from the entry. Only the wood type and the roman are needed for first paint: 34 KB. */
export function preloadFonts(): void { preload(wood); preload(text); }

/** False until the real faces are in. Anything measured before then must not be remembered. */
export const type = { ready: false };

let all: Promise<void> | null = null;
/** Every face the front page needs, resolved. Never rejects: a missing face falls back, it does not stop the press. */
export function loadFonts(): Promise<void> {
  return (all ??= Promise.all(["400 40px 'League Gothic'", "400 40px 'Old Standard TT'", "italic 400 40px 'Old Standard TT'", "700 40px 'Old Standard TT'"]
    .map((f) => document.fonts.load(f, 'Ag 0').catch(() => []))).then(() => { type.ready = true; }));
}
