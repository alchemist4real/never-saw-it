import { memo, useEffect, useRef } from 'react';
import type { FrameBus } from '../../contracts';
import type { Settings } from '../../app/store';
import { other, type Side } from '../../sim';
import '../theme.css';
import './hud.css';
import { HudDriver } from './driver';
import { HANDS } from './words';
import { foe } from '../kit/foe';

export interface HudProps {
  bus: FrameBus;
  mySide: Side;
  names: [string, string];
  showTouch: boolean;
  handed: 'left' | 'right';
  belief: Settings['belief'];
}

const Compass = ({ half }: { half: 'punch' | 'guard' }) => (
  <div className={`hud-compass hud-${half}`}>
    {HANDS[half].map((h) => (
      <span key={h.at} className={`wood at-${h.at}`} data-bit={h.bit}><b /><i>{h.word}</i></span>
    ))}
  </div>
);

/** No bars. His name stands while he stands, breath is a line that breathes, and his mind is set in type. */
function Hud({ bus, mySide, names, showTouch, handed, belief }: HudProps) {
  const root = useRef<HTMLDivElement>(null);
  const [a, b] = names;
  useEffect(() => {
    const d = new HudDriver(root.current!, { mySide, names: [a, b], touch: showTouch, belief: belief !== 'off' });
    const off = bus.on(d.frame);
    return () => { off(); d.dispose(); };
  }, [bus, mySide, a, b, showTouch, belief]);

  return (
    <div ref={root} className={`nsi hud belief-${other(mySide)} mine-${mySide} ${handed === 'left' ? 'lefty' : ''}`}>
      <button type="button" className="hud-pause" aria-label="Pause" onClick={(e) => {
        // Not left focused: the next SPACE has to be a guard.
        e.currentTarget.blur();
        dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }));
      }} />
      <div aria-hidden="true">
      <div className="hud-ink" data-h="ink"><i /><i /><i /><i /></div>

      <div className="hud-top">
        <div className="hud-man">
          <div className="hud-name wood" data-h="name-me" />
          <canvas className="hud-gas" data-h="gas-me" />
          <p data-h="line-me" />
        </div>
        <div className="hud-clock">
          <div data-h="clock" />
          <p data-h="round" />
        </div>
        <div className="hud-man hud-him">
          <div className="hud-name wood" data-h="name-him" />
          <canvas className="hud-gas" data-h="gas-him" />
          <p data-h="line-him" />
        </div>
      </div>

      <div className="hud-mind" hidden={belief === 'off'}>
        <p>{foe('He expects')}</p>
        <div className="hud-block">
          <svg data-h="stack" viewBox="0 0 100 100" preserveAspectRatio="none" />
          <div className="hud-torn" data-h="torn">
            <svg preserveAspectRatio="none"><path /></svg>
            <svg preserveAspectRatio="none"><path /></svg>
            <i />
          </div>
        </div>
        <div className="hud-pct wood" data-h="pct" />
      </div>

      <div className="hud-call" data-h="call"><div className="wood" data-h="call-word" /><p data-h="call-line" /></div>
      <div className="hud-big" data-h="big"><div className="wood" data-h="big-word" /><p data-h="big-line" /></div>

      <div className="ct" data-h="count">
        <div className="ct-lids" data-c="lids"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M0 0H100V100Q50 42 0 100Z" /></svg><svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M0 100H100V0Q50 58 0 0Z" /></svg></div>
        <div className="ct-num wood" data-c="num" />
        <div className="ct-mem wood" data-c="mem" />
        <div className="ct-test">
          <p data-c="ask" />
          <ol data-c="slots" className="wood"><li /><li /><li /><li /><li /></ol>
        </div>
      </div>

      <div className="hud-hints" data-h="hints"><Compass half="guard" /><Compass half="punch" /></div>
      </div>
    </div>
  );
}

export default memo(Hud);
