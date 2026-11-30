import {
  cloneAppearance,
  type AppearanceRig,
} from '../appearance/types.js';

export interface JointDef {
  id: number;
  x: number;
  y: number;
  mass?: number;
  /**
   * Guide-ring bearing (linear slider collar). Created at the midpoint when
   * drawing a guide bone; hosts prismatic constraints for through-bones.
   */
  isGuideRing?: boolean;
  /**
   * How guide halves meet this ring. Omit / `hinge` = revolute halves (fold).
   * `fixed` = rigid struts to the ring (solid bar with midspan bearing).
   */
  guideRingMode?: 'hinge' | 'fixed';
  /** Marked foot for lift/contact scoring. */
  isFoot?: boolean;
  /** Marked head / designed highest point for upright scoring. */
  isHead?: boolean;
  /** Boxing strike point; only scores against an opponent target probe. */
  isGlove?: boolean;
  /** L2 — Jousting lance tip; `isGlove` also counts as a lance. */
  isLance?: boolean;
  /** Boxing body target; never acts as match health. */
  isHitTarget?: boolean;
  /** Base points for this target before power / accuracy bonuses. */
  hitValue?: number;
  /**
   * Wheel joint (ball + wheel mass/radius/friction). Drive mode is `wheelDrive`
   * — omit / `'motor'` gets a brain torque channel; `'free'` rolls via friction.
   */
  isWheel?: boolean;
  /**
   * When `isWheel`: `'motor'` (default / omit) = torque actuator; `'free'` =
   * passive roller. Ignored when not a wheel.
   */
  wheelDrive?: 'motor' | 'free';
  motorStrength?: number;
}

/** True when the joint is authored as any wheel (motor or free). */
export function jointIsWheel(j: Pick<JointDef, 'isWheel'>): boolean {
  return j.isWheel === true;
}

/**
 * Motor wheel — dedicated brain/manual torque channel.
 * Legacy `isWheel` without `wheelDrive` counts as motor.
 */
export function jointIsMotorWheel(
  j: Pick<JointDef, 'isWheel' | 'wheelDrive'>,
): boolean {
  return j.isWheel === true && j.wheelDrive !== 'free';
}

/** Free / passive wheel — rolls via body motion and friction only. */
export function jointIsFreeWheel(
  j: Pick<JointDef, 'isWheel' | 'wheelDrive'>,
): boolean {
  return j.isWheel === true && j.wheelDrive === 'free';
}

/** Structural aero part kind. Omit / none = legacy area-only forces. */
export type AeroType = 'wing' | 'glider' | 'parachute';

export interface BoneDef {
  id: number;
  startJointId: number;
  endJointId: number;
  mass?: number;
  /**
   * Rigid strut: Rapier fixed joint between joint balls, no capsule body.
   * Cannot host muscles or aero. Omit / false = hinged bone (default).
   */
  rigid?: boolean;
  /**
   * Guide-ring joint ids this hinge bone slides through (one prismatic each).
   * Rings should stay colinear on the bone axis (axle through bearings).
   * Mutually exclusive with `rigid`.
   */
  slidesThroughJointIds?: number[];
  /**
   * @deprecated Prefer `slidesThroughJointIds`. Still read on import/spawn.
   */
  slidesThroughJointId?: number;
  /** Aero surface area scale; force tag. */
  aeroArea?: number;
  /** Structural aero part type. Requires aeroArea > 0 to act. */
  aeroType?: AeroType;
}

/** True when the bone is authored as a solid strut (ignores feature flag). */
export function isRigidBoneDef(bone: Pick<BoneDef, 'rigid'>): boolean {
  return bone.rigid === true;
}

/** Resolved guide-ring ids for a sliding bone (array + legacy singular). */
export function slidingGuideRingIds(
  bone: Pick<BoneDef, 'slidesThroughJointId' | 'slidesThroughJointIds'>,
): number[] {
  const fromArr = (bone.slidesThroughJointIds ?? []).filter(
    (id) => typeof id === 'number' && Number.isFinite(id),
  );
  if (fromArr.length > 0) return [...new Set(fromArr)];
  if (
    typeof bone.slidesThroughJointId === 'number' &&
    Number.isFinite(bone.slidesThroughJointId)
  ) {
    return [bone.slidesThroughJointId];
  }
  return [];
}

/** True when the bone is authored to slide through at least one guide ring. */
export function isSlidingBoneDef(
  bone: Pick<BoneDef, 'slidesThroughJointId' | 'slidesThroughJointIds'>,
): boolean {
  return slidingGuideRingIds(bone).length > 0;
}

/** Canonicalize sliding rings onto `slidesThroughJointIds` only. */
export function withSlidingGuideRings(
  bone: BoneDef,
  ringIds: number[],
): BoneDef {
  const next: BoneDef = { ...bone };
  delete next.slidesThroughJointId;
  const uniq = [
    ...new Set(
      ringIds.filter((id) => typeof id === 'number' && Number.isFinite(id)),
    ),
  ];
  if (uniq.length === 0) delete next.slidesThroughJointIds;
  else next.slidesThroughJointIds = uniq;
  return next;
}

export interface MuscleDef {
  id: number;
  startBoneId: number;
  endBoneId: number;
  /**
   * Attachment along start bone (0=start joint … 1=end joint).
   * Snapped to 0.25 / 0.5 / 0.75. Omit = 0.5 (center, legacy).
   */
  startAnchor?: number;
  /**
   * Attachment along end bone (0=start joint … 1=end joint).
   * Snapped to 0.25 / 0.5 / 0.75. Omit = 0.5 (center, legacy).
   */
  endAnchor?: number;
  /** Max active force multiplier; defaults to MUSCLE_MAX_FORCE. */
  strength?: number;
  canExpand?: boolean;
  /** Shared brain channel id; siblings reuse one output. */
  driveGroup?: number;
}

/** Allowed muscle attachment fractions along a hinge bone. */
export const MUSCLE_ANCHOR_SITES = [0.25, 0.5, 0.75] as const;

export type MuscleAnchorSite = (typeof MUSCLE_ANCHOR_SITES)[number];

/** Snap a fraction to the nearest 1/4, 1/2, or 3/4 site. */
export function snapMuscleAnchor(t: number): MuscleAnchorSite {
  let best: MuscleAnchorSite = 0.5;
  let bestD = Infinity;
  for (const s of MUSCLE_ANCHOR_SITES) {
    const d = Math.abs(t - s);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/** Resolve authored anchor (undefined → center). */
export function normalizeMuscleAnchor(t: number | undefined): MuscleAnchorSite {
  if (t === undefined || !Number.isFinite(t)) return 0.5;
  return snapMuscleAnchor(t);
}

/**
 * World-space point on a bone segment at fraction t (0=start joint, 1=end).
 */
export function muscleAnchorOnBone(
  design: CreatureDesign,
  boneId: number,
  t: number,
): { x: number; y: number } | null {
  const bone = design.bones.find((b) => b.id === boneId);
  if (!bone) return null;
  const a = design.joints.find((j) => j.id === bone.startJointId);
  const b = design.joints.find((j) => j.id === bone.endJointId);
  if (!a || !b) return null;
  const u = normalizeMuscleAnchor(t);
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
  };
}

/** Capsule local-Y for an anchor (bone axis along local Y, center at 0). */
export function muscleAnchorLocalY(
  halfLength: number,
  t: number | undefined,
): number {
  return (normalizeMuscleAnchor(t) - 0.5) * 2 * halfLength;
}

/** True when guide ring halves should spawn as rigid struts. */
export function isFixedGuideRing(
  joint: Pick<JointDef, 'isGuideRing' | 'guideRingMode'>,
): boolean {
  return joint.isGuideRing === true && joint.guideRingMode === 'fixed';
}

/** True when a bone is a half connected to a fixed guide ring. */
export function isFixedGuideHalfBone(
  design: CreatureDesign,
  bone: Pick<BoneDef, 'startJointId' | 'endJointId'>,
): boolean {
  for (const id of [bone.startJointId, bone.endJointId]) {
    const j = design.joints.find((x) => x.id === id);
    if (j && isFixedGuideRing(j)) return true;
  }
  return false;
}

/**
 * Project a world point onto a bone and snap to a muscle attachment site.
 */
export function snapPointToMuscleAnchor(
  design: CreatureDesign,
  boneId: number,
  wx: number,
  wy: number,
): { anchor: MuscleAnchorSite; x: number; y: number } | null {
  const bone = design.bones.find((b) => b.id === boneId);
  if (!bone) return null;
  const a = design.joints.find((j) => j.id === bone.startJointId);
  const b = design.joints.find((j) => j.id === bone.endJointId);
  if (!a || !b) return null;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { anchor: 0.5, x: a.x, y: a.y };
  const t = ((wx - a.x) * dx + (wy - a.y) * dy) / (len * len);
  const anchor = snapMuscleAnchor(Math.max(0, Math.min(1, t)));
  return {
    anchor,
    x: a.x + dx * anchor,
    y: a.y + dy * anchor,
  };
}

export interface CreatureDesign {
  name: string;
  joints: JointDef[];
  bones: BoneDef[];
  muscles: MuscleDef[];
  appearance?: AppearanceRig;
  /**
   * Mass for joints marked `isFoot` (weighted feet).
   * Applied in every mode at spawn; omit → DEFAULT_JOINT_MASS / joint.mass.
   */
  footMass?: number;
  /**
   * Mass for joints marked `isWheel` (weighted wheels).
   * Applied in every mode at spawn; omit → DEFAULT_JOINT_MASS / joint.mass.
   * Wins over `footMass` when a joint is both foot and wheel.
   */
  wheelMass?: number;
  /**
   * Rapier ball radius for joints marked `isWheel`.
   * Applied in every mode at spawn / live retune; omit → JOINT_RADIUS.
   */
  wheelRadius?: number;
}

export function nextId(items: { id: number }[]): number {
  let max = 0;
  for (const item of items) max = Math.max(max, item.id);
  return max + 1;
}

export function cloneDesign(design: CreatureDesign): CreatureDesign {
  return {
    name: design.name,
    joints: design.joints.map((j) => ({ ...j })),
    bones: design.bones.map((b) => ({
      ...b,
      ...(b.slidesThroughJointIds
        ? { slidesThroughJointIds: [...b.slidesThroughJointIds] }
        : {}),
    })),
    muscles: design.muscles.map((m) => ({ ...m })),
    appearance: cloneAppearance(design.appearance),
    ...(design.footMass !== undefined ? { footMass: design.footMass } : {}),
    ...(design.wheelMass !== undefined ? { wheelMass: design.wheelMass } : {}),
    ...(design.wheelRadius !== undefined
      ? { wheelRadius: design.wheelRadius }
      : {}),
  };
}
