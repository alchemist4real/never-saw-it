// Regenerates every icon and the share card from glove.js.  node tools/icon/icon.mjs [--only og]
import { createRequire } from 'node:module';
import { execFileSync, execSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
let playwright;
try { playwright = createRequire(root + '/x.js')('playwright'); }
catch { playwright = createRequire(execSync('npm root -g').toString().trim() + '/x.js')('playwright'); }

const POSE = { yaw: -0.6, roll: 0.9, pitch: 0.2, key: [-0.2, 0.75, 0.6], ghost: [0.06, 0.11], fade: -0.7 };
const ICON = { ...POSE, zoom: 2.02, x: 0.0, y: -0.12 };
const SAFE = 0.8; // maskable icons may lose everything outside the central 80 %

const files = {
  '/glove.js': ['text/javascript', () => readFileSync(root + '/tools/icon/glove.js')],
  '/lg.woff2': ['font/woff2', () => readFileSync(root + '/node_modules/@fontsource/league-gothic/files/league-gothic-latin-400-normal.woff2')],
  '/os.woff2': ['font/woff2', () => readFileSync(root + '/node_modules/@fontsource/old-standard-tt/files/old-standard-tt-latin-400-normal.woff2')],
};
const server = http.createServer((q, r) => {
  const f = files[q.url];
  r.setHeader('content-type', f ? f[0] : 'text/html');
  r.end(f ? f[1]() : '<!doctype html><body style="margin:0;background:#000">');
}).listen(0);
const browser = await playwright.chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(`http://localhost:${server.address().port}/`);

/** Glove at (w,h). Rendered larger and scaled down so small sizes stay clean. bg null keeps alpha. */
async function glove(w, h, opts, { bg = '#000', type = 'image/png', q = 0.92 } = {}) {
  const url = await page.evaluate(async ([w, h, opts, bg, type, q]) => {
    const { render } = await import('/glove.js');
    const k = Math.max(1, Math.ceil(512 / Math.max(w, h)));
    const src = render(w * k, h * k, { ...opts, dot: (opts.dot ?? 0) * k });
    let bmp = await createImageBitmap(src);
    src.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
    const c = new OffscreenCanvas(w, h), x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
    x.drawImage(bmp, 0, 0, w, h);
    const blob = await c.convertToBlob({ type, quality: q });
    return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
  }, [w, h, opts, bg, type, q]);
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

/** Two-tone stencil of the same render as SVG path data on a `box` unit square: { ink, belief }. */
async function stencil(opts, box) {
  return page.evaluate(async ([opts, box]) => {
    const { render } = await import('/glove.js');
    const S = 512, c = render(S, S, opts);
    const t = new OffscreenCanvas(S, S).getContext('2d'); t.fillRect(0, 0, S, S); t.drawImage(c, 0, 0);
    const d = t.getImageData(0, 0, S, S).data;
    const at = (f) => (x, y) => (x < 0 || y < 0 || x >= S || y >= S ? 0 : f((y * S + x) * 4));
    const trace = (v, iso) => {
      // marching squares: segments keyed by start point, then chained
      const next = new Map(), key = (p) => p[0].toFixed(3) + ',' + p[1].toFixed(3);
      for (let y = -1; y < S; y++) for (let x = -1; x < S; x++) {
        const a = v(x, y), b = v(x + 1, y), c = v(x + 1, y + 1), e = v(x, y + 1);
        const m = (a > iso) | ((b > iso) << 1) | ((c > iso) << 2) | ((e > iso) << 3);
        if (!m || m === 15) continue;
        const L = (p, q) => (iso - p) / (q - p);
        const T = () => [x + L(a, b), y], R = () => [x + 1, y + L(b, c)], B = () => [x + L(e, c), y + 1], W = () => [x, y + L(a, e)];
        const put = (p, q) => next.set(key(p), [p, q]);
        ({ 1: () => put(W(), T()), 2: () => put(T(), R()), 3: () => put(W(), R()), 4: () => put(R(), B()),
          5: () => { put(W(), T()); put(R(), B()); }, 6: () => put(T(), B()), 7: () => put(W(), B()), 8: () => put(B(), W()),
          9: () => put(B(), T()), 10: () => { put(T(), R()); put(B(), W()); }, 11: () => put(B(), R()), 12: () => put(R(), W()),
          13: () => put(R(), T()), 14: () => put(T(), W()) })[m]();
      }
      const loops = [];
      while (next.size) {
        let [k] = next.keys(); const loop = [];
        while (next.has(k)) { const [p, q] = next.get(k); next.delete(k); loop.push(p); k = key(q); }
        let area = 0; loop.forEach((p, i) => { const q = loop[(i + 1) % loop.length]; area += p[0] * q[1] - q[0] * p[1]; });
        if (Math.abs(area) / 2 > 60) loops.push(loop);
      }
      const dp = (pts, eps) => {
        if (pts.length < 3) return pts;
        const [ax, ay] = pts[0], [bx, by] = pts.at(-1), n = Math.hypot(bx - ax, by - ay) || 1e-6; let far = 0, at = 0;
        pts.forEach(([x, y], i) => { const d = Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / n; if (d > far) { far = d; at = i; } });
        return far <= eps ? [pts[0], pts.at(-1)] : [...dp(pts.slice(0, at + 1), eps).slice(0, -1), ...dp(pts.slice(at), eps)];
      };
      const f = (n) => +((n * box) / S).toFixed(1);
      return loops.map((l) => {
        const h = l.length >> 1, p = [...dp(l.slice(0, h + 1), 0.7).slice(0, -1), ...dp([...l.slice(h), l[0]], 0.7).slice(0, -1)];
        return 'M' + p.map(([x, y]) => f(x) + ' ' + f(y)).join('L') + 'Z';
      }).join('');
    };
    return {
      ink: trace(at((i) => d[i + 1]), 104.5),
      belief: trace(at((i) => Math.max(0, d[i] - d[i + 1])), 100.5),
    };
  }, [opts, box]);
}

const pub = root + '/public', res = root + '/src-tauri/gen/android/app/src/main/res';
const save = (file, data) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, data); console.log(path.relative(root, file), data.length); };

if (!only || only === 'icons') {
  // web: the halftone screen only survives at large sizes
  save(pub + '/icon-512.png', await glove(512, 512, { ...ICON, dot: 8 }));
  save(pub + '/icon-192.png', await glove(192, 192, ICON));
  const mask = { ...ICON, zoom: ICON.zoom * SAFE * 0.92, y: -0.08 };
  save(pub + '/maskable-512.png', await glove(512, 512, { ...mask, dot: 7 }));
  save(pub + '/maskable-192.png', await glove(192, 192, mask));
  save(pub + '/apple-touch-icon.png', await glove(180, 180, { ...ICON, zoom: 1.85 }));
  save(pub + '/favicon-48.png', await glove(48, 48, ICON));
  const s = await stencil(ICON, 64);
  save(pub + '/favicon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M0 0h64v64H0z"/><path fill="#ff2b1c" d="${s.belief}"/><path fill="#e9e6df" fill-rule="evenodd" d="${s.ink}"/></svg>\n`);

  // Android adaptive icon: 108 dp canvas, the launcher shows the middle 72 dp at most
  const fg = { ...ICON, zoom: 1.2, y: -0.09, x: -0.02 };
  for (const [d, k] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }))
    save(`${res}/mipmap-${d}/ic_launcher_foreground.webp`, await glove(108 * k, 108 * k, { ...fg, dot: k === 4 ? 5 : 0 }, { bg: null, type: 'image/webp' }));
  const m = await stencil(fg, 108);
  save(res + '/drawable/ic_launcher_monochrome.xml', `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
    <path android:fillColor="#FFFFFFFF" android:fillType="evenOdd" android:pathData="${m.ink}" />
</vector>
`);
  const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/void_black" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />
</adaptive-icon>
`;
  save(res + '/mipmap-anydpi-v26/ic_launcher.xml', adaptive);
  save(res + '/mipmap-anydpi-v26/ic_launcher_round.xml', adaptive);

  // desktop icons: let the Tauri CLI pack .icns and .ico, keep only what tauri.conf.json names
  const tmp = path.join(os.tmpdir(), `nsi-icon-${process.pid}`); mkdirSync(tmp);
  writeFileSync(tmp + '/icon.png', await glove(1024, 1024, { ...ICON, dot: 16 }));
  execFileSync('npx', ['tauri', 'icon', tmp + '/icon.png', '-o', tmp + '/out'], { cwd: root, stdio: 'ignore' });
  for (const f of ['32x32.png', '128x128.png', '128x128@2x.png', 'icon.icns', 'icon.ico', 'icon.png'])
    save(`${root}/src-tauri/icons/${f}`, readFileSync(`${tmp}/out/${f}`));
  rmSync(tmp, { recursive: true });
}

if (!only || only === 'og') {
  const art = await glove(1200, 630, { ...POSE, roll: 0.62, yaw: -0.75, zoom: 2.6, x: -0.88, y: -0.28, key: [0.25, 0.75, 0.55], ghost: [0.055, 0.075], dot: 8, fade: -0.55 });
  await page.setContent(`<style>
    @font-face{font-family:LG;src:url(/lg.woff2)} @font-face{font-family:OS;src:url(/os.woff2)}
    *{margin:0;box-sizing:border-box} body{width:1200px;height:630px;background:#000;color:#e9e6df;overflow:hidden;position:relative}
    img{position:absolute;inset:0;transform:scaleX(-1)}
    h1{position:absolute;left:52px;top:74px;font:400 228px/.86 LG;text-transform:uppercase;letter-spacing:-.005em}
    p{position:absolute;left:56px;bottom:40px;font:400 30px/1.28 OS}
    small{position:absolute;left:57px;top:34px;font:400 24px/1 OS}
  </style><img src="data:image/png;base64,${art.toString('base64')}"><small>alchemist4real studio presents</small><h1>Never<br>saw it</h1>
  <p>A boxing game where damage<br>is measured in surprise.</p>`);
  await page.evaluate(() => document.fonts.ready);
  save(pub + '/og.png', await page.screenshot());
}
await browser.close(); server.close();
