/**
 * The game is landscape, always. A phone held upright (or with rotation locked, or inside an
 * in-app browser that never rotates) gets the whole stage turned a quarter clockwise by CSS instead
 * of a "please rotate" wall. Anything that reads pointer coordinates must go through toStage().
 */
let turned = false;
let w = 1, h = 1;
const subs = new Set<() => void>();

function measure(): void {
  const W = innerWidth, H = innerHeight;
  turned = matchMedia('(pointer: coarse)').matches && H > W;
  w = turned ? H : W; h = turned ? W : H;
  const el = document.getElementById('stage')!;
  el.style.width = `${w}px`; el.style.height = `${h}px`;
  el.style.transform = turned ? `translateX(${W}px) rotate(90deg)` : 'none';
  document.documentElement.classList.toggle('turned', turned);
  subs.forEach((f) => f());
}

export function initOrientation(): void {
  measure();
  addEventListener('resize', measure);
  addEventListener('orientationchange', () => setTimeout(measure, 60));
}
export const isTurned = () => turned;
export const stageSize = () => ({ w, h });
/** Viewport (clientX, clientY) to stage coordinates, where x runs along the long edge. */
export const toStage = (cx: number, cy: number): { x: number; y: number } => (turned ? { x: cy, y: innerWidth - cx } : { x: cx, y: cy });
export const onStageResize = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** On the mobile web, go full screen and ask for real landscape. Must run inside a gesture. Refusal is fine. */
export async function goLandscape(): Promise<void> {
  if (!matchMedia('(pointer: coarse)').matches || /tauri/.test(location.origin)) return;
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await (screen.orientation as ScreenOrientation & { lock?(o: string): Promise<void> }).lock?.('landscape');
  } catch { /* iOS and in-app browsers: the CSS turn covers it */ }
}
