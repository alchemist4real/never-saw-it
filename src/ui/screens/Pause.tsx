import { Ground } from '../kit/Ground';
import { Screen } from '../kit/Screen';
import type { PauseProps } from './types';
import './pause.css';

export default function Pause({ live, onResume, onSettings, onQuit }: PauseProps) {
  return (
    <Screen name="pause" label="Paused" onBack={onResume}>
      <Ground solid={0.5} end={0.86} />
      <div className="ps">
        <h1 className="wood">{live ? 'Still on' : 'Break'}</h1>
        {live && <p>Online there is no bell for you alone. Your opponent is still swinging.</p>}
        <button className="act solid" data-primary onClick={onResume}>Box</button>
        <button className="act" onClick={onSettings}>Settings</button>
        <button className="act" onClick={onQuit}>Throw in the towel<small>Leaves the fight</small></button>
      </div>
    </Screen>
  );
}
