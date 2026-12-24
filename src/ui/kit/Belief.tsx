import { PUNCH_NAMES, type Punch } from '../../sim';
import { PUNCH_WORDS } from './glyphs';
import './belief.css';

/**
 * What somebody expects, set in wood type: five words, one measure, each as tall as he is sure of it.
 * The heights add up to the whole block because the probabilities add up to one. Colour comes from --his.
 */
export function Belief({ p, who = 'He' }: { p: number[]; who?: string }) {
  const order = ([0, 1, 2, 3, 4] as Punch[]).sort((a, b) => p[b] - p[a]);
  const said = order.map((i) => `${PUNCH_NAMES[i].toLowerCase()} ${Math.round(p[i] * 100)} per cent`).join(', ');
  return (
    <div className="bf" role="img" aria-label={`${who} expects: ${said}`}>
      {order.map((i, k) => {
        const g = PUNCH_WORDS[i];
        return (
          <div key={i} className="bf-row" style={{ flexGrow: Math.max(0.035, p[i]) }}>
            <span className="bf-n wood">{Math.round(p[i] * 100)}{k === 0 && '%'}</span>
            <svg viewBox={`${g.x} ${g.y} ${g.w} ${g.h}`} preserveAspectRatio="none" aria-hidden="true"><path d={g.d} fill="currentColor" /></svg>
          </div>
        );
      })}
    </div>
  );
}
