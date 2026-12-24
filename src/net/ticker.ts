/**
 * A heartbeat that survives a hidden tab. Page timers drop to 1 Hz in the background and rAF stops; a worker's
 * timer does not. If the OS freezes the whole process (a phone in a pocket) nothing helps, and the peer's
 * reconnect clock deals with it.
 */
export function startTicker(ms: number, cb: () => void): () => void {
  let worker: Worker | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  const plain = () => { timer ??= setInterval(cb, ms); };
  try {
    if (typeof Worker === 'undefined' || typeof document === 'undefined') throw 0;
    const url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms | 0})`], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.onmessage = cb;
    // A strict CSP reports here rather than throwing.
    worker.onerror = () => { worker?.terminate(); worker = null; plain(); };
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch { worker = null; plain(); }
  return () => { worker?.terminate(); worker = null; if (timer) clearInterval(timer); };
}
