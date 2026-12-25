import { Suspense, lazy, startTransition, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { FightResult, FrameInfo, Lobby, NetProfile, NetStatus, OnlineMatch, Opponent, ShadowData } from '../contracts';
import { IN, PLAYER_BODY, PLAYER_MIND, Phase, beliefAbout, other, type FighterSpec, type Side } from '../sim';
import type { Director } from './director';
import { setFoe } from '../ui/kit/foe';
import { clearLink, readLink, roomLink, shadowLink, site } from './links';
import { LocalMatch } from './match';
import { goLandscape } from './orient';
import { getSave, patchSave, subscribeSave } from './store';

const Presents = lazy(() => import('../ui/screens/Presents'));
const loadTitle = () => import('../ui/screens/Title');
const Title = lazy(loadTitle);
const loadCard = () => import('../ui/screens/Card');
const Card = lazy(loadCard);
const loadCorner = () => import('../ui/screens/Corner');
const Corner = lazy(loadCorner);
const loadPaper = () => import('../ui/screens/Paper');
const Paper = lazy(loadPaper);
const loadShadow = () => import('../ui/screens/Shadow');
const Shadow = lazy(loadShadow);
const loadOnline = () => import('../ui/screens/Online');
const Online = lazy(loadOnline);
const loadSettings = () => import('../ui/screens/Settings');
const Settings = lazy(loadSettings);
const loadFighter = () => import('../ui/screens/Fighter');
const Fighter = lazy(loadFighter);
const loadLicence = () => import('../ui/screens/Licence');
const Licence = lazy(loadLicence);
const loadPause = () => import('../ui/screens/Pause');
const Pause = lazy(loadPause);
const loadLoading = () => import('../ui/screens/Loading');
const Loading = lazy(loadLoading);
const Hud = lazy(() => import('../ui/hud'));
const GymOverlay = lazy(() => import('../gym/GymOverlay'));

/** Fetched one at a time while the title is idle, so opening any of them is instant. */
const later = [loadCard, loadLoading, loadSettings, loadShadow, loadOnline, loadFighter, loadPause, loadCorner, loadPaper];
const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 3000 }) : setTimeout(f, 200));

const brains = () => import('../brain');
const gymMod = () => import('../gym');
const netMod = () => import('../net');
const accountMod = () => import('./account');

type Mode = { kind: 'gym'; lesson: 1 | 2 } | { kind: 'card'; i: number } | { kind: 'shadow'; data: ShadowData } | { kind: 'online'; match: OnlineMatch };
type Screen = 'title' | 'card' | 'shadow' | 'online' | 'settings' | 'fighter' | 'licence' | 'fight' | 'paper';

const me = (southpaw: boolean): FighterSpec => ({ id: 'me', body: { ...PLAYER_BODY, southpaw }, mind: PLAYER_MIND });
const seed = () => (Math.random() * 0x7fffffff) | 0;

export function App({ director, canvas }: { director: Director; canvas: HTMLCanvasElement }) {
  const save = useSyncExternalStore(subscribeSave, getSave);
  const [screen, setScreen] = useState<Screen>('title');
  const [presented, setPresented] = useState(false);
  const [mode, setMode] = useState<Mode | null>(null);
  const [roster, setRoster] = useState<Opponent[]>([]);
  const [paused, setPaused] = useState(false);
  const [settingsOver, setSettingsOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<FightResult | null>(null);
  const [corner, setCorner] = useState<React.ComponentProps<typeof Corner> | null>(null);
  const [names, setNames] = useState<[string, string]>(['', '']);
  const [gym, setGym] = useState<import('../gym').GymScript | null>(null);
  const [incoming, setIncoming] = useState<ShadowData | null>(null);
  const [mineUrl, setMineUrl] = useState('');
  const [net, setNet] = useState<{ status: NetStatus; code?: string; error?: string; rtt?: number }>({ status: 'idle' });
  const [account, setAccount] = useState<import('./account').Account>({ code: null, open: false, sync: 'idle' });
  const lobby = useRef<Lobby | null>(null);
  const cancelNet = useRef<(() => void) | null>(null);
  const netRun = useRef(0);
  const walkover = useRef(false);
  const screenRef = useRef(screen);
  screenRef.current = screen;

  const myName = save.settings.name.trim() || 'YOU';

  /* ---------- navigation: the Android back button is history.back() ---------- */
  const go = useCallback((s: Screen) => {
    if (s !== 'title' && history.state?.s !== s) history.pushState({ s }, '');
    // On a slow line the old screen stays up until the next one has arrived. A fight has its own loading screen.
    if (s === 'fight') setScreen(s); else startTransition(() => setScreen(s));
  }, []);
  const home = useCallback(() => {
    // Hangs up an online opponent waiting on a rematch. The demo behind the menus is left alone.
    if (screenRef.current === 'fight' || screenRef.current === 'paper') { director.clear(); canvas.classList.remove('lit'); }
    cancelNet.current?.(); cancelNet.current = null; netRun.current++;
    setNet({ status: 'idle' }); setPaused(false); setSettingsOver(false); setCorner(null); setGym(null); setMode(null); setResult(null);
    setScreen('title');
  }, [director, canvas]);
  useEffect(() => {
    const pop = () => {
      if (screenRef.current === 'fight') { history.pushState({ s: 'fight' }, ''); setPaused(true); director.pause(true); return; }
      home();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (screenRef.current === 'fight') setPaused((p) => { director.pause(!p); return !p; });
      else if (screenRef.current !== 'title') home();
    };
    const vis = () => { if (document.hidden && screenRef.current === 'fight') { setPaused(true); director.pause(true); } };
    addEventListener('popstate', pop); addEventListener('keydown', key); document.addEventListener('visibilitychange', vis);
    return () => { removeEventListener('popstate', pop); removeEventListener('keydown', key); document.removeEventListener('visibilitychange', vis); };
  }, [director, home]);

  useEffect(() => {
    director.applySettings();
    document.documentElement.toggleAttribute('data-still', save.settings.reducedMotion);
  }, [director, save.settings]);
  useEffect(() => {
    if (!presented) return;
    void (async () => { await director.loadAudio().catch(() => undefined); for (const l of later) { await new Promise<void>((ok) => idle(ok)); await l().catch(() => undefined); } })();
  }, [presented, director]);
  useEffect(() => {
    const sfx = (e: Event) => director.audio?.ui((e as CustomEvent).detail);
    addEventListener('nsi:sfx', sfx);
    return () => removeEventListener('nsi:sfx', sfx);
  }, [director]);

  /* ---------- the licence: progress that follows the player, not the phone ---------- */
  useEffect(() => {
    if (!presented) return;
    let off: (() => void) | undefined, gone = false;
    idle(() => void accountMod().then((a) => {
      if (gone) return;
      setAccount(a.getAccount());
      off = a.subscribeAccount(() => setAccount(a.getAccount()));
      void a.start();
    }).catch(() => undefined));
    return () => { gone = true; off?.(); };
  }, [presented]);
  // Asked when Settings opens, so nobody is shown a door that is locked.
  useEffect(() => { if (screen === 'settings') void accountMod().then((a) => a.isOpen()).catch(() => undefined); }, [screen]);
  useEffect(() => { if (screen === 'licence' && !roster.length) void brains().then((b) => setRoster(b.ROSTER)); }, [screen, roster.length]);

  // In the ring, a swipe that starts at the screen edge is a punch, not Android's back gesture.
  const swinging = screen === 'fight' && !paused;
  useEffect(() => {
    if (window.NeverSawItNative) void import('../native/share').then((n) => n.setFighting(swinging));
  }, [swinging]);

  /* ---------- the look editor: your boxer, alone under the lamp ---------- */
  useEffect(() => {
    if (screen !== 'fighter') return;
    const t = setTimeout(() => {
      const sp = me(save.southpaw);
      void director.stage({ match: new LocalMatch({ specs: [sp, sp], noIntro: true, roundTicks: 1e9 }, null, [null, null]), looks: [save.look, save.look], southpaw: [save.southpaw, save.southpaw], names: ['', ''], pov: 'solo' }).then(() => canvas.classList.add('lit'));
    }, 120);
    return () => clearTimeout(t);
  }, [screen, save.look, save.southpaw, director, canvas]);

  /* ---------- the demo fight behind the menus ---------- */
  const demo = useCallback(async () => {
    const { ROSTER } = await brains();
    setRoster(ROSTER);
    if (screenRef.current === 'fight' || screenRef.current === 'paper' || screenRef.current === 'fighter') return;
    const a = (Math.random() * ROSTER.length) | 0, b = (a + 1 + ((Math.random() * (ROSTER.length - 1)) | 0)) % ROSTER.length;
    const A = ROSTER[a], B = ROSTER[b];
    const match = new LocalMatch({ specs: [A.spec, B.spec], noIntro: true, rounds: 12 }, null, [A.makeBrain(seed()), B.makeBrain(seed())]);
    let over = 0;
    await director.stage({
      match, looks: [A.look, B.look], southpaw: [A.spec.body.southpaw, B.spec.body.southpaw], names: [A.name, B.name], pov: 'menu',
      onFrame: (f) => { if (f.cur.phase === Phase.OVER && (over += f.dt) > 5) { over = -1e9; void demo(); } },
    });
    canvas.classList.add('lit');
  }, [director, canvas]);

  const inMenus = screen !== 'fight' && screen !== 'paper' && screen !== 'fighter';
  useEffect(() => {
    if (!inMenus) return;
    director.setScene('menu');
    // Type first, ring second: the menu is interactive before three.js has even arrived.
    idle(() => { void demo().catch((e) => console.error('demo', e)); });
  }, [inMenus, demo, director]);

  /* ---------- links people send each other ---------- */
  useEffect(() => {
    const read = () => {
      const l = readLink();
      if (l.shadow) void brains().then(({ decodeShadow }) => { const d = decodeShadow(l.shadow!); clearLink(); if (d) { setIncoming(d); go('shadow'); } });
      else if (l.room) { const code = l.room; clearLink(); go('online'); void joinRoom(code); }
    };
    read();
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (screen === 'shadow' && save.shadow) void brains().then(({ encodeShadow }) => setMineUrl(shadowLink(encodeShadow({ ...save.shadow!, name: myName, look: save.look }))));
  }, [screen, save.shadow, save.look, myName]);

  /* ---------- fights ---------- */
  const begin = useCallback(async (m: Mode) => {
    setMode(m); setResult(null); setCorner(null); setPaused(false); setLoading(true); setGym(null);
    canvas.classList.remove('lit');
    go('fight');
    const s = getSave();
    const [b, input] = await Promise.all([brains(), director.loadInput()]);
    let bout: Parameters<Director['stage']>[0];
    let opp: Opponent | null = null;

    if (m.kind === 'gym') {
      const g = (await gymMod()).createGym(s.southpaw, m.lesson);
      opp = b.GYM_PARTNER;
      bout = { match: g.match, looks: [s.look, opp.look], southpaw: [s.southpaw, opp.spec.body.southpaw], names: [myName, opp.name], pov: 'fighter', onFrame: (f) => g.onFrame(f) };
      setGym(g);
    } else if (m.kind === 'online') {
      const side = m.match.mySide as Side, r = m.match.remote;
      const pair = <T,>(mine: T, his: T): [T, T] => (side === 0 ? [mine, his] : [his, mine]);
      bout = { match: m.match, looks: pair(s.look, r.look), southpaw: pair(s.southpaw, r.southpaw), names: pair(myName, r.name || 'THE STRANGER'), pov: 'fighter' };
    } else {
      opp = m.kind === 'card' ? b.ROSTER[m.i] : b.shadowOpponent(m.data);
      bout = {
        match: new LocalMatch({ specs: [me(s.southpaw), opp.spec] }, 0, [null, opp.makeBrain(seed())]),
        looks: [s.look, opp.look], southpaw: [s.southpaw, opp.spec.body.southpaw], names: [myName, opp.name], pov: 'fighter',
      };
    }

    const side = bout.match.mySide as Side;
    const rec = m.kind === 'gym' ? null : new b.ShadowRecorder(side);
    const script = bout.onFrame;
    let cornerFor = 0;
    const who = opp ? opp.look.frame : 'n';
    bout.onFrame = (f: FrameInfo) => {
      script?.(f);
      rec?.frame(f);
      const st = f.cur;
      if (st.phase === Phase.CORNER) {
        const left = Math.max(0, Math.ceil((1200 - st.pt) / 60));
        const key = st.round * 100 + left + (st.f[side].corner ? 5000 : 0);
        if (key !== cornerFor) {
          cornerFor = key;
          setCorner({
            round: st.round, mySide: side, cards: [st.f[side].card, st.f[other(side)].card],
            insights: b.insight(st, side, who), aboutHim: b.insightAboutHim(st, side, who), belief: beliefAbout(st.f[other(side)], st.f[side]).slice(),
            picks: [
              { mask: IN.WATER, label: 'WATER', line: 'Your wind comes back.' },
              { mask: IN.CUTMAN, label: 'CUTMAN', line: 'Your chin comes back.' },
              { mask: IN.BURN, label: 'BURN THE TAPE', line: 'He forgets what he learned about you.' },
              { mask: IN.STUDY, label: 'STUDY', line: 'Your reflexes learn him faster.' },
            ],
            picked: st.f[side].corner, waiting: st.f[side].corner !== 0 && st.f[other(side)].corner === 0, secondsLeft: left,
            onPick: (mask: number) => input.press(mask),
          });
        }
      } else if (cornerFor) { cornerFor = 0; setCorner(null); }
    };
    bout.headline = (won) => {
      if (m.kind === 'online' && walkover.current) return won ? 'Won it standing still' : 'Gone before the bell';
      const list = opp && won !== null ? (won ? opp.headlineWin : opp.headlineLose) : [];
      return list.length ? list[(Math.random() * list.length) | 0] : '';
    };
    bout.onResult = (r) => {
      if (rec) patchSave({ shadow: b.mergeShadow(getSave().shadow, rec.finish(myName, getSave().look)) });
      if (m.kind === 'gym') patchSave({ gymDone: true });
      if (m.kind === 'card') {
        const id = b.ROSTER[m.i].spec.id, was = getSave().card[id] ?? { won: false, losses: 0 };
        const best = r.won ? `${r.method} ${r.round}` : was.best;
        patchSave({ card: { ...getSave().card, [id]: { won: was.won || r.won === true, best, losses: was.losses + (r.won === false ? 1 : 0) } } });
      }
      setCorner(null); setResult(r);
      director.setScene('paper');
      if (history.state?.s === 'fight') history.replaceState({ s: 'paper' }, '');
      setScreen('paper');
    };
    setNames(bout.names);
    await director.stage(bout);
    director.setScene('fight');
    canvas.classList.add('lit');
    setLoading(false);
  }, [canvas, director, go, myName]);

  const start = useCallback((m: Mode) => { void goLandscape(); begin(m).catch((e) => { console.error(e); setLoading(false); home(); }); }, [begin, home]);

  /* ---------- online ---------- */
  const getLobby = async () => (lobby.current ??= (await netMod()).createLobby());
  const profile = (): NetProfile => { const s = getSave(); return { name: s.settings.name.trim().slice(0, 16) || 'STRANGER', look: s.look, southpaw: s.southpaw }; };
  const seat = (m: OnlineMatch) => {
    cancelNet.current = null;
    walkover.current = false;
    setNet({ status: 'found', rtt: m.rtt });
    m.onStatus((status, detail) => {
      setNet((n) => ({ ...n, status, error: detail, rtt: m.rtt }));
      if (status === 'lost' || status === 'error') {
        // A walkover ends the fight properly and goes to press like any other result.
        if (m.cur.phase === Phase.OVER) { walkover.current = true; return; }
        if (screenRef.current === 'fight') { director.clear(); setCorner(null); setLoading(false); setScreen('online'); }
      }
    });
    start({ kind: 'online', match: m });
  };
  const attempt = async (f: (l: Lobby, live: () => boolean) => Promise<OnlineMatch>) => {
    const run = ++netRun.current, live = () => run === netRun.current;
    setNet({ status: 'connecting' });
    try {
      const m = await f(await getLobby(), live);
      if (live()) seat(m); else m.dispose();
    } catch (e) { if (live()) setNet({ status: 'error', error: e instanceof Error ? e.message : 'No connection.' }); }
  };
  const quick = () => attempt((l) => { const q = l.quick(profile()); cancelNet.current = q.cancel; setNet({ status: 'waiting' }); return q.match; });
  const host = () => attempt(async (l, live) => { const h = await l.host(profile()); if (!live()) h.cancel(); cancelNet.current = h.cancel; setNet({ status: 'waiting', code: h.code }); return h.match; });
  const joinRoom = (code: string) => attempt((l) => l.join(code, profile()));
  const cancel = () => { netRun.current++; cancelNet.current?.(); cancelNet.current = null; setNet({ status: 'idle' }); };

  /* ---------- after the fight ---------- */
  const rematch = () => {
    if (!mode) return;
    if (mode.kind !== 'online') { start(mode); return; }
    setNet({ status: 'waiting' });
    setScreen('online');
    void attempt(async () => { const n = await mode.match.rematch(); if (!n) throw new Error('They have gone home.'); return n; });
  };
  const share = async (blob: Blob, text: string) => { const s = await import('../native/share'); await s.shareImage(blob, text, site()); };
  const shareText = async (text: string, url: string) => { const s = await import('../native/share'); await s.shareText(text, url); };

  const next = mode?.kind === 'gym' ? () => (mode.lesson === 1 ? start({ kind: 'gym', lesson: 2 }) : go('card'))
    : mode?.kind === 'card' && result?.won && mode.i + 1 < roster.length ? () => start({ kind: 'card', i: mode.i + 1 }) : undefined;
  const frame = mode?.kind === 'card' ? roster[mode.i]?.look.frame : mode?.kind === 'online' ? mode.match.remote.look.frame : mode?.kind === 'shadow' ? mode.data.look.frame : 'm';
  const oppLine = mode?.kind === 'card' ? roster[mode.i]?.tagline ?? '' : mode?.kind === 'shadow' ? `${frame === 'f' ? 'She' : 'He'} fights like someone you know.` : '';
  setFoe(frame);

  return (
    <Suspense fallback={null}>
      <div className="shell">
        {!presented && <Presents onDone={() => setPresented(true)} />}
        {presented && screen === 'title' && (
          <Title firstTime={!save.gymDone} hasShadow={!!save.shadow} onGym={() => start({ kind: 'gym', lesson: save.gymDone ? 2 : 1 })} onCard={() => go('card')}
            onShadow={() => go('shadow')} onOnline={() => go('online')} onSettings={() => go('settings')} />
        )}
        {screen === 'card' && <Card roster={roster} progress={save.card} onPick={(i) => start({ kind: 'card', i })} onBack={home} />}
        {screen === 'shadow' && (
          <Shadow mine={save.shadow} incoming={incoming} shareUrl={mineUrl} onBack={home}
            onFight={() => { const d = incoming ?? save.shadow; if (d) start({ kind: 'shadow', data: d }); }}
            onShareMine={() => void shareText('Fight me. Not a character. My actual habits.', mineUrl)} />
        )}
        {screen === 'online' && (
          <Online status={net.status} code={net.code} error={net.error} rtt={net.rtt} name={save.settings.name}
            onName={(name) => patchSave({ settings: { ...getSave().settings, name } })} onQuick={() => void quick()} onHost={() => void host()} onJoin={(c) => void joinRoom(c)}
            onCancel={cancel} onBack={home} shareUrl={net.code ? roomLink(net.code) : ''}
            onShare={() => net.code && void shareText('Get in the ring.', roomLink(net.code))} />
        )}
        {(screen === 'settings' || settingsOver) && (
          <Settings settings={save.settings} onChange={(settings) => patchSave({ settings })} onFighter={settingsOver ? undefined : () => go('fighter')}
            onAccount={settingsOver || !(account.open || account.code) ? undefined : () => { void loadLicence(); go('licence'); }}
            onBack={() => (settingsOver ? setSettingsOver(false) : home())} />
        )}
        {screen === 'fighter' && (
          <Fighter look={save.look} southpaw={save.southpaw} onChange={(look, southpaw) => patchSave({ look, southpaw })} onBack={home} />
        )}
        {screen === 'licence' && (
          <Licence code={account.code} sync={account.sync} name={save.settings.name} onName={(name) => patchSave({ settings: { ...getSave().settings, name } })}
            beaten={Object.values(save.card).filter((x) => x.won).length} of={roster.length || 8} losses={Object.values(save.card).reduce((n, x) => n + x.losses, 0)}
            onCreate={async () => (await accountMod()).create()} onSignIn={async (c) => (await accountMod()).signIn(c)} onRemove={async () => (await accountMod()).remove()}
            onSignOut={() => void accountMod().then((a) => a.signOut())} onBack={home}
            onCopy={async () => { const [a, n] = await Promise.all([accountMod(), import('../native/share')]); return n.copyText(a.showCode(account.code ?? '')); }} />
        )}
        {screen === 'fight' && !loading && mode && (
          <>
            <div style={{ visibility: paused ? 'hidden' : undefined }}>
            <Hud bus={director.bus} mySide={mode.kind === 'online' ? (mode.match.mySide as Side) : 0} names={names}
              showTouch={matchMedia('(pointer: coarse)').matches} handed={save.settings.handed} belief={save.settings.belief} />
            {gym && <GymOverlay gym={gym} bus={director.bus} input={director.input} onSkip={home} />}
            </div>
          </>
        )}
        {screen === 'fight' && corner && <Corner {...corner} />}
        {screen === 'fight' && loading && <Loading />}
        {screen === 'fight' && paused && !settingsOver && (
          <Pause onResume={() => { setPaused(false); director.pause(false); }} onQuit={home} onSettings={() => setSettingsOver(true)} live={mode?.kind === 'online'} />
        )}
        {screen === 'paper' && result && (
          <Paper result={result} opponentTagline={oppLine} onRematch={rematch} onNext={next} onMenu={home} opponentFrame={frame}
            onShare={(blob, text) => void share(blob, text)} siteUrl={site()} />
        )}
      </div>
    </Suspense>
  );
}
