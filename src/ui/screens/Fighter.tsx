import { useState } from 'react';
import type { Look } from '../../contracts';
import { Ground } from '../kit/Ground';
import { Screen } from '../kit/Screen';
import { Ruler, Words } from './Settings';
import type { FighterProps } from './types';
import './fighter.css';

const TABS = ['Body', 'Head', 'Kit'] as const;
const HAIR: [Look['hair'], string][] = [['bald', 'None'], ['crop', 'Crop'], ['flat', 'Flat top'], ['afro', 'Afro'], ['braids', 'Braids'], ['mohawk', 'Mohawk'], ['bun', 'Bun'], ['slick', 'Slick']];
const CUT: [Look['trunks']['pattern'], string][] = [['plain', 'Plain'], ['side', 'Stripe'], ['band', 'Band'], ['check', 'Check'], ['split', 'Halves']];

/** Greys, chosen from a printer's step wedge. */
function Wedge({ label, value, onPick, from = 0.04, to = 0.92, n = 5 }: { label: string; value: number; onPick(v: number): void; from?: number; to?: number; n?: number }) {
  const steps = Array.from({ length: n }, (_, i) => +(from + ((to - from) * i) / (n - 1)).toFixed(3));
  const near = steps.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a));
  return (
    <div role="group" aria-label={label} className="wedge">
      {steps.map((v, i) => { const g = Math.round(255 * v ** 0.72); return <button key={v} aria-label={`${label} ${i + 1} of ${n}`} aria-pressed={v === near} style={{ background: `rgb(${g} ${g} ${g})`, color: v > 0.42 ? '#0b0b0c' : '#e9e6df' }} onClick={() => onPick(v)} />; })}
    </div>
  );
}

const Line = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="fg-line"><p>{label}</p>{children}</div>;

/** The ring behind this screen belongs to the boxer being dressed. Controls keep to the left, or the bottom. */
export default function Fighter({ look, southpaw, onChange, onBack }: FighterProps) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Body');
  const set = (p: Partial<Look>) => onChange({ ...look, ...p }, southpaw);
  const trunks = (p: Partial<Look['trunks']>) => set({ trunks: { ...look.trunks, ...p } });
  const pct = (v: number) => Math.round(v * 100);
  return (
    <Screen name="fighter" label="Your boxer" onBack={onBack}>
      <Ground solid={0.46} end={0.58} />
      <div className="fg">
        <header className="choice" role="group" aria-label="What to change">
          {TABS.map((t) => <button key={t} className={`act ${t === tab ? 'on' : ''}`} aria-pressed={t === tab} onClick={() => setTab(t)}>{t}</button>)}
        </header>
        <div className="fg-set scroll" key={tab}>
          {tab === 'Body' && <>
            <Line label="Build"><Words label="Build" value={look.frame} of={[['m', 'Man'], ['f', 'Woman']]} onPick={(frame) => set({ frame })} /></Line>
            <Line label="Skin"><Wedge label="Skin" value={look.skin} from={0.14} to={0.84} onPick={(skin) => set({ skin })} /></Line>
            <Line label="Weight"><Ruler label="Weight" min={-100} max={100} step={10} value={pct(look.mass)} onChange={(v) => set({ mass: v / 100 })} /></Line>
            <Line label="Height"><Ruler label="Height" min={-100} max={100} step={10} value={pct(look.height)} onChange={(v) => set({ height: v / 100 })} /></Line>
            <Line label="Condition"><Ruler label="Condition" step={10} value={pct(look.cut)} onChange={(v) => set({ cut: v / 100 })} /></Line>
            <Line label="Leads with"><Words label="Leads with" value={southpaw} of={[[false, 'Left'], [true, 'Right']]} onPick={(v) => onChange(look, v)} /></Line>
          </>}
          {tab === 'Head' && <>
            <Line label="Hair"><Words label="Hair" value={look.hair} of={HAIR} onPick={(hair) => set({ hair })} /></Line>
            <Line label="Hair tone"><Wedge label="Hair tone" value={look.hairTone} onPick={(hairTone) => set({ hairTone })} /></Line>
            <Line label="Beard"><Words label="Beard" value={look.beard} of={[[0, 'None'], [1, 'Short'], [2, 'Full']]} onPick={(beard) => set({ beard: beard as Look['beard'] })} /></Line>
            <Line label="Brow"><Ruler label="Brow" step={10} value={pct(look.brow)} onChange={(v) => set({ brow: v / 100 })} /></Line>
            <Line label="Nose broken"><Ruler label="Nose broken" step={10} value={pct(look.nose)} onChange={(v) => set({ nose: v / 100 })} /></Line>
          </>}
          {tab === 'Kit' && <>
            <Line label="Trunks"><Wedge label="Trunks" value={look.trunks.tone} onPick={(tone) => trunks({ tone })} /></Line>
            <Line label="Trim"><Wedge label="Trim" value={look.trunks.trim} onPick={(trim) => trunks({ trim })} /></Line>
            <Line label="Pattern"><Words label="Pattern" value={look.trunks.pattern} of={CUT} onPick={(pattern) => trunks({ pattern })} /></Line>
            <Line label="Gloves"><Wedge label="Gloves" value={look.gloveTone} onPick={(gloveTone) => set({ gloveTone })} /></Line>
            <Line label="Boots"><Wedge label="Boots" value={look.bootTone} onPick={(bootTone) => set({ bootTone })} /></Line>
            <Line label="Ink"><Words label="Ink" value={look.tattoo ?? 'none'} of={[['none', 'None'], ['chest', 'Chest'], ['sleeve', 'Sleeve']]} onPick={(tattoo) => set({ tattoo })} /></Line>
          </>}
        </div>
        <button className="act solid fg-done" data-primary onClick={onBack}>That{'\u2019'}s me</button>
      </div>
    </Screen>
  );
}
