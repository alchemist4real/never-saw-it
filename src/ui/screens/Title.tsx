import { Screen } from '../kit/Screen';
import { Ground } from '../kit/Ground';
import { Wordmark } from '../kit/Wordmark';
import { STUDIO } from '../../app/brand';
import type { TitleProps } from './types';
import './title.css';

export default function Title({ firstTime, hasShadow, onGym, onCard, onShadow, onOnline, onSettings }: TitleProps) {
  return (
    <Screen name="title" label="Never Saw It" className={firstTime ? 'first' : ''}>
      <Ground solid={0.4} end={0.66} />
      <div className="ti">
        <div className="ti-top">
          <p className="ti-by"><b>{STUDIO}</b> presents</p>
          <h1><Wordmark live /></h1>
        </div>
        {firstTime ? (
          <div className="ti-first">
            <p>The punch that knocks you out is the one you don{'\u2019'}t see. Learn to throw it.</p>
            <button className="act solid" data-primary onClick={onGym}>Get in the ring</button>
            <div className="ti-links"><button className="lnk" onClick={onCard}>Skip to the fights</button><button className="lnk" onClick={onSettings}>Settings</button></div>
          </div>
        ) : (
          <nav className="ti-menu" aria-label="Fights">
            <button className="act solid" data-primary onClick={onCard}>The card</button>
            <button className="act" onClick={onOnline}>Online</button>
            <button className="act" onClick={onShadow}>{hasShadow ? 'Your shadow' : 'Shadows'}</button>
            <div className="ti-links"><button className="lnk" onClick={onGym}>The gym</button><button className="lnk" onClick={onSettings}>Settings</button></div>
          </nav>
        )}
      </div>
    </Screen>
  );
}
