import type { CreateAudio, FrameInfo, GameAudio } from '../contracts';
import { Bank } from './bank';
import { Engine, type Scene, type UiSound } from './engine';

export { REPLAY } from './engine';

type Audio = GameAudio;

/**
 * Nothing exists until the first gesture: no context, no buffers, no console warnings.
 * Scene and volume set before that are remembered.
 */
export const createAudio: CreateAudio = (): Audio => {
  let engine: Engine | null = null, ctx: AudioContext | null = null, timer = 0, dead = false;
  let scene: Scene = 'silence', master = 0.9, music = 0.8, firstUi: UiSound | null = null, opened = 0;

  const awake = () => { if (ctx && !dead && !document.hidden && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {}); };
  // iOS parks the context as "interrupted" after a call or Siri, and only a fresh touch may restart it.
  const onVis = () => { if (!ctx || dead) return; if (document.hidden) void ctx.suspend().catch(() => {}); else awake(); };
  const gestures = ['pointerup', 'touchend', 'keydown'] as const;

  return {
    async unlock() {
      if (dead) return;
      if (!ctx) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        try { ctx = new Ctor({ latencyHint: 'interactive' }); } catch { return; }
        // Older WebKit only opens the gate for a source started inside the gesture itself.
        const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate); s.connect(ctx.destination); s.start();
        const bank = new Bank(ctx);
        bank.onReady = (id) => {
          // The click that opened the sound deserves its own sound, if it is still fresh.
          if (firstUi && id === 'key2' && performance.now() - opened < 500) { engine?.ui(firstUi); }
          if (id === 'key2') firstUi = null;
        };
        engine = new Engine(ctx, bank);
        opened = performance.now();
        bank.want('ui', 'band', 'gloves', 'hall', 'replay', 'press');
        engine.setVolume(master, music); engine.scene(scene);
        timer = window.setInterval(() => { if (ctx?.state === 'running') engine?.pump(); }, 90);
        document.addEventListener('visibilitychange', onVis);
        window.addEventListener('pagehide', onVis); window.addEventListener('pageshow', awake);
        for (const g of gestures) window.addEventListener(g, awake, { passive: true });
      }
      // Some WebViews leave resume() pending forever; never let the caller hang on it.
      if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 400))]);
    },
    frame(f: FrameInfo) { if (engine && ctx?.state === 'running') engine.frame(f); },
    ui(s) { if (engine && engine.bank.get('key2')) engine.ui(s); else firstUi = s; },
    scene(s) {
      scene = s;
      if (!engine) return;
      if (s === 'fight') engine.bank.want('gloves', 'hall', 'replay');
      else if (s === 'paper') engine.bank.want('band', 'press');
      engine.scene(s);
    },
    setVolume(m, mu) { master = m; music = mu; engine?.setVolume(m, mu); },
    dispose() {
      if (dead) return;
      dead = true; clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', onVis); window.removeEventListener('pageshow', awake);
      for (const g of gestures) window.removeEventListener(g, awake);
      engine?.dispose(); void ctx?.close().catch(() => {}); engine = null; ctx = null;
    },
  };
};
