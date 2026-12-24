import { memo, useEffect, useRef, useState } from 'react';
import type { FrameBus, InputSource } from '../contracts';
import { hands, type Device } from '../input/hub';
import { getSave } from '../app/store';
import { IN, Phase } from '../sim';
import '../ui/theme.css';
import './gym.css';
import type { GymScript } from './script';

interface Props { gym: GymScript; bus: FrameBus; input: InputSource | null; onSkip(): void }

const GUARDS = IN.GUARD | IN.SLIP_L | IN.SLIP_R | IN.DUCK | IN.PULL;
const SHOW: Record<number, { how: string; go: string; key: string; pad: string }> = {
  [IN.JAB]: { how: 'Tap', go: 'tap', key: 'J', pad: 'X' },
  [IN.CROSS]: { how: 'Swipe left', go: 'left', key: 'K', pad: 'Y' },
  [IN.HOOK]: { how: 'Swipe right', go: 'right', key: 'L', pad: 'B' },
  [IN.UPPER]: { how: 'Swipe up', go: 'up', key: 'I', pad: 'RB' },
  [IN.BODY]: { how: 'Swipe down', go: 'down', key: 'M', pad: 'A' },
  [IN.GUARD]: { how: 'Touch', go: 'tap', key: 'SPACE', pad: 'LT' },
  [IN.DUCK]: { how: 'Swipe down', go: 'down', key: 'S', pad: 'LS' },
};

function Hand({ bit, device, second }: { bit: number; device: Device; second: boolean }) {
  const s = SHOW[bit];
  const left = ((bit & GUARDS) !== 0) !== (getSave().settings.handed === 'left');
  return (
    <div className={`gym-hand ${left ? 'gym-l' : 'gym-r'} ${second ? 'second' : ''}`} aria-hidden="true">
      {device === 'touch'
        ? <div className={`gym-pad go-${s.go}`}><u /><i /></div>
        : <div className="gym-key wood">{device === 'keyboard' ? s.key : s.pad}</div>}
      <p>{device === 'touch' ? s.how : bit === IN.JAB ? 'Jab' : bit === IN.CROSS ? 'Cross' : bit === IN.HOOK ? 'Hook' : bit === IN.UPPER ? 'Uppercut' : bit === IN.GUARD ? 'Guard' : bit === IN.DUCK ? 'Duck' : ''}</p>
    </div>
  );
}

/** Two lines at most, broken where they come out nearest in length. */
function lines(t: string): string[] {
  if (t.length < 9) return t ? [t] : [];
  let at = -1;
  for (let i = t.indexOf(' '); i >= 0; i = t.indexOf(' ', i + 1)) if (at < 0 || Math.abs(t.length / 2 - i) < Math.abs(t.length / 2 - at)) at = i;
  return at < 0 ? [t] : [t.slice(0, at), t.slice(at + 1)];
}

/** The cornerman. One short sentence, one gesture, on the side of the hand that has to do it. */
function GymOverlay({ gym, bus, input, onSkip }: Props) {
  const [v, setV] = useState(gym.version);
  const [device, setDevice] = useState<Device>(input?.lastDevice ?? hands.device);
  const [busy, setBusy] = useState(false);
  const live = useRef({ v, device, busy });
  live.current = { v, device, busy };

  useEffect(() => {
    hands.coached = true;
    const off = bus.on((f) => {
      const l = live.current;
      if (gym.version !== l.v) setV(gym.version);
      if (hands.device !== l.device) setDevice(hands.device);
      const b = f.cur.phase !== Phase.FIGHT;
      if (b !== l.busy) setBusy(b);
    });
    return () => { off(); hands.coached = false; };
  }, [gym, bus]);

  const s = gym.current(), d = s.demo;
  const lefty = getSave().settings.handed === 'left';
  const demoLeft = d ? ((d.bit & GUARDS) !== 0) !== lefty : lefty;
  return (
    <div className={`nsi gym ${busy ? 'busy' : ''} ${d?.then ? 'both' : demoLeft ? 'say-r' : 'say-l'}`}>
      <div className="gym-say" role="status">
        <div key={s.title + v} className="wood">{lines(s.title).map((l) => <span key={l}>{l} </span>)}</div>
        {s.line && <p key={s.line}><span>{s.line}</span></p>}
      </div>
      {d && <Hand key={`${s.id}${d.bit}`} bit={d.bit} device={device} second={false} />}
      {d?.then && <Hand key={`${s.id}${d.then}`} bit={d.then} device={device} second />}
      <div className="gym-out">
        {gym.lesson === 2 && <button type="button" className="lnk" onClick={(e) => { e.currentTarget.blur(); gym.skip(); }}>Next</button>}
        <button type="button" className="lnk" onClick={onSkip}>{gym.lesson === 1 ? 'Skip' : 'Leave'}</button>
      </div>
    </div>
  );
}

export default memo(GymOverlay);
