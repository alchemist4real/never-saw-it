import type { CreateInput } from '../contracts';
import { onStageResize, stageSize, toStage } from '../app/orient';
import { getSave, subscribeSave } from '../app/store';
import { IN, type InputMask } from '../sim';
import { Edges } from './edges';
import { Pads } from './gamepad';
import { Gestures } from './gestures';
import { setHaptics } from './haptics';
import { hands, type Device } from './hub';
import { KEYS } from './keys';

export { buzz, buzzEvents, setHaptics, type Buzz } from './haptics';
export { hands } from './hub';

/** Touches that begin this close to the edge of the glass (the real one, however the page is turned) belong to the system or the palm. */
const EDGE = 10;
const UI = 'button,a,input,select,textarea,[role="button"],[data-ui]';
const isUi = (e: Event) => e.target instanceof Element && e.target.closest(UI) !== null;

export const createInput: CreateInput = (surface) => {
  const edges = new Edges(), pads = new Pads();
  const off = new AbortController();
  const signal = off.signal;
  let on = true;
  let handed = getSave().settings.handed;

  const use = (d: Device) => { hands.device = d; };
  const fingers = new Gestures({
    fire(bit, _role, x0, y0, x, y) {
      edges.push(bit, performance.now());
      hands.echo({ bit, x0, y0, x, y });
    },
    guard(v) { edges.guard('touch', v); },
  });
  const held = new Set<string>();
  const drop = () => { held.clear(); fingers.clear(); edges.clear(); };

  const settings = () => {
    const s = getSave().settings;
    setHaptics(s.haptics);
    if (s.handed !== handed) { handed = s.handed; drop(); }
  };
  settings();
  const unsub = subscribeSave(settings);
  // Turning the phone moves every coordinate under the thumbs.
  const unturn = onStageResize(drop);

  /* ---- touch, pen, mouse ---- */
  const css = surface.style;
  css.touchAction = 'none'; css.userSelect = 'none'; css.webkitUserSelect = 'none';
  css.setProperty('-webkit-touch-callout', 'none');
  css.setProperty('-webkit-tap-highlight-color', 'transparent');

  surface.addEventListener('pointerdown', (e) => {
    if (!on || isUi(e) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const mouse = e.pointerType === 'mouse';
    if (!mouse) {
      if (e.clientX < EDGE || e.clientX > innerWidth - EDGE || e.clientY > innerHeight - EDGE) return;
      use('touch');
    }
    // From here on everything is in stage space: x runs along the long edge even when CSS has turned the page.
    const p = toStage(e.clientX, e.clientY), rightHalf = p.x > stageSize().w / 2;
    fingers.down(e.pointerId, rightHalf === (handed === 'right') ? 'punch' : 'guard', p.x, p.y, e.timeStamp, mouse ? 0 : rightHalf ? 1 : -1);
    // Keep the finger even if something appears under it mid-swipe.
    try { surface.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
  }, { signal });

  surface.addEventListener('pointermove', (e) => {
    if (!on || fingers.active === 0) return;
    // Everything the digitiser saw since the last frame: a flick there and back can fit inside one.
    const all = e.getCoalescedEvents?.() ?? [];
    for (const c of all.length > 1 ? all : [e]) {
      const p = toStage(c.clientX, c.clientY);
      fingers.move(e.pointerId, p.x, p.y, c.timeStamp);
    }
  }, { signal, passive: true });
  surface.addEventListener('pointerup', (e) => { const p = toStage(e.clientX, e.clientY); fingers.up(e.pointerId, p.x, p.y, e.timeStamp); }, { signal });
  surface.addEventListener('pointercancel', (e) => { fingers.cancel(e.pointerId); }, { signal });

  // touch-action covers scroll and zoom. These cover the rest: long-press menus, iOS edge swipes,
  // ghost clicks, and Chrome holding back small moves until it knows the page does not care.
  const swallow = (e: Event) => { if (on && !isUi(e) && e.cancelable) e.preventDefault(); };
  surface.addEventListener('touchstart', swallow, { signal, passive: false });
  surface.addEventListener('touchmove', swallow, { signal, passive: false });
  surface.addEventListener('contextmenu', swallow, { signal });
  surface.addEventListener('dragstart', swallow, { signal });
  document.addEventListener('gesturestart', swallow, { signal, passive: false });

  /* ---- keyboard ---- */
  addEventListener('keydown', (e) => {
    const m = KEYS[e.code];
    if (!on || !m || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    // Enter and Space belong to a focused button.
    if ((m === IN.READY || m === IN.GUARD) && isUi(e)) return;
    e.preventDefault();
    if (e.repeat || held.has(e.code)) return;
    held.add(e.code);
    use('keyboard');
    if (m === IN.GUARD) edges.guard(e.code, true);
    else edges.push(m, performance.now());
  }, { signal });
  addEventListener('keyup', (e) => {
    held.delete(e.code);
    if (KEYS[e.code] === IN.GUARD) edges.guard(e.code, false);
  }, { signal });

  /* ---- gone ---- */
  addEventListener('blur', drop, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) drop(); }, { signal });

  /* ---- gamepad ---- */
  let padSeen = typeof navigator.getGamepads === 'function' && Array.from(navigator.getGamepads()).some(Boolean);
  addEventListener('gamepadconnected', () => { padSeen = true; }, { signal });

  return {
    sample(): InputMask {
      if (!on) return 0;
      const now = performance.now();
      if (fingers.active) fingers.tick(now);
      if (padSeen) {
        const m = pads.poll(now);
        if (m) edges.push(m, now);
        if (m || pads.guard) use('gamepad');
        edges.guard('pad', pads.guard);
      }
      return edges.take(now);
    },
    press(mask) { edges.inject(mask); },
    get lastDevice() { return hands.device; },
    setEnabled(v) { if (v !== on) { on = v; drop(); } },
    dispose() { off.abort(); unsub(); unturn(); drop(); },
  };
};
