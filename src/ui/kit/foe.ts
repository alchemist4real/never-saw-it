/** Copy is written about a man. When the opponent is a woman, the same line says so. One fight at a time, so one flag. */
let her = false;
const SHE: Record<string, string> = { he: 'she', him: 'her', his: 'her' };

export const setFoe = (frame: 'm' | 'f' | undefined): void => { her = frame === 'f'; };

export const foe = (line: string): string => her
  ? line.replace(/\b(he|him|his)\b/gi, (w) => {
    const s = SHE[w.toLowerCase()];
    return w.length > 1 && w === w.toUpperCase() ? s.toUpperCase() : w[0] === w[0].toUpperCase() ? s[0].toUpperCase() + s.slice(1) : s;
  })
  : line;
