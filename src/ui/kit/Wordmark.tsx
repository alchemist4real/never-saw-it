import { useId } from 'react';
import { ARM, CREASE, CUFF, GLOVE, GLOVE_AT, LETTERS, MARK_H, MARK_W } from './mark';
import './wordmark.css';

/** NEVER SAW IT. `live` lets the punch arrive: whole letters, one beat, then the glove is already there. */
export function Wordmark({ live = false, className = '' }: { live?: boolean; className?: string }) {
  const id = useId(), g = GLOVE_AT;
  return (
    <svg className={`mark ${live ? 'live' : ''} ${className}`} viewBox={`0 -20 ${MARK_W} ${MARK_H + 40}`} role="img" aria-label="Never Saw It">
      <mask id={id} maskUnits="userSpaceOnUse" x="-200" y="-200" width={MARK_W + 400} height={MARK_H + 400}>
        <rect x="-200" y="-200" width={MARK_W + 400} height={MARK_H + 400} fill="#fff" />
        <g transform={`translate(${g.x} ${g.y}) rotate(${g.r}) scale(${g.s})`}>
          <g className="mark-glove">
            <path d={GLOVE} /><path d={CUFF} /><path d={ARM} />
            <path d={CREASE} fill="none" stroke="#fff" strokeWidth="20" strokeLinecap="round" />
          </g>
        </g>
      </mask>
      <g mask={`url(#${id})`}>
        <g className="mark-type" fill="currentColor">
          {LETTERS.map((l, i) => <path key={i} d={l.d} transform={`matrix(${l.t.join(' ')})`} />)}
        </g>
      </g>
    </svg>
  );
}
