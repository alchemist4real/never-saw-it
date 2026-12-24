import { useMemo } from 'react';
import { qr } from './qr';

/** Black on paper with its quiet zone, whatever it is placed on. */
export default function Qr({ text, label }: { text: string; label: string }) {
  const d = useMemo(() => { const m = qr(text); return m && { n: m.length, d: m.map((r, y) => r.map((v, x) => (v ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('') }; }, [text]);
  if (!d) return null;
  return <svg viewBox={`-3 -3 ${d.n + 6} ${d.n + 6}`} role="img" aria-label={label} shapeRendering="crispEdges" style={{ display: 'block', width: '100%', background: '#e9e6df' }}><path d={d.d} fill="#0b0b0c" /></svg>;
}
