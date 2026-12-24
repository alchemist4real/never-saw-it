import { Suspense, lazy, useMemo, useState } from 'react';
import { Fingerprint } from '../kit/Fingerprint';
import { Fit } from '../kit/Fit';
import { habits } from '../kit/habits';
import { Screen } from '../kit/Screen';
import type { ShadowProps } from './types';
import './shadow.css';

const Qr = lazy(() => import('../kit/Qr'));

export default function Shadow({ mine, incoming, shareUrl, onFight, onShareMine, onBack }: ShadowProps) {
  const [scan, setScan] = useState(false);
  const them = incoming?.name.trim() || 'Somebody', named = incoming && !/^you$/i.test(them) ? them : 'Somebody';
  const seen = useMemo(() => habits(incoming ?? mine ?? { v: 1, name: '', look: null!, c2: [], def: [], feint: 1, gap: 0, chain: 0, fights: 0 }), [incoming, mine]);
  const data = incoming ?? mine;
  const thin = !!mine && !incoming && seen.length < 2;

  return (
    <Screen name="shadow" label="Shadow" onBack={scan ? () => setScan(false) : onBack} className="newsprint onpaper">
      <div className={`sh ${data ? '' : 'none'}`}>
        <div className="sh-print">
          {data && !scan && <Fingerprint data={data} />}
          {scan && <Suspense fallback={null}><div className="sh-qr"><Qr text={shareUrl} label="Code to scan with a phone camera" /></div></Suspense>}
        </div>
        <div className="sh-say">
          <Fit as="h1" max={220}>{incoming ? `${named} sent this` : mine ? 'We know you' : 'No shadow yet'}</Fit>
          {incoming ? (
            <>
              <p className="sh-lead">A shadow. It throws what {named} throws, when {named} throws it. {named} does not have to be awake.</p>
              <ul className="sh-list">
                {seen.slice(0, 1).map((h) => <li key={h.text}>{h.text.replace(/^You start/, 'Starts').replace(/ you /, ' ')}</li>)}
                {seen.slice(1, 4).map((h) => <li key={h.text}><span className="sh-bar" style={{ width: `${Math.min(96, 34 + h.text.length * 1.5)}%` }} /><span className="sr">withheld</span></li>)}
              </ul>
              <p className="sh-foot">The rest you can find out the usual way.</p>
            </>
          ) : mine ? (
            <>
              <ul className="sh-list">
                {thin ? <li>You have not repeated yourself yet. <i>Give it a few more rounds.</i></li> : seen.map((h) => <li key={h.text}>{h.text} <i>{h.rate}</i></li>)}
              </ul>
              <p className="sh-foot">{mine.fights === 1 ? 'One fight' : `${mine.fights} fights`} on file. Every ridge is a situation, thick where you always do the same thing. Send it to somebody and they fight you while you sleep.</p>
            </>
          ) : (
            <p className="sh-lead">Fight somebody on the card. We will write down everything you do twice. Then you can send it to a friend, and they can fight you without you.</p>
          )}
          <div className="sh-do">
            {incoming ? <button className="act solid" data-primary onClick={onFight}>Fight {named === 'Somebody' ? 'it' : named.split(' ')[0].slice(0, 12)}</button>
              : mine ? <button className="act solid" data-primary onClick={onShareMine} disabled={!shareUrl}>Send it</button> : null}
            {mine && !incoming && <button className="act" onClick={onFight}>Fight yourself</button>}
            {mine && !incoming && shareUrl && <button className="lnk" onClick={() => setScan((s) => !s)}>{scan ? 'Show the print' : 'Show a code'}</button>}
            <button className="lnk" data-primary={data ? undefined : true} onClick={onBack}>Menu</button>
          </div>
        </div>
      </div>
    </Screen>
  );
}
