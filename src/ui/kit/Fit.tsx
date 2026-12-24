import { useLayoutEffect, useRef, type CSSProperties, type JSX } from 'react';
import { emWidth } from './measure';
import { loadFonts } from '../fonts';

interface FitProps {
  children: string;
  max?: number;
  min?: number;
  className?: string;
  style?: CSSProperties;
  as?: keyof JSX.IntrinsicElements;
  /** Keep the casing as written. For names that are spelled small on purpose. */
  exact?: boolean;
}

/** One line of wood type, exactly as wide as its measure. Measured once per string, so a resize is one division. */
export function Fit({ children, max = 2000, min = 8, className = '', style, as = 'span', exact }: FitProps) {
  const ref = useRef<HTMLElement>(null);
  const T = as as 'span';
  const text = exact ? children : children.toUpperCase();
  useLayoutEffect(() => {
    const el = ref.current!;
    const lay = () => {
      const w = el.clientWidth;
      if (w) el.style.fontSize = `${Math.max(min, Math.min(max, w / (emWidth(text) + 0.012))).toFixed(2)}px`;
    };
    lay();
    const ro = new ResizeObserver(lay);
    ro.observe(el);
    let live = true;
    void loadFonts().then(() => live && lay());
    return () => { live = false; ro.disconnect(); };
  }, [text, max, min]);
  return <T ref={ref} className={`wood fit ${className}`} style={{ display: 'block', whiteSpace: 'nowrap', textTransform: exact ? 'none' : undefined, ...style }}>{children}</T>;
}
