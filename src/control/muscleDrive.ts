import type RAPIER from '@dimforge/rapier2d-compat';
import {
  MUSCLE_DAMPER,
  MUSCLE_MAX_FORCE,
  MUSCLE_SPRING,
} from '../physics/constants';

export interface RuntimeMuscle {
  id: number;
  startBone: RAPIER.RigidBody;
  endBone: RAPIER.RigidBody;
  /** Local Y on start bone capsule (0 = center). */
  startLocalY: number;
  /** Local Y on end bone capsule (0 = center). */
  endLocalY: number;
  restLength: number;
  strength: number;
  canExpand: boolean;
}

export interface MuscleVisualState {
  id: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Signed drive used this step (−1..1). */
  drive: number;
  action: 'contract' | 'expand' | 'idle';
}

/** Optional scales for disco puppet modes; omit for evolve/edit defaults. */
export interface MuscleForceOptions {
  springMult?: number;
  damperMult?: number;
  maxForceMult?: number;
  /**
   * When > 0, effective rest length = rest * (1 - drive * restLengthDrive).
   * Positive drive (contract) shortens the string.
   */
  restLengthDrive?: number;
}

/** World point of local (0, localY) on a Rapier 2D body. */
export function boneLocalPoint(
  body: RAPIER.RigidBody,
  localY: number,
): { x: number; y: number } {
  const t = body.translation();
  const ang = body.rotation();
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  return {
    x: t.x - localY * sin,
    y: t.y + localY * cos,
  };
}

function pointVelocity(
  body: RAPIER.RigidBody,
  point: { x: number; y: number },
): { x: number; y: number } {
  const t = body.translation();
  const v = body.linvel();
  const w = body.angvel();
  const rx = point.x - t.x;
  const ry = point.y - t.y;
  return {
    x: v.x - w * ry,
    y: v.y + w * rx,
  };
}

/**
 * Always-on spring toward rest length + active contract/expand forces.
 * Control ∈ [-1, 1]: negative = expand, positive = contract (Evolution convention).
 * Forces applied at attachment points (torque when anchors are off-center).
 */
export function applyMuscleForces(
  muscles: RuntimeMuscle[],
  drives: number[],
  outVisual?: MuscleVisualState[],
  options?: MuscleForceOptions,
): void {
  if (outVisual) outVisual.length = 0;

  const springK = MUSCLE_SPRING * (options?.springMult ?? 1);
  const damperK = MUSCLE_DAMPER * (options?.damperMult ?? 1);
  const forceMult = options?.maxForceMult ?? 1;
  const restDrive = options?.restLengthDrive ?? 0;

  for (let i = 0; i < muscles.length; i++) {
    const m = muscles[i];
    const drive = Math.max(-1, Math.min(1, drives[i] ?? 0));
    const a = boneLocalPoint(m.startBone, m.startLocalY);
    const b = boneLocalPoint(m.endBone, m.endLocalY);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1e-6;
    const nx = dx / dist;
    const ny = dy / dist;

    const velA = pointVelocity(m.startBone, a);
    const velB = pointVelocity(m.endBone, b);
    const relVel = (velB.x - velA.x) * nx + (velB.y - velA.y) * ny;

    let targetRest = m.restLength;
    if (restDrive > 0) {
      const stretch = drive > 0 || m.canExpand ? drive * restDrive : 0;
      targetRest = m.restLength * Math.max(0.15, 1 - stretch);
    }

    // Positive when stretched → pull together; negative when compressed → push apart.
    const springF = springK * (dist - targetRest) + damperK * relVel;

    const maxF = (m.strength > 0 ? m.strength : MUSCLE_MAX_FORCE) * forceMult;
    let active = 0;
    let action: MuscleVisualState['action'] = 'idle';
    if (drive > 0.02) {
      active = drive * maxF;
      action = 'contract';
    } else if (drive < -0.02 && m.canExpand) {
      active = drive * maxF;
      action = 'expand';
    }

    // netPull > 0: pull A toward B and B toward A.
    const netPull = springF + active;
    const fx = netPull * nx;
    const fy = netPull * ny;
    m.startBone.wakeUp();
    m.endBone.wakeUp();
    m.startBone.addForceAtPoint({ x: fx, y: fy }, a, true);
    m.endBone.addForceAtPoint({ x: -fx, y: -fy }, b, true);

    if (outVisual) {
      outVisual.push({
        id: m.id,
        ax: a.x,
        ay: a.y,
        bx: b.x,
        by: b.y,
        drive,
        action,
      });
    }
  }
}
