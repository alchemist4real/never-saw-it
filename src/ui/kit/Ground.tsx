import { useEffect, useRef } from 'react';

interface GroundProps {
  /** Fraction of the width that is solid ink, from the left, and where the dots have shrunk to nothing. */
  solid?: number;
  end?: number;
}

/**
 * Darkness behind type over a moving picture. Not a gradient: a halftone ramp, solid ink breaking up into
 * dots, so it reads as the same press that printed the photograph. Painted on resize only.
 */
export function Ground({ solid = 0.34, end = 0.62 }: GroundProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const paint = () => {
      const w = c.clientWidth, h = c.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(2, devicePixelRatio || 1), x = c.getContext('2d')!;
      c.width = w * dpr; c.height = h * dpr;
      x.scale(dpr, dpr);
      const step = Math.max(5, Math.min(9, h / 90));
      x.fillStyle = '#0b0b0c';
      x.fillRect(0, 0, w * solid, h);
      x.beginPath();
      // Columns at half pitch, every other one shifted: a 45 degree screen.
      for (let u = solid * w - step, k = 0; u < end * w; u += step / 2, k++) {
        const t = (u / w - solid) / (end - solid), rad = step * 0.74 * Math.sqrt(Math.max(0, 1 - Math.max(0, t)));
        if (rad < 0.35) continue;
        for (let v = k % 2 ? step / 2 : 0; v < h + step; v += step) { x.moveTo(u + rad, v); x.arc(u, v, rad, 0, 6.2832); }
      }
      x.fill();
    };
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(c);
    return () => ro.disconnect();
  }, [solid, end]);
  return <canvas ref={ref} aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />;
}
