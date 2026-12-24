import { RECIPES, type Sound, type SoundId } from './recipes';

const post = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void; onmessage: ((e: MessageEvent<{ id: SoundId; sr: number }>) => void) | null };
post.onmessage = (e) => {
  const { id, sr } = e.data;
  const g = RECIPES[id](sr);
  let n = g.next();
  while (!n.done) n = g.next();
  const s = n.value as Sound;
  post.postMessage({ id, ch: s.ch, sr: s.sr }, s.ch.map((c) => c.buffer as ArrayBuffer));
};
