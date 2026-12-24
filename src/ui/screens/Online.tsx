import { useEffect, useRef, useState } from 'react';
import { Fit } from '../kit/Fit';
import { Ground } from '../kit/Ground';
import { sfx } from '../kit/nav';
import { Screen } from '../kit/Screen';
import type { OnlineProps } from './types';
import './online.css';

const LEN = 5;
/** Must match ALPHABET in src/net/lobby.ts. Not imported: this screen should not pull in the network. */
const SORTS = 'ACDEFHJKMNPRTUVWXY3479';
/** Accepts a code, a code with spaces, or the whole link somebody pasted. */
const clean = (s: string) => [...(/r=([a-z0-9]+)/i.exec(s)?.[1] ?? s).toUpperCase()].filter((c) => SORTS.includes(c)).join('').slice(0, LEN);

/** Movable type: five blocks that were never cut to quite the same height. */
function Blocks({ code, slots = false, live = false }: { code: string; slots?: boolean; live?: boolean }) {
  return (
    <span className={`on-blocks ${slots ? 'slots' : ''}`} aria-hidden="true">
      {Array.from({ length: LEN }, (_, i) => <b key={i} className={`wood ${code[i] ? 'set' : ''} ${live && i === Math.min(code.length, LEN - 1) ? 'here' : ''}`}>{code[i] ?? ''}</b>)}
    </span>
  );
}

export default function Online(p: OnlineProps) {
  const [code, setCode] = useState('');
  const slots = useRef<HTMLDivElement>(null);
  const { status } = p;
  const busy = status === 'connecting' || status === 'waiting' || status === 'found' || status === 'playing' || status === 'reconnecting';
  const bad = status === 'error' || status === 'lost';

  const type = (c: string) => {
    if (c.length > code.length) sfx(slots.current, 'type');
    setCode(c);
    // Five letters is the whole question. Nobody should have to press a button as well.
    if (c.length === LEN && c !== code) p.onJoin(c);
  };
  // Hands on a real keyboard just type. Everybody else has the type case below, which beats a phone keyboard
  // covering half of a sideways screen.
  const latest = useRef(type), now = useRef(code);
  useEffect(() => { latest.current = type; now.current = code; });
  useEffect(() => {
    if (busy) return;
    const free = (e: Event) => !(e.target as HTMLElement).matches?.('input');
    const key = (e: KeyboardEvent) => {
      if (!free(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Backspace') { e.preventDefault(); latest.current(now.current.slice(0, -1)); return; }
      const c = e.key.toUpperCase();
      if (c.length === 1 && SORTS.includes(c)) latest.current(clean(now.current + c));
    };
    const paste = (e: ClipboardEvent) => { if (free(e)) latest.current(clean(e.clipboardData?.getData('text') ?? '')); };
    addEventListener('keydown', key); addEventListener('paste', paste);
    return () => { removeEventListener('keydown', key); removeEventListener('paste', paste); };
  }, [busy]);

  if (busy) {
    const room = status === 'waiting' && p.code;
    const title = room ? 'Tell somebody' : status === 'found' || status === 'playing' ? 'Found one' : status === 'reconnecting' ? 'Hold on' : status === 'waiting' ? 'Anybody' : 'Calling';
    const line = room ? 'Read it out, or send the link. The fight starts when they walk in.'
      : status === 'found' || status === 'playing' ? `${p.rtt ? `${Math.round(p.rtt)} milliseconds away. ` : ''}Hands up.`
        : status === 'reconnecting' ? 'The line dropped. Trying it again.' : status === 'waiting' ? 'Waiting for a stranger who wants the same thing.' : 'Finding the building.';
    return (
      <Screen name="online" label={title} onBack={p.onCancel}>
        <Ground solid={0.7} end={0.98} />
        <div className={`on-page on-wait ${room ? 'room' : ''}`} aria-live="polite">
          {room ? (
            <p className="on-code"><span className="sr">{`Room code ${p.code!.split('').join(' ')}`}</span><Blocks code={p.code!} /></p>
          ) : <Fit as="h1" max={420}>{title}</Fit>}
          <p className="on-line">{line}</p>
          <div className="on-do">
            {room && <button className="act solid" data-primary onClick={p.onShare}>Send the link</button>}
            <button className={`act ${room ? '' : 'solid'}`} data-primary={room ? undefined : true} onClick={p.onCancel}>{room ? 'Close the room' : 'Never mind'}</button>
          </div>
        </div>
      </Screen>
    );
  }

  return (
    <Screen name="online" label="Online" onBack={p.onBack}>
      <div className="on-page on-idle">
        {bad && <p className="on-bad" role="alert"><b className="wood">{status === 'lost' ? 'They left' : 'No answer'}</b> {p.error ?? (status === 'lost' ? 'It does not go on anybody\u2019s record.' : 'Check the code, or the wire.')}</p>}
        <div className="on-left">
          <section className="on-quick">
            <button className="act solid" data-primary onClick={p.onQuick}>Fight anyone</button>
            <p>First stranger through the door.</p>
          </section>
          <section className="on-friend">
            <button className="act" onClick={p.onHost}>Open a room</button>
            <p>You get five letters. Give them to somebody.</p>
          </section>
          <div className="on-name">
            <label htmlFor="on-name">Fighting as</label>
            <input id="on-name" value={p.name} maxLength={16} placeholder="Stranger" onChange={(e) => p.onName(e.target.value)} autoComplete="nickname" spellCheck={false} enterKeyHint="done"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }} />
            <button className="lnk" onClick={p.onBack}>Menu</button>
          </div>
        </div>
        <section className="on-join" aria-label="Join a room">
          <h2>Somebody gave you a code?</h2>
          <div ref={slots} role="status" aria-label={code ? `Code so far: ${code.split('').join(' ')}` : 'No letters yet'}><Blocks code={code} slots live /></div>
          <div className="on-case">
            {[...SORTS].map((c) => <button key={c} className="wood" onClick={() => type(clean(code + c))}>{c}</button>)}
            <button className="wood on-del" aria-label="Take the last letter out" disabled={!code} onClick={() => type(code.slice(0, -1))}>Undo</button>
          </div>
        </section>
      </div>
    </Screen>
  );
}
