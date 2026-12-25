import { useId, type CSSProperties, type ReactNode } from 'react';
import { Screen } from '../kit/Screen';
import { STUDIO } from '../../app/brand';
import type { Settings as S, SettingsProps } from './types';
import './settings.css';

function Row({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return <div className="st-row"><div className="st-l"><p>{label}</p>{note && <small>{note}</small>}</div><div className="st-c">{children}</div></div>;
}

/** Options as words. The one you have is inked. */
export function Words<T extends string | number | boolean>({ label, value, of, onPick }: { label: string; value: T; of: readonly (readonly [T, string])[]; onPick(v: T): void }) {
  return (
    <div role="group" aria-label={label} className="words choice">
      {of.map(([v, t]) => <button key={String(v)} className={`act ${v === value ? 'on' : ''}`} aria-pressed={v === value} onClick={() => onPick(v)}>{t}</button>)}
    </div>
  );
}

/** A native range on a printer's ruler. */
export function Ruler({ label, value, onChange, min = 0, max = 100, step = 5, text }: { label: string; value: number; onChange(v: number): void; min?: number; max?: number; step?: number; text?: string }) {
  const id = useId(), u = (value - min) / (max - min);
  return (
    <span className="ruler" style={{ '--u': u } as CSSProperties}>
      <label htmlFor={id} className="sr">{label}</label>
      <svg viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true">{Array.from({ length: 21 }, (_, i) => <path key={i} d={`M${i * 10} 20V${i % 10 === 0 ? 2 : i % 5 === 0 ? 7 : 12}`} />)}</svg>
      <i aria-hidden="true" />
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={text} onChange={(e) => onChange(Number(e.target.value))} />
    </span>
  );
}

export default function Settings({ settings: s, onChange, onFighter, onAccount, onBack }: SettingsProps) {
  const set = <K extends keyof S>(k: K, v: S[K]) => onChange({ ...s, [k]: v });
  const pct = (v: number) => (v < 0.005 ? 'Off' : String(Math.round(v * 100)));
  return (
    <Screen name="settings" label="Settings" onBack={onBack}>
      <div className="st">
        <header>
          <h1 className="wood">House<br />rules</h1>
          <label className="st-name"><span>Name, for the papers</span>
            <input value={s.name} maxLength={16} placeholder="The Challenger" autoComplete="nickname" spellCheck={false} enterKeyHint="done"
              onChange={(e) => set('name', e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }} />
          </label>
          <div className="st-go"><button className="act solid" data-primary onClick={onBack}>Done</button>{onFighter && <button className="act" onClick={onFighter}>Your boxer</button>}</div>
        </header>
        <div className="st-list scroll">
          {onAccount && <Row label="Account" note="Keep your record on any phone. No email."><button className="act st-acc" onClick={onAccount}>Your licence</button></Row>}
          <Row label="Show belief" note={s.belief === 'full' ? 'You see what he expects, and what you do.' : s.belief === 'his' ? 'You see what he expects. Your own habits are your business.' : 'You see two people fighting. Good luck.'}>
            <Words label="Show belief" value={s.belief} onPick={(v) => set('belief', v)} of={[['full', 'Both'], ['his', 'His'], ['off', 'Nothing']]} />
          </Row>
          <Row label="Punching hand" note="Which side of the screen punches.">
            <Words label="Punching hand" value={s.handed} onPick={(v) => set('handed', v)} of={[['right', 'Right'], ['left', 'Left']]} />
          </Row>
          <Row label="Sound"><Ruler label="Sound" value={Math.round(s.master * 100)} text={pct(s.master)} onChange={(v) => set('master', v / 100)} /><output>{pct(s.master)}</output></Row>
          <Row label="Music"><Ruler label="Music" value={Math.round(s.music * 100)} text={pct(s.music)} onChange={(v) => set('music', v / 100)} /><output>{pct(s.music)}</output></Row>
          <Row label="Picture" note={s.quality === 'auto' ? 'We look at your phone and decide.' : s.quality === 'low' ? 'Cooler phone, plainer ring.' : undefined}>
            <Words label="Picture" value={s.quality} onPick={(v) => set('quality', v)} of={[['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]} />
          </Row>
          <Row label="Vibration"><Words label="Vibration" value={s.haptics} onPick={(v) => set('haptics', v)} of={[[true, 'On'], [false, 'Off']]} /></Row>
          <Row label="Movement" note={s.reducedMotion ? 'No shake, no slow motion.' : undefined}><Words label="Movement" value={s.reducedMotion} onPick={(v) => set('reducedMotion', v)} of={[[false, 'Full'], [true, 'Less']]} /></Row>
          <p className="st-by">Never Saw It is a game by <b>{STUDIO}</b></p>
        </div>
      </div>
    </Screen>
  );
}
