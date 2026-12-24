import { W_IT, W_NEVER, W_SAW } from './glyphs';

/**
 * The wordmark. Two lines of wood type, and a black glove on a black ground: you only know it is there
 * because of the letters it hides. Shared by the title (SVG) and the front page (canvas).
 */
const GAP = 130, WORD_GAP = 330;
export const MARK_W = W_NEVER.w;
const LINE2 = 1470 + GAP, K = MARK_W / (W_SAW.w + WORD_GAP + W_IT.w);
export const MARK_H = LINE2 + 1470;

export interface Placed { d: string; t: [number, number, number, number, number, number] }
export const LETTERS: readonly Placed[] = [
  { d: W_NEVER.d, t: [1, 0, 0, 1, -W_NEVER.x, 0] },
  { d: W_SAW.d, t: [K, 0, 0, 1, -W_SAW.x * K, LINE2] },
  { d: W_IT.d, t: [K, 0, 0, 1, (W_SAW.w + WORD_GAP - W_IT.x) * K, LINE2] },
];

/** Glove in its own units, knuckles at the origin, travelling left. */
export const GLOVE = 'M668-186C600-262 452-316 306-306C112-292-8-176 0-4C6 122 84 212 214 226C250 230 282 226 304 216L318 180C286 262 356 344 470 338C580 332 640 262 676 196L686 196L686-186Z';
export const CUFF = 'M712-196L930-232C944-90 944 90 930 240L712 202Z';
export const ARM = 'M958-170L3000-260L3000 270L958 176Z';
export const CREASE = 'M318 180C330 112 400 78 470 92C540 104 584 140 606 178';
export const GLOVE_AT = { x: 1880, y: 2345, s: 1.55, r: -12 };

export function drawMark(x: CanvasRenderingContext2D, left: number, top: number, width: number, ink: string): void {
  const k = width / MARK_W, w = Math.ceil(width), h = Math.ceil(MARK_H * k);
  // Its own layer, because the glove is an absence.
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.scale(k, k); g.fillStyle = ink;
  for (const l of LETTERS) { g.save(); g.transform(...l.t); g.fill(new Path2D(l.d)); g.restore(); }
  g.translate(GLOVE_AT.x, GLOVE_AT.y); g.rotate((GLOVE_AT.r * Math.PI) / 180); g.scale(GLOVE_AT.s, GLOVE_AT.s);
  g.globalCompositeOperation = 'destination-out';
  for (const d of [GLOVE, CUFF, ARM]) g.fill(new Path2D(d));
  x.drawImage(c, left, top);
}
