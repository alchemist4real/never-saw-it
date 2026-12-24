import type { Run } from './story';

/** League Gothic takes this much widening before it stops looking like a wider cut of itself. */
const MAX_STRETCH = 1.24;
const lineWidths = (words: string[], cuts: number[], em: (s: string) => number) => cuts.slice(0, -1).map((c, i) => em(words.slice(c, cuts[i + 1]).join(' ')));

export interface HeadlineLayout { lines: { text: string; stretch: number }[]; size: number; leading: number }

/**
 * Breaks a headline so it fills its measure: tries one to `most` lines, takes the setting with the largest type,
 * then lets each line stretch a few percent to meet the edge, which is what a compositor with thin spaces does.
 */
export function layHeadline(text: string, width: number, maxHeight: number, em: (s: string) => number, most = 4): HeadlineLayout {
  const words = text.trim().toUpperCase().split(/\s+/), leading = 0.86;
  let best: HeadlineLayout = { lines: [{ text: words.join(' '), stretch: 1 }], size: 0, leading };
  let bestScore = 0;
  const line = (a: number, b: number) => words.slice(a, b).join(' ');
  for (let n = 1; n <= Math.min(most, words.length); n++) {
    // Smallest possible longest line for n lines.
    const memo = new Map<string, { w: number; cut: number[] }>();
    const solve = (from: number, k: number): { w: number; cut: number[] } => {
      const key = `${from}/${k}`, hit = memo.get(key);
      if (hit) return hit;
      let out = { w: em(line(from, words.length)), cut: [] as number[] };
      if (k > 1) {
        out = { w: Infinity, cut: [] };
        for (let c = from + 1; c <= words.length - (k - 1); c++) {
          const rest = solve(c, k - 1), w = Math.max(em(line(from, c)), rest.w);
          if (w < out.w) out = { w, cut: [c, ...rest.cut] };
        }
      }
      memo.set(key, out);
      return out;
    };
    const s = solve(0, n), size = Math.min((width / s.w) * 0.997, maxHeight / (n * leading));
    // Big is good, full is better: an unfilled measure costs more than a size down.
    const reach = Math.min(1, ...lineWidths(words, [0, ...s.cut, words.length], em).map((w) => (w * size * MAX_STRETCH) / width));
    const score = size * reach * reach;
    if (score > bestScore * 1.04) {
      bestScore = score;
      const cuts = [0, ...s.cut, words.length];
      best = {
        size, leading,
        lines: cuts.slice(0, -1).map((c, i) => {
          const t = line(c, cuts[i + 1]), k = width / (em(t) * size);
          return { text: t, stretch: Math.min(k * 0.997, MAX_STRETCH) };
        }),
      };
    }
  }
  return best;
}

export interface JokeLine { runs: Run[]; size: number; stretch: number }
/** Setup and punchline as a lockup: every line fills the measure unless that would make it shout over the others. */
export function layJoke(setup: Run[][], punch: string, width: number, em: (s: string) => number): JokeLine[] {
  const lines = [...setup, [{ t: punch }]], full = lines.map((l) => width / em(flat(l)));
  const cap = Math.min(...full) * 1.5;
  return lines.map((runs, i) => { const size = Math.min(full[i], cap); return { runs, size: size * 0.997, stretch: full[i] < cap * 1.1 ? full[i] / size : 1 }; });
}
export const flat = (r: Run[]): string => r.map((x) => x.t).join('').toUpperCase();
