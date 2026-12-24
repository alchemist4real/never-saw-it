/** Sharing. Android WebView has no navigator.share, so the app exposes its own share sheet (NativeBridge.kt). */

interface NativeBridge {
  share(json: string): boolean;
  setFighting(on: boolean): void;
}

declare global {
  interface Window {
    NeverSawItNative?: NativeBridge;
    __nsiBack?: () => boolean;
  }
}

/** What happened, so the button can say so. */
export type ShareResult = 'shared' | 'downloaded' | 'copied' | 'cancelled' | 'failed';

const TITLE = 'Never Saw It';

const bridge = (): NativeBridge | undefined =>
  typeof window === 'undefined' ? undefined : window.NeverSawItNative;

/** True inside the installed app (Android or a desktop Tauri build). */
export function isNative(): boolean {
  return typeof window !== 'undefined' && (!!window.NeverSawItNative || '__TAURI_INTERNALS__' in window);
}

/** Share the front page. Call from a click. On the web without a share sheet: downloads the picture. */
export async function shareImage(blob: Blob, text: string, url?: string): Promise<ShareResult> {
  const native = bridge();
  if (native) {
    try {
      const imageBase64 = await toBase64(blob);
      return native.share(JSON.stringify({ title: TITLE, text, url, imageBase64 })) ? 'shared' : 'failed';
    } catch {
      return 'failed';
    }
  }
  const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/webp' ? 'webp' : 'png';
  const file = new File([blob], `never-saw-it.${ext}`, { type: blob.type || 'image/png' });
  // Some targets drop `url` when files are present, so the link travels in the text.
  const data: ShareData = { files: [file], title: TITLE, text: url ? `${text}\n${url}` : text };
  if (navigator.canShare?.(data)) {
    const r = await webShare(data);
    if (r) return r;
  }
  return download(file);
}

/** Share a line and a link (challenge, room code). On the web without a share sheet: copies it. */
export async function shareText(text: string, url?: string): Promise<ShareResult> {
  const native = bridge();
  if (native) return native.share(JSON.stringify({ title: TITLE, text, url })) ? 'shared' : 'failed';
  // Desktop share sheets are worse than a clipboard for pasting a link to a friend.
  if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
    const r = await webShare(url ? { title: TITLE, text, url } : { title: TITLE, text });
    if (r) return r;
  }
  return (await copyText(url ? `${text}\n${url}` : text)) ? 'copied' : 'failed';
}

export async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    // Clipboard API refused (no focus, old WebView): the selection route still works inside a gesture.
    const area = document.createElement('textarea');
    area.value = value;
    area.readOnly = true;
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

/**
 * Tell the app a fight is on: swipes from the screen edge stay ours instead of becoming Android's back gesture.
 * No-op on the web.
 */
export function setFighting(on: boolean): void {
  bridge()?.setFighting(on);
}

/**
 * Android back button. Return true if you handled it (paused, closed a sheet). Otherwise the page's history
 * goes back (popstate), and with no history left the app steps into the background without being killed.
 */
export function onBackButton(handler: () => boolean): () => void {
  window.__nsiBack = handler;
  return () => {
    if (window.__nsiBack === handler) delete window.__nsiBack;
  };
}

/** null means "could not, try the fallback". */
async function webShare(data: ShareData): Promise<ShareResult | null> {
  try {
    await navigator.share(data);
    return 'shared';
  } catch (e) {
    return e instanceof DOMException && e.name === 'AbortError' ? 'cancelled' : null;
  }
}

function download(file: File): ShareResult {
  const href = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = href;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30_000);
  return 'downloaded';
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = reader.result as string;
      resolve(s.slice(s.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}
