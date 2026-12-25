import { useState } from 'react';
import { STUDIO } from '../../app/brand';
import { CODE_LENGTH, CODE_LETTERS, cleanCode } from '../../app/account';
import { Screen } from '../kit/Screen';
import type { LicenceProps } from './types';
import './online.css';
import './licence.css';

const TROUBLE = {
  unknown: 'No licence with that code. Check the letters.',
  slow: 'Too many tries. Give it ten minutes.',
  offline: 'The office is not answering. Nothing is lost. Try again in a minute.',
};
const SYNC = { idle: '', busy: 'Filing it.', saved: 'On file.', offline: 'Not filed yet. It goes when the line is back.' };
const why = (e: unknown) => TROUBLE[(e as { why?: keyof typeof TROUBLE } | null)?.why ?? 'offline'] ?? TROUBLE.offline;
const groups = (c: string) => Array.from({ length: CODE_LENGTH / 4 }, (_, i) => c.slice(i * 4, i * 4 + 4));

export default function Licence(p: LicenceProps) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState('');
  const [sure, setSure] = useState<'out' | 'tear' | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const run = (job: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setBad('');
    job().then(() => { setTyped(''); setSure(null); }, (e: unknown) => setBad(why(e))).finally(() => setBusy(false));
  };
  const type = (s: string) => {
    if (busy) return;
    const c = cleanCode(s);
    setTyped(c); setBad('');
    if (c.length === CODE_LENGTH && c !== typed) run(() => p.onSignIn(c));
  };

  if (p.code) {
    return (
      <Screen name="licence" label="Your licence" onBack={sure ? () => setSure(null) : p.onBack}>
        <div className="li li-have">
          <article className="li-card">
            <header><h1 className="wood">Boxing licence</h1><p>Issued by {STUDIO}</p></header>
            <dl>
              <div><dt>Name</dt><dd>{p.name.trim() || 'The Challenger'}</dd></div>
              <div><dt>Beaten</dt><dd>{p.beaten} of {p.of}</dd></div>
              <div><dt>Lost</dt><dd>{p.losses}</dd></div>
            </dl>
            <p className="li-code"><span className="sr">{`Your code: ${p.code.split('').join(' ')}`}</span>{groups(p.code).map((g, i) => <b key={i} className="wood" aria-hidden="true">{g}</b>)}</p>
          </article>
          <div className="li-side">
            {sure ? (
              <>
                <p role="alert">{bad || (sure === 'out' ? 'Have you got the code written down? Without it you cannot come back in.' : 'This deletes the licence for good, on every phone. What you won stays on this one.')}</p>
                <button className="act solid" data-primary onClick={() => setSure(null)}>Keep it</button>
                <button className="act" disabled={busy} onClick={() => (sure === 'out' ? (p.onSignOut(), setSure(null)) : run(p.onRemove))}>{sure === 'out' ? 'Sign out' : 'Tear it up'}</button>
              </>
            ) : (
              <>
                <p>Write the code down. Whoever has it is you, and nobody can look it up if you lose it.</p>
                <button className="act solid" data-primary onClick={p.onBack}>Done</button>
                <button className="act" onClick={() => void p.onCopy().then(setCopied, () => setCopied(false))}>{copied === null ? 'Copy the code' : copied ? 'Copied' : 'Could not copy'}</button>
                <button className="act" onClick={() => setSure('out')}>Sign out</button>
                <button className="act" onClick={() => setSure('tear')}>Delete it</button>
                <p className="li-sync" role="status">{SYNC[p.sync]}</p>
              </>
            )}
          </div>
        </div>
      </Screen>
    );
  }

  return (
    <Screen name="licence" label="Account" onBack={p.onBack}>
      <div className="li li-none">
        <div className="li-new">
          <button className="act solid" data-primary disabled={busy} onClick={() => run(p.onCreate)}>{busy && !typed ? 'One moment' : 'Get a licence'}</button>
          <p>Your account is one code. No email, no password. It takes your record, your boxer and your habits to any phone.</p>
          {bad && <p className="li-bad" role="alert">{bad}</p>}
          <div className="on-name">
            <label htmlFor="li-name">Name on it</label>
            <input id="li-name" value={p.name} maxLength={16} placeholder="The Challenger" autoComplete="nickname" spellCheck={false} enterKeyHint="done" onChange={(e) => p.onName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }} />
            <button className="lnk" onClick={p.onBack}>Back</button>
          </div>
        </div>
        <section className="on-join" aria-label="Sign in with a code">
          <h2><label htmlFor="li-code">{busy && typed ? 'Looking you up' : 'Already have one? Put the code in.'}</label></h2>
          {/* inputMode none: a long press can paste, but no phone keyboard comes up over the letters below. */}
          <input id="li-code" className="li-in wood" inputMode="none" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX" value={groups(typed).filter(Boolean).join('-')} readOnly={busy}
            onChange={(e) => type(typed.length && e.target.value.length < groups(typed).filter(Boolean).join('-').length && cleanCode(e.target.value) === typed ? typed.slice(0, -1) : e.target.value)} />
          <div className="on-case">
            {[...CODE_LETTERS].map((c) => <button key={c} className="wood" onClick={() => type(typed + c)}>{c}</button>)}
            <button className="wood on-del" aria-label="Take the last letter out" disabled={!typed || busy} onClick={() => type(typed.slice(0, -1))}>Undo</button>
          </div>
        </section>
      </div>
    </Screen>
  );
}
