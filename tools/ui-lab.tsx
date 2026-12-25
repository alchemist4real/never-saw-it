/** Mounts one screen with believable data. ?s=title|card|corner|paper|shadow|online|settings|licence|fighter|pause|loading|image&v=variant */
import { StrictMode, Suspense, lazy, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/theme.css';
import type { FightResult, Opponent, ShadowData } from '../src/contracts';
import { IN } from '../src/sim';
import { initOrientation, stageSize } from '../src/app/orient';
import { DEFAULT_LOOK } from '../src/app/store';
import type { NetStatus } from '../src/contracts';
import type { Settings as S } from '../src/ui/screens/types';

// The game prefetches every screen, so every stylesheet is on the page at once. Test it like that.
void Promise.all(Object.values(import.meta.glob('../src/ui/**/*.css')).map((load) => load()));
const q = new URLSearchParams(location.search), s = q.get('s') ?? 'title', v = q.get('v') ?? '';
const log = (n: string) => (...a: unknown[]) => { console.log('call', n, ...a); (window as unknown as { calls: unknown[] }).calls.push([n, ...a]); };
(window as unknown as { calls: unknown[] }).calls = [];

/* a stand-in for the ring: two lit figures, black everywhere else */
function ring(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d')!, tall = h > w;
  const cx = tall ? w * 0.5 : w * 0.72, cy = tall ? h * 0.3 : h * 0.55, k = Math.min(w, h) / 620;
  x.fillStyle = '#060606'; x.fillRect(0, 0, w, h);
  let g = x.createRadialGradient(cx, cy + 330 * k, 10, cx, cy + 330 * k, 620 * k); g.addColorStop(0, '#bbb'); g.addColorStop(1, '#0a0a0a');
  x.fillStyle = g; x.fillRect(0, cy + 230 * k, w, h);
  x.strokeStyle = '#8d8d8d'; x.lineWidth = 5 * k;
  for (const y of [-60, 20, 100]) { x.beginPath(); x.moveTo(0, cy + y * k); x.lineTo(w, cy + (y + 14) * k); x.stroke(); }
  const man = (dx: number, dir: number, tone: string, lean: number) => {
    x.save(); x.translate(cx + dx * k, cy); x.scale(dir * k, k); x.rotate(lean);
    g = x.createLinearGradient(-60, -220, 70, 60); g.addColorStop(0, '#fff'); g.addColorStop(0.35, tone); g.addColorStop(1, '#161616');
    x.fillStyle = g; x.strokeStyle = g; x.lineCap = 'round'; x.lineJoin = 'round';
    x.beginPath(); x.ellipse(8, -185, 34, 44, 0.2, 0, 7); x.fill();
    x.beginPath(); x.moveTo(-58, -130); x.quadraticCurveTo(0, -165, 62, -128); x.lineTo(44, 40); x.lineTo(-46, 40); x.fill();
    x.lineWidth = 34; x.beginPath(); x.moveTo(50, -112); x.lineTo(98, -62); x.lineTo(142, -128); x.stroke();
    x.beginPath(); x.moveTo(-44, -110); x.lineTo(-8, -44); x.lineTo(52, -140); x.stroke();
    x.fillStyle = '#ddd'; x.beginPath(); x.moveTo(-52, 34); x.lineTo(50, 34); x.lineTo(66, 140); x.lineTo(4, 146); x.lineTo(-64, 140); x.fill();
    x.strokeStyle = g; x.lineWidth = 42; x.beginPath(); x.moveTo(30, 140); x.lineTo(56, 220); x.lineTo(44, 300); x.moveTo(-32, 140); x.lineTo(-74, 220); x.lineTo(-104, 296); x.stroke();
    x.fillStyle = '#2b2b2b'; x.strokeStyle = '#eee'; x.lineWidth = 3;
    for (const [a, b] of [[160, -146], [60, -160]]) { x.beginPath(); x.ellipse(a, b, 36, 30, -0.5, 0, 7); x.fill(); x.stroke(); }
    x.restore();
  };
  man(-190, 1, '#9a9a9a', 0.1); man(190, -1, '#6a6a6a', -0.22);
  return c;
}
initOrientation();
const bg = document.getElementById('ring') as HTMLCanvasElement;
const paint = () => { const r = ring(stageSize().w, stageSize().h); bg.width = r.width; bg.height = r.height; bg.getContext('2d')!.drawImage(r, 0, 0); };
paint(); addEventListener('resize', paint);

const base: FightResult = {
  won: true, method: 'KO', round: 2, time: 41, mySide: 0,
  kd: { punch: 2, p: 0.04, bits: 4.6, top: 0, topP: 0.91, setup: [0, 0, 0] },
  stats: [{ thrown: 41, landed: 17, read: 6, feints: 5, bites: 3, bestBits: 4.6, cards: [10] }, { thrown: 38, landed: 11, read: 9, feints: 2, bites: 0, bestBits: 2.8, cards: [9] }],
  photo: null, names: ['Danny Reyes', 'Abel Okoro'], headline: 'Honest man told a lie, believes it',
};
const results: Record<string, FightResult> = {
  win: base,
  lose: { ...base, won: false, names: ['YOU', 'Isaac Bell'], headline: 'Professor marks another paper', round: 1, time: 58, kd: { punch: 3, p: 0.07, bits: 3.8, top: 1, topP: 0.74, setup: [0, 1, 0, 1] } },
  dec: { ...base, method: 'DEC', kd: null, round: 3, time: 60, headline: '', stats: [{ ...base.stats[0], cards: [10, 9, 10] }, { ...base.stats[1], cards: [9, 10, 9] }] },
  lostdec: { ...base, won: false, method: 'DEC', kd: null, round: 3, time: 60, headline: '', stats: [{ ...base.stats[0], bestBits: 2.1, cards: [9, 9, 10] }, { ...base.stats[1], cards: [10, 10, 9] }] },
  draw: { ...base, won: null, method: 'DRAW', kd: null, round: 3, time: 60, headline: '', stats: [{ ...base.stats[0], cards: [10, 9, 10] }, { ...base.stats[1], cards: [9, 10, 10] }] },
  tko: { ...base, method: 'TKO', kd: { ...base.kd!, top: 0, punch: 0, topP: 0.62, p: 0.62, bits: 0.7, setup: [] }, headline: 'Pruitt adds it up, gets three', names: ['Danny Reyes', 'Walt Pruitt'], round: 3 },
  body: { ...base, kd: { punch: 4, p: 0.02, bits: 5.6, top: 3, topP: 0.38, setup: [3, 3] }, headline: 'Sable never saw it', names: ['Danny Reyes', 'Marguerite Sable'] },
};
const shadow = (name: string, seed: number): ShadowData => {
  let a = seed; const r = () => ((a = (a * 16807) % 2147483647) / 2147483647);
  const c2 = Array.from({ length: 180 }, (_, i) => { const row = Math.floor(i / 5), fav = (row * 7 + seed) % 5; return r() * 3 * (i % 5 === fav ? 5 : 1) * (row % 6 < 3 ? 3 : 0.4); });
  c2[2] = 40; c2[0] = 6; c2[35 * 5] = 38; c2[35 * 5 + 1] = 4;
  return { v: 1, name, look: DEFAULT_LOOK, c2, def: Array.from({ length: 30 }, (_, i) => (i % 6 === 0 ? 4 : i === 7 ? 14 : r() * 5)), feint: 0.04, gap: 34, chain: 0.6, fights: 11 };
};

const go = (el: ReactNode) => createRoot(document.getElementById('root')!).render(<StrictMode><Suspense fallback={null}>{el}</Suspense></StrictMode>);
const Title = lazy(() => import('../src/ui/screens/Title'));
const Presents = lazy(() => import('../src/ui/screens/Presents'));
const Card = lazy(() => import('../src/ui/screens/Card'));
const Corner = lazy(() => import('../src/ui/screens/Corner'));
const Paper = lazy(() => import('../src/ui/screens/Paper'));
const Shadow = lazy(() => import('../src/ui/screens/Shadow'));
const Online = lazy(() => import('../src/ui/screens/Online'));
const Settings = lazy(() => import('../src/ui/screens/Settings'));
const Fighter = lazy(() => import('../src/ui/screens/Fighter'));
const Pause = lazy(() => import('../src/ui/screens/Pause'));
const Licence = lazy(() => import('../src/ui/screens/Licence'));
const Loading = lazy(() => import('../src/ui/screens/Loading'));

function CornerLab() {
  const [picked, setPicked] = useState(0);
  const flat = v === 'flat';
  return <Corner round={2} mySide={v === 'blue' ? 1 : 0} cards={[[10, 9], [9, 10]]}
    insights={['You hook off the jab every time. He is waiting for it.', 'He has not seen the body shot once.']}
    aboutHim={['After you jab, he throws the cross.', 'He drops his hands when he misses.']}
    belief={flat ? [0.3, 0.22, 0.2, 0.13, 0.15] : [0.61, 0.09, 0.22, 0.03, 0.05]}
    picks={[
      { mask: IN.WATER, label: 'WATER', line: 'Your wind comes back.' }, { mask: IN.CUTMAN, label: 'CUTMAN', line: 'Your chin comes back.' },
      { mask: IN.BURN, label: 'BURN THE TAPE', line: 'He forgets what he learned about you.' }, { mask: IN.STUDY, label: 'STUDY', line: 'Your reflexes learn him faster.' }]}
    picked={picked} waiting={picked !== 0} secondsLeft={14} onPick={(m) => { log('pick')(m); setPicked(m); }} />;
}
function SettingsLab() {
  const [x, set] = useState<S>({ master: 0.9, music: 0.6, quality: 'auto', haptics: true, reducedMotion: false, belief: 'full', handed: 'right', name: 'Danny Reyes' });
  return <Settings settings={x} onChange={set} onFighter={v === 'over' ? undefined : log('fighter')} onAccount={v === 'over' ? undefined : log('account')} onBack={log('back')} />;
}
function LicenceLab() {
  const [name, setName] = useState('Danny Reyes'), [code, setCode] = useState<string | null>(v === 'have' ? 'KW7RMACDE94TPXHF' : null);
  const wait = () => new Promise<void>((ok) => setTimeout(ok, 500));
  return <Licence code={code} sync="saved" name={name} beaten={3} of={8} losses={7} onName={setName} onBack={log('back')} onSignOut={() => setCode(null)} onCopy={() => Promise.resolve(true)}
    onCreate={() => wait().then(() => setCode('KW7RMACDE94TPXHF'))} onRemove={() => wait().then(() => setCode(null))} onSignIn={() => wait().then(() => { throw Object.assign(new Error(), { why: 'unknown' }); })} />;
}
function FighterLab() {
  const [x, set] = useState({ look: DEFAULT_LOOK, sp: false });
  return <Fighter look={x.look} southpaw={x.sp} onChange={(look, sp) => { log('look')(look, sp); set({ look, sp }); }} onBack={log('back')} />;
}
function OnlineLab() {
  const [name, setName] = useState(v === 'noname' ? '' : 'Danny Reyes');
  const st = (['connecting', 'waiting', 'found', 'lost', 'error', 'reconnecting'].includes(v) ? v : v === 'code' ? 'waiting' : 'idle') as NetStatus;
  return <Online status={st} code={v === 'code' ? 'KW7RM' : undefined} error={v === 'error' ? 'That room is empty. Check the code.' : undefined} rtt={42} name={name} onName={setName}
    shareUrl="https://never-saw-it.vercel.app/#r=KW7RM" onShare={log('share')} onQuick={log('quick')} onHost={log('host')} onJoin={log('join')} onCancel={log('cancel')} onBack={log('back')} />;
}
const longUrl = `https://never-saw-it.vercel.app/#s=${'Qk3xZ7aBv9'.repeat(22)}`;

void (async () => {
  if (s === 'title') go(<Title firstTime={v === 'first'} hasShadow onGym={log('gym')} onCard={log('card')} onShadow={log('shadow')} onOnline={log('online')} onSettings={log('settings')} />);
  else if (s === 'card') {
    // Deep import: the lab must not wait for the rest of the brain.
    const roster: Opponent[] = (await import('../src/brain/roster')).ROSTER;
    const done = v === 'all' ? 8 : v === 'new' ? 0 : 3;
    const progress = Object.fromEntries(roster.map((o, i) => [o.spec.id, { won: i < done, best: i < done ? ['KO 1', 'KO 3', 'DEC 3', 'TKO 2'][i % 4] : undefined, losses: i === done ? 4 : i === 1 ? 2 : 0 }]).slice(0, done + 1));
    go(<Card roster={roster} progress={progress} onPick={log('pick')} onBack={log('back')} />);
  } else if (s === 'corner') go(<CornerLab />);
  else if (s === 'paper' || s === 'image') {
    const photo = q.get('photo') === '0' ? null : await new Promise<Blob | null>((ok) => ring(q.get('photo') === 'tall' ? 390 : 960, q.get('photo') === 'tall' ? 844 : 540).toBlob(ok));
    const r = { ...results[v || 'win'], photo };
    if (s === 'image') {
      const t = performance.now();
      const { renderPaperImage } = await import('../src/ui/paper/render');
      const b = await renderPaperImage(r, { format: q.get('f') === 'story' ? 'story' : 'post' });
      console.log('render ms', Math.round(performance.now() - t), 'kb', Math.round(b.size / 1024));
      const im = new Image(); im.src = URL.createObjectURL(b); im.style.cssText = 'position:fixed;inset:0;height:100%;margin:auto'; document.body.append(im);
    } else go(<Paper result={r} opponentTagline="He believes what he sees." onRematch={log('rematch')} onNext={v === 'win' || !v ? log('next') : undefined} onMenu={log('menu')} onShare={log('share')} siteUrl="https://never-saw-it.vercel.app" />);
  } else if (s === 'shadow') go(<Shadow mine={v === 'none' || v === 'only' ? null : shadow('Danny Reyes', 7)} incoming={v === 'in' || v === 'only' ? shadow('Dana', 1234) : null} shareUrl={longUrl} onFight={log('fight')} onShareMine={log('share')} onBack={log('back')} />);
  else if (s === 'online') go(<OnlineLab />);
  else if (s === 'settings') go(<SettingsLab />);
  else if (s === 'licence') go(<LicenceLab />);
  else if (s === 'fighter') go(<FighterLab />);
  else if (s === 'presents') go(<Presents onDone={log('done')} />);
  else if (s === 'pause') go(<Pause live={v === 'live'} onResume={log('resume')} onQuit={log('quit')} onSettings={log('settings')} />);
  else if (s === 'loading') go(<Loading line={v || undefined} />);
})();
