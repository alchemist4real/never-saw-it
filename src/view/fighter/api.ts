import type * as THREE from 'three';
import type { FighterState, Punch, SimState } from '../../sim';

/** Metres between the two rig origins. Reach, lunges and contact are authored for this spacing. */
export const FIGHT_DISTANCE = 1.15;

export interface FighterRig {
  /** Feet at the origin, facing +Z toward the opponent. Place rig 0 at z=-D/2 and rig 1 at z=+D/2 turned by PI. */
  object: THREE.Object3D;
  /** cur/prev states + alpha for interpolation; dt seconds. dist = metres to opponent. */
  update(f: FighterState, prev: FighterState, opp: FighterState, s: SimState, alpha: number, dt: number, dist: number): void;
  /** 'full' | 'fp' = own eyes: hide head/neck/torso, keep arms+gloves. */
  setView(mode: 'full' | 'fp'): void;
  /** Eye point, moves with slips/ducks/hits. */
  headWorld(out: THREE.Vector3): THREE.Vector3;
  /** Camera-style orientation: -Z looks where he looks. */
  headQuat(out: THREE.Quaternion): THREE.Quaternion;
  gloveWorld(hand: 'lead' | 'rear', out: THREE.Vector3): THREE.Vector3;
  dispose(): void;
}

/** Same frame as rig.object: add it as a child of rig.object (or copy its transform). */
export interface Phantom {
  object: THREE.Object3D;
  set(punch: Punch, phase: number, strength: number): void;
  dispose(): void;
}
