import type { EnvScoreRegion, EnvTerrain } from '../env/types';
import type { SpawnedCreature } from '../physics/spawn';
import { LOCOMOTION_SLOT as slot } from './locomotionChannels';
import {
  bodyTouchesWorld,
  sampleWorldSurface,
  type WorldSurfaceContext,
  type WorldSurfaceVisual,
} from '../physics/worldSurface';
import {
  ANG_VEL_SCALE,
  FOOT_CLEARANCE_SCALE,
  GROUND_CONTACT_Y,
  HEIGHT_SCALE,
  OBS_COUNT,
  clampPhaseClockHz,
  VEL_SCALE,
} from './constants';

/** Joint indices used for foot contact / lift (marked feet, else all). */
export function footJointIndices(creature: SpawnedCreature): number[] {
  const marked: number[] = [];
  for (let i = 0; i < creature.joints.length; i++) {
    if (creature.joints[i].isFoot) marked.push(i);
  }
  if (marked.length > 0) return marked;
  return creature.joints.map((_, i) => i);
}

/** Max world Y among marked head joints, or null if none marked. */
export function maxHeadY(creature: SpawnedCreature): number | null {
  let max: number | null = null;
  for (const j of creature.joints) {
    if (!j.isHead) continue;
    const y = j.body.translation().y;
    max = max === null ? y : Math.max(max, y);
  }
  return max;
}

export interface ObservationContext extends WorldSurfaceContext {
  /** Simulated time (s) for phase clock obs. */
  timeSec?: number;
  /** Open-loop clock rate (Hz). Omit → PHASE_CLOCK_HZ; 0 freezes obs 10–11 at 0. */
  phaseClockHz?: number;
  /** Active score overlays available to short-range semantic ray whiskers. */
  scoreRegions?: readonly EnvScoreRegion[];
}

/**
 * Observation vector (length OBS_COUNT):
 * 0 height          — lowest joint clearance above local world surface
 * 1 velX            — mean joint linvel.x / VEL_SCALE
 * 2 velY            — mean joint linvel.y / VEL_SCALE
 * 3 angularVel      — mean bone angvel / ANG_VEL_SCALE
 * 4 rotation        — mean bone angle / π
 * 5 groundContacts  — fraction of joints near local surface
 * 6 footContacts    — fraction of foot joints near surface
 * 7 footClearance   — mean (footY - surfaceY) / FOOT_CLEARANCE_SCALE
 * 8 terrainGrade    — local slope / TERRAIN_GRADE_SCALE
 * 9 headHeight      — marked head clearance above local world surface
 * 10 phaseSin       — sin(2π · phaseClockHz · t) (0 when clock is off)
 * 11 phaseCos       — cos(2π · phaseClockHz · t) (0 when clock is off)
 */
export function buildObservations(
  creature: SpawnedCreature,
  out?: Float32Array,
  ctx?: ObservationContext,
): Float32Array {
  const obs = out && out.length >= OBS_COUNT ? out : new Float32Array(OBS_COUNT);
  const joints = creature.joints;
  const bones = creature.bones;
  const nJ = joints.length;
  const nB = bones.length;
  if (nJ === 0) {
    obs.fill(0);
    return obs;
  }

  let minClearance = Infinity;
  let sumVx = 0;
  let sumVy = 0;
  let sumX = 0;
  let contacts = 0;
  const contactByBody = new Map<number, boolean>();
  const touchesWorld = (j: SpawnedCreature['joints'][number]): boolean => {
    const handle = j.body.handle;
    const cached = contactByBody.get(handle);
    if (cached != null) return cached;
    const touching = bodyTouchesWorld(ctx?.world, j.body);
    contactByBody.set(handle, touching);
    return touching;
  };

  for (const j of joints) {
    const t = j.body.translation();
    const v = j.body.linvel();
    sumVx += v.x;
    sumVy += v.y;
    sumX += t.x;
    const surface = sampleWorldSurface(ctx, t.x, t.y).height;
    minClearance = Math.min(minClearance, t.y - surface);
    if (
      touchesWorld(j) ||
      t.y < surface + GROUND_CONTACT_Y
    ) contacts++;
  }

  let sumAng = 0;
  let sumRot = 0;
  if (nB > 0) {
    for (const b of bones) {
      sumAng += b.body.angvel();
      sumRot += b.body.rotation();
    }
  }

  const feet = footJointIndices(creature);
  let footContacts = 0;
  let sumFootClear = 0;
  for (const i of feet) {
    const t = joints[i].body.translation();
    const surface = sampleWorldSurface(ctx, t.x, t.y).height;
    sumFootClear += t.y - surface;
    if (
      touchesWorld(joints[i]) ||
      t.y < surface + GROUND_CONTACT_Y
    ) footContacts++;
  }
  const nFeet = Math.max(1, feet.length);
  const meanX = sumX / nJ;

  obs[slot['body:min-clearance']] = minClearance / HEIGHT_SCALE;
  obs[slot['body:mean-vx']] = sumVx / nJ / VEL_SCALE;
  obs[slot['body:mean-vy']] = sumVy / nJ / VEL_SCALE;
  obs[slot['body:mean-angular-velocity']] = nB > 0 ? sumAng / nB / ANG_VEL_SCALE : 0;
  obs[slot['body:mean-angle']] = nB > 0 ? sumRot / nB / Math.PI : 0;
  obs[slot['body:joint-contact']] = contacts / nJ;
  obs[slot['body:foot-contact']] = footContacts / nFeet;
  obs[slot['body:foot-clearance']] = sumFootClear / nFeet / FOOT_CLEARANCE_SCALE;
  const meanY = joints.reduce((sum, j) => sum + j.body.translation().y, 0) / nJ;
  obs[slot['world:terrain-grade']] = sampleWorldSurface(ctx, meanX, meanY).grade;
  let headClearance: number | null = null;
  for (const j of joints) {
    if (!j.isHead) continue;
    const t = j.body.translation();
    const clear = t.y - sampleWorldSurface(ctx, t.x, t.y).height;
    headClearance = headClearance == null
      ? clear
      : Math.max(headClearance, clear);
  }
  obs[slot['body:head-height']] = headClearance === null ? 0 : headClearance / HEIGHT_SCALE;

  const t = ctx?.timeSec ?? 0;
  const clockHz = clampPhaseClockHz(ctx?.phaseClockHz);
  if (clockHz <= 0) {
    obs[slot['clock:phase-sin']] = 0;
    obs[slot['clock:phase-cos']] = 0;
  } else {
    const phase = 2 * Math.PI * clockHz * t;
    obs[slot['clock:phase-sin']] = Math.sin(phase);
    obs[slot['clock:phase-cos']] = Math.cos(phase);
  }

  return obs;
}

export function avgJointX(creature: SpawnedCreature): number {
  const joints = creature.joints;
  if (joints.length === 0) return 0;
  let s = 0;
  for (const j of joints) s += j.body.translation().x;
  return s / joints.length;
}

/** Mean joint horizontal speed (m/s, signed). */
export function avgJointVelX(creature: SpawnedCreature): number {
  const joints = creature.joints;
  if (joints.length === 0) return 0;
  let s = 0;
  for (const j of joints) s += j.body.linvel().x;
  return s / joints.length;
}

export function minJointY(creature: SpawnedCreature): number {
  let min = Infinity;
  for (const j of creature.joints) {
    min = Math.min(min, j.body.translation().y);
  }
  return min;
}

/** Lowest joint clearance above local terrain surface (flat ground → absolute Y). */
export function minJointClearance(
  creature: SpawnedCreature,
  terrain?: EnvTerrain | null,
  surfaces?: readonly WorldSurfaceVisual[] | null,
): number {
  let min = Infinity;
  for (const j of creature.joints) {
    const t = j.body.translation();
    const surface = sampleWorldSurface({ terrain, surfaces }, t.x, t.y).height;
    min = Math.min(min, t.y - surface);
  }
  return min;
}
