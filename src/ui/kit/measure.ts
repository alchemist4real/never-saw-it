import { WOOD, type } from '../fonts';

let ctx: CanvasRenderingContext2D | null = null;
const cache = new Map<string, number>();

/** Width of a string at 1px, in a given face. Multiply by font-size. */
export function emWidth(text: string, face = `400 100px ${WOOD}`): number {
  const k = face + text;
  let w = cache.get(k);
  if (w === undefined) {
    ctx ??= document.createElement('canvas').getContext('2d')!;
    ctx.font = face;
    w = ctx.measureText(text).width / 100;
    if (type.ready) cache.set(k, w);
  }
  return w;
}
