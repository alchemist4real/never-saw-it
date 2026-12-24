/** Public face of the fighters. Import this module dynamically: it pulls in the sculpt. */
import type { Look } from '../../contracts';
import type { FighterRig, Phantom } from './api';
import { buildPhantom } from './phantom';
import { buildRig, warm, type Rig } from './rig';

export { FIGHT_DISTANCE } from './api';
export type { FighterRig, Phantom } from './api';

export function createFighterRig(look: Look, southpaw: boolean): Promise<FighterRig> { return buildRig(look, southpaw); }

/** The punch he believes in, in the ink of the corner it comes from. Add `.object` to `rig.object`. */
export function createPhantom(rig: FighterRig, color: number): Phantom { return buildPhantom(rig as Rig, color); }

/** Fetches and dresses a look ahead of time; the next createFighterRig with it is immediate. */
export function prewarm(look: Look): Promise<void> { return warm(look); }
