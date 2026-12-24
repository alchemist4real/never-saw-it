import { useEffect, useRef } from 'react';
import type { ShadowData } from '../../contracts';
import { rng } from './ink';

/**
 * A portrait of how somebody fights. One ridge for each of the 36 situations a boxer can be in (his last two
 * punches), and along each ridge five stretches, one per punch, thick where he always throws it and thin
 * where he never does. Nobody else's looks like yours.
 */
export function Fingerprint({ data, ink = '#0b0b0c' }: { data: ShadowData; ink?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const draw = () => {
      const w = c.clientWidth, h = c.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(2, devicePixelRatio || 1), x = c.getContext('2d')!;
      c.width = w * dpr; c.height = h * dpr;
      const k = Math.min(w / 300, h / 400) * dpr;
      x.translate((w * dpr) / 2, (h * dpr) / 2); x.scale(k, k);
      x.strokeStyle = ink; x.lineCap = 'butt';
      const seed = data.c2.reduce((a, b, i) => (a * 31 + Math.round(b * 10) * (i + 1)) | 0, 7), r = rng(seed);
      const ph = [r() * 6.28, r() * 6.28, r() * 6.28], tilt = (r() - 0.5) * 0.5;
      const rows = Array.from({ length: 36 }, (_, i) => { const v = data.c2.slice(i * 5, i * 5 + 5), n = v.reduce((a, b) => a + b, 0); return { n, p: v.map((q) => (n ? q / n : 0.2)) }; });
      // The situations he is in most sit in the middle, where the print is clearest.
      rows.sort((a, b) => b.n - a.n);
      const step = 6.1, N = 260;
      rows.forEach((row, i) => {
        const R = 5 + i * step, known = Math.min(1, row.n / 8), turn = ph[0] + i * 0.21;
        let px = 0, py = 0;
        for (let s = 0; s <= N; s++) {
          const t = (s / N) * Math.PI * 2;
          // Whorl: tall in the middle, arching flat towards the tip, wobbling as skin does.
          let u = Math.cos(t) * R * 0.86, v = Math.sin(t) * R * 1.16;
          v -= Math.max(0, R - 60) * 0.22 * Math.cos(t * 2);
          u += Math.sin(v * 0.028 + ph[1]) * 6 + Math.sin(v * 0.07 + ph[2]) * 1.6 + v * tilt * 0.3;
          v += Math.sin(u * 0.03 + ph[2]) * 6 + Math.sin(u * 0.08 + ph[0]) * 1.4;
          if (s) {
            const a = (((t + turn) / (Math.PI * 2)) % 1) * 5, j = Math.floor(a), f = a - j, e = f * f * (3 - 2 * f);
            const p = row.p[j % 5] * (1 - e) + row.p[(j + 1) % 5] * e;
            // Edge of a fingertip pressed on card.
            const edge = (u / 132) ** 2 + (Math.abs(v) / 184) ** 2.3 + Math.sin(t * 3 + ph[1]) * 0.05;
            const press = edge > 1 ? 0 : Math.min(1, (1 - edge) * 5);
            const lw = (0.7 + Math.min(1, p * 1.35) * 4.3) * (0.45 + 0.55 * known) * press;
            const pore = Math.sin(s * 1.7 + i * 5.3) * Math.sin(s * 0.37 + i) > 0.93;
            if (lw > 0.35 && !pore) { x.lineWidth = lw; x.beginPath(); x.moveTo(px, py); x.lineTo(u + (u - px) * 0.15, v + (v - py) * 0.15); x.stroke(); }
          }
          px = u; py = v;
        }
      });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => ro.disconnect();
  }, [data, ink]);
  return <canvas ref={ref} role="img" aria-label={`The habits of ${data.name}, drawn as a fingerprint`} style={{ width: '100%', height: '100%' }} />;
}
