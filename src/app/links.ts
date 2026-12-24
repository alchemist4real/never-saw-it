/** Links must point at the public site even when made inside the Android app. */
const PUBLIC = 'https://never-saw-it.vercel.app';
export const site = (): string => {
  const o = location.origin;
  return /tauri|localhost|127\.0\.0\.1/.test(o) ? PUBLIC : o;
};
export const shadowLink = (code: string) => `${site()}/#s=${code}`;
export const roomLink = (code: string) => `${site()}/#r=${code}`;

export function readLink(): { shadow?: string; room?: string } {
  const h = location.hash.slice(1);
  if (h.startsWith('s=')) return { shadow: h.slice(2) };
  if (h.startsWith('r=')) return { room: h.slice(2, 12).toUpperCase() };
  return {};
}
export const clearLink = () => { if (location.hash) history.replaceState(history.state, '', location.pathname + location.search); };
