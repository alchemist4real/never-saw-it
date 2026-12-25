/** Everything the shell passes in. Screens hold no global state and import nothing heavy. */
import type { FightResult, Look, NetStatus, Opponent, ShadowData } from '../../contracts';
import type { InputMask, Side } from '../../sim';
import type { Progress, Settings } from '../../app/store';

export type { Progress, Settings };

export interface PresentsProps {
  /** Called once, after about a second and a half or at the first input. */
  onDone(): void;
}

export interface TitleProps {
  firstTime: boolean;
  hasShadow: boolean;
  onGym(): void;
  onCard(): void;
  onShadow(): void;
  onOnline(): void;
  onSettings(): void;
}

export interface CardProps {
  roster: Opponent[];
  /** Keyed by opponent spec id. */
  progress: Record<string, Progress>;
  onPick(i: number): void;
  onBack(): void;
}

export interface CornerPick { mask: InputMask; label: string; line: string }
export interface CornerProps {
  round: number;
  /** Colour of the belief shown is the other side's: it is his head. */
  mySide: Side;
  /** Judges' cards per completed round: [mine, his]. */
  cards: [number[], number[]];
  insights: string[];
  aboutHim: string[];
  /** His distribution over my next punch, indexed by Punch. */
  belief: number[];
  picks: CornerPick[];
  /** Mask of the choice made, 0 = none yet. */
  picked: InputMask;
  waiting: boolean;
  secondsLeft: number;
  onPick(mask: InputMask): void;
}

export interface PaperProps {
  result: FightResult;
  opponentTagline: string;
  onRematch(): void;
  onNext?(): void;
  onMenu(): void;
  /** Hands over the finished picture (1080x1350) and the line that goes with it. */
  onShare(blob: Blob, text: string): void;
  siteUrl: string;
  /** So the paper can say "she" when it should. Defaults to "he". */
  opponentFrame?: 'm' | 'f';
}

export interface ShadowProps {
  mine: ShadowData | null;
  incoming: ShadowData | null;
  shareUrl: string;
  onFight(): void;
  onShareMine(): void;
  onBack(): void;
}

export interface OnlineProps {
  status: NetStatus;
  code?: string;
  error?: string;
  rtt?: number;
  name: string;
  shareUrl: string;
  onName(name: string): void;
  onQuick(): void;
  onHost(): void;
  onJoin(code: string): void;
  onCancel(): void;
  onShare(): void;
  onBack(): void;
}

export interface SettingsProps {
  settings: Settings;
  onChange(s: Settings): void;
  /** Opens the look editor. Absent when settings are opened over a fight. */
  onFighter?(): void;
  /** Opens the account. Absent when accounts are closed, or over a fight. */
  onAccount?(): void;
  onBack(): void;
}

export interface LicenceProps {
  /** null: no account on this phone. */
  code: string | null;
  sync: 'idle' | 'busy' | 'saved' | 'offline';
  name: string;
  beaten: number; of: number; losses: number;
  onName(name: string): void;
  /** These reject with an AccountError. */
  onCreate(): Promise<void>;
  onSignIn(code: string): Promise<void>;
  onRemove(): Promise<void>;
  onSignOut(): void;
  /** True if it reached the clipboard. */
  onCopy(): Promise<boolean>;
  onBack(): void;
}

export interface FighterProps {
  look: Look;
  southpaw: boolean;
  onChange(look: Look, southpaw: boolean): void;
  onBack(): void;
}

export interface PauseProps {
  /** Online: the other man does not stop. */
  live: boolean;
  onResume(): void;
  onSettings(): void;
  onQuit(): void;
}

export interface LoadingProps {
  /** What we are waiting for, plain words. */
  line?: string;
}
