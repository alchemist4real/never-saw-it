import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import '../theme.css';
import { installInk } from './ink';
import { useNav } from './nav';

export interface ScreenProps {
  name: string;
  /** Accessible name of the screen. */
  label: string;
  onBack?: () => void;
  /** Any key, tap or pad press. Used to cut an entrance animation short. */
  onAny?: () => void;
  className?: string;
  children: ReactNode;
}

/** Root of every screen: size container, focus home, keyboard and gamepad. */
export function Screen({ name, label, onBack, onAny, className = '', children }: ScreenProps) {
  const ref = useRef<HTMLElement>(null);
  const back = useRef(onBack), any = useRef(onAny);
  useEffect(() => { back.current = onBack; any.current = onAny; });
  const doBack = useCallback(() => back.current?.(), []);
  const doAny = useCallback(() => any.current?.(), []);
  useEffect(installInk, []);
  useNav(ref, onBack ? doBack : undefined, doAny);
  return (
    <section ref={ref} tabIndex={-1} aria-label={label} className={`nsi nsi-${name} ${className}`} onPointerDown={doAny}>
      {children}
    </section>
  );
}
