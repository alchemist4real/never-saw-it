#!/usr/bin/env node
/**
 * Render audio-lab scenarios to WAV in headless Chromium and measure them.
 *   NODE_PATH=$(npm root -g) node tools/render-audio.mjs [outDir] [scenario[:bus] | calibrate ...]
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { extname, join, normalize, resolve } from 'node:path';
import { build } from 'vite';
const { chromium } = createRequire(process.env.NODE_PATH + '/x.js')('playwright');

const [out = '.shots/sound', ...want] = process.argv.slice(2), PORT = 5391;
mkdirSync(out, { recursive: true });
// A private bundle, not a dev server: Vite allows one of those per project and somebody else is usually using it.
const dist = join(mkdtempSync(join(tmpdir(), 'audio-lab-')), 'dist');
await build({ configFile: false, root: resolve('.'), logLevel: 'error', build: { outDir: dist, target: 'es2022', rollupOptions: { input: resolve('tools/audio-lab.html') } } });
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer((q, a) => {
  const f = normalize(join(dist, new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(dist) || !existsSync(f)) { a.writeHead(404).end(); return; }
  a.writeHead(200, { 'content-type': TYPE[extname(f)] ?? 'application/octet-stream' }).end(readFileSync(f));
}).listen(PORT);
const browser = await chromium.launch(), page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('  [page]', m.text()); });
page.on('pageerror', (e) => console.log('  [page]', e.message));
await page.goto(`http://localhost:${PORT}/tools/audio-lab.html`);
await page.waitForFunction(() => window.lab);
if (want[0] === 'calibrate') { console.log(await page.evaluate(() => window.lab.calibrate())); want.shift(); }
if (want[0] === 'cost') { console.log('% of one core', await page.evaluate(() => window.lab.cost())); process.exit(); }
const names = want.length ? want : await page.evaluate(() => window.lab.names);
for (const n of names) {
  // name:bus renders one bus alone.
  const r = await page.evaluate((n) => window.lab.render(...n.split(':')), n), f = join(out, `${n}.wav`), b = Buffer.from(r.wav, 'base64');
  writeFileSync(f, b); writeFileSync(join(out, `${n}.json`), JSON.stringify({ locks: r.locks, log: r.log }));
  const x = new Float32Array(b.buffer, b.byteOffset + 44, (b.length - 44) >> 2);
  let nan = 0, sum = 0, pk = 0, jump = 0, at = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i]; if (!Number.isFinite(v)) nan++; sum += v; pk = Math.max(pk, Math.abs(v)); if (i > 1) { const d = Math.abs(v - x[i - 2]); if (d > jump) { jump = d; at = i / 2 / 48000; } } }
  const e = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', f, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.split('Summary:')[1] ?? '';
  const get = (k) => e.match(new RegExp(`${k}:\\s+(-?[\\d.]+|-inf)`))?.[1];
  console.log(`${n.padEnd(11)} I ${get('I')} LUFS  LRA ${get('LRA')}  TP ${get('Peak')} dBTP  pk ${pk.toFixed(3)}  dc ${(sum / x.length).toExponential(1)}  nan ${nan}  max step ${jump.toFixed(2)}@${at.toFixed(2)}s  graph ${(r.load * 100).toFixed(1)}% of a core  js ${r.js.toFixed(3)} ms/frame`);
  spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', f, '-filter_complex', '[0:a]asplit[a][b];[a]aformat=channel_layouts=mono,showwavespic=s=1400x180:colors=0x222222:scale=lin[w];[b]aformat=channel_layouts=mono,showspectrumpic=s=1400x420:legend=0:scale=log:fscale=log:color=viridis:drange=90:start=30:stop=16000[s];[w][s]vstack', '-frames:v', '1', join(out, `${n}.png`)]);
}
await browser.close(); server.close();
