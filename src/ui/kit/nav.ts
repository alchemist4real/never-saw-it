import { useEffect, type RefObject } from 'react';

import { isTurned } from '../../app/orient';

type Dir = 'left' | 'right' | 'up' | 'down';
const KEYS: Record<string, Dir> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
const SEL = 'button:not(:disabled), input:not(:disabled), a[href], [tabindex="0"]';

/** Was the last thing they touched a key or a stick? Then the next screen opens with something in focus. */
let handsOnKeys = false;
if (typeof window !== 'undefined') {
  addEventListener('keydown', (e) => { if (!e.metaKey && !e.ctrlKey) handsOnKeys = true; }, true);
  addEventListener('pointerdown', () => { handsOnKeys = false; }, true);
}

export type Sfx = 'tick' | 'back' | 'type' | 'press' | 'stamp';
/** Screens do not know about audio. They dispatch, the shell listens on any ancestor for `nsi:sfx`. */
export const sfx = (el: EventTarget | null, name: Sfx) => el?.dispatchEvent(new CustomEvent<Sfx>('nsi:sfx', { detail: name, bubbles: true }));

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(SEL)].filter((e) => !e.closest('[inert]') && (e.checkVisibility?.() ?? e.offsetParent !== null));
}

/** On a phone held upright the stage lies on its side: rects come back in viewport axes, people think in stage axes. */
function rect(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  return isTurned() ? { left: r.top, right: r.bottom, top: innerWidth - r.right, bottom: innerWidth - r.left } : r;
}

/** Nearest neighbour by live geometry: edges decide direction, overlap beats distance. */
function next(from: HTMLElement, all: HTMLElement[], dir: Dir): HTMLElement | null {
  const a = rect(from), tol = 6;
  const horiz = dir === 'left' || dir === 'right';
  let best: HTMLElement | null = null, score = Infinity;
  for (const el of all) {
    if (el === from) continue;
    const b = rect(el);
    const gap = dir === 'right' ? b.left - a.right : dir === 'left' ? a.left - b.right : dir === 'down' ? b.top - a.bottom : a.top - b.bottom;
    if (gap < -tol) continue;
    const overlap = horiz ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) : Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const off = horiz ? Math.abs((a.top + a.bottom - b.top - b.bottom) / 2) : Math.abs((a.left + a.right - b.left - b.right) / 2);
    const s = overlap > 0 ? gap + off * 0.01 : 5000 + gap + off * 2;
    if (s < score) { score = s; best = el; }
  }
  return best;
}

const primary = (root: HTMLElement): HTMLElement | null =>
  root.querySelector<HTMLElement>('[data-primary]:not(:disabled)') ?? focusables(root)[0] ?? null;

function move(root: HTMLElement, dir: Dir): boolean {
  const cur = document.activeElement as HTMLElement | null;
  const inside = !!cur && cur !== root && root.contains(cur);
  // A focused reading pane (the newspaper) scrolls until it runs out, then lets go.
  if (inside && cur.matches('[data-scroll]') && (dir === 'up' || dir === 'down')) {
    const room = dir === 'up' ? cur.scrollTop > 1 : cur.scrollTop + cur.clientHeight < cur.scrollHeight - 1;
    if (room) { cur.scrollBy({ top: (dir === 'up' ? -0.4 : 0.4) * cur.clientHeight, behavior: 'smooth' }); return true; }
  }
  const to = inside ? next(cur, focusables(root), dir) : primary(root);
  if (!to) return false;
  to.focus({ preventScroll: true });
  to.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  sfx(to, 'tick');
  return true;
}

/** Arrow keys, Escape and gamepad for a whole screen. A/start presses, B goes back, d-pad and stick move. */
export function useNav(ref: RefObject<HTMLElement | null>, onBack?: () => void, onAny?: () => void): void {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (!root.contains(document.activeElement)) ((handsOnKeys && primary(root)) || root).focus({ preventScroll: true });

    const back = () => { if (onBack) { sfx(root, 'back'); onBack(); } };
    // Only the newest screen listens: Settings can sit on top of Pause.
    const top = () => { const all = document.querySelectorAll('.nsi'); return all[all.length - 1] === root; };
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !top()) return;
      onAny?.();
      // The shell has its own Escape. A screen that knows where "back" goes answers first and alone.
      if (e.key === 'Escape') { if (onBack) { e.preventDefault(); e.stopImmediatePropagation(); back(); } return; }
      const t = e.composedPath()[0] as HTMLElement;
      if (e.key === 'Enter' && (t === root || t === document.body)) { e.preventDefault(); primary(root)?.click(); return; }
      const dir = KEYS[e.key];
      if (!dir) return;
      // Sliders and text fields keep left and right.
      if (t.matches?.('input') && (dir === 'left' || dir === 'right')) return;
      if (move(root, dir)) e.preventDefault();
    };
    window.addEventListener('keydown', key, true);

    let raf = 0, held = '', since = 0;
    // Buttons already down when the screen opens belong to the screen before it.
    let armed = false;
    const poll = (now: number) => {
      raf = requestAnimationFrame(poll);
      const p = navigator.getGamepads?.().find((g) => g?.connected);
      if (!p || !top()) return;
      const b = (i: number) => p.buttons[i]?.pressed, x = p.axes[0] ?? 0, y = p.axes[1] ?? 0;
      const is = b(0) || b(9) ? 'go' : b(1) ? 'back' : b(12) || y < -0.6 ? 'up' : b(13) || y > 0.6 ? 'down' : b(14) || x < -0.6 ? 'left' : b(15) || x > 0.6 ? 'right' : '';
      if (!armed) { armed = is === ''; return; }
      const repeat = is === held && is !== '' && is !== 'go' && is !== 'back' && now - since > 380;
      if (is === held && !repeat) return;
      since = repeat ? now - 260 : now;
      held = is;
      if (!is) return;
      handsOnKeys = true; onAny?.();
      const cur = document.activeElement as HTMLElement | null;
      if (is === 'back') back();
      else if (is === 'go') (cur && cur !== root && root.contains(cur) ? cur : primary(root))?.click();
      else if (cur instanceof HTMLInputElement && cur.type === 'range' && (is === 'left' || is === 'right')) {
        // React listens to the native setter, stepUp goes through it.
        if (is === 'left') cur.stepDown(); else cur.stepUp();
        cur.dispatchEvent(new Event('input', { bubbles: true }));
      } else move(root, is as Dir);
    };
    const start = () => { if (!raf) raf = requestAnimationFrame(poll); };
    if (navigator.getGamepads?.().some(Boolean)) start();
    addEventListener('gamepadconnected', start);
    return () => { window.removeEventListener('keydown', key, true); removeEventListener('gamepadconnected', start); cancelAnimationFrame(raf); };
  }, [ref, onBack, onAny]);
}
