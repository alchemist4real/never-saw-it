import { useEffect, useRef } from 'react';
import { STUDIO } from '../../app/brand';
import { Fit } from '../kit/Fit';
import { Screen } from '../kit/Screen';
import type { PresentsProps } from './types';
import './presents.css';

const LENGTH = 1450;

/** The promoter's card. One flash, one name, gone. Any key, tap or button ends it early. */
export default function Presents({ onDone }: PresentsProps) {
  const done = useRef(false), cb = useRef(onDone);
  useEffect(() => { cb.current = onDone; });
  const end = () => { if (!done.current) { done.current = true; cb.current(); } };
  useEffect(() => { const t = setTimeout(end, LENGTH); return () => clearTimeout(t); }, []);
  const cut = STUDIO.lastIndexOf(' ');
  return (
    <Screen name="presents" label={`${STUDIO} presents`} onAny={end}>
      <div className="pr" aria-hidden="true">
        <Fit exact>{STUDIO.slice(0, cut)}</Fit>
        <p className="wood"><span>{STUDIO.slice(cut + 1)}</span> <i>presents</i></p>
      </div>
    </Screen>
  );
}
