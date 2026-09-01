import { scrubClothAfterDelete } from '../appearance/clothOps';
import { nextDriveGroupId, normalizeDriveGroup } from '../brain/driveGroups';
import type { BoneDef, CreatureDesign, JointDef, MuscleDef } from '../creature/types';
import {
  isFixedGuideHalfBone,
  isRigidBoneDef,
  isSlidingBoneDef,
  nextId,
  normalizeMuscleAnchor,
  slidingGuideRingIds,
  withSlidingGuideRings,
} from '../creature/types';
import { isFeatureEnabled } from '../port/featureFlags';
import { isAeroType } from './aeroValidation';

/** Move a joint; bones/muscles resize from joint endpoints (no stored lengths). */
export function moveJoint(
  design: CreatureDesign,
  jointId: number,
  x: number,
  y: number,
): CreatureDesign {
  return {
    ...design,
    joints: design.joints.map((j) => (j.id === jointId ? { ...j, x, y } : j)),
  };
}

export function updateJoint(
  design: CreatureDesign,
  jointId: number,
  patch: Partial<Omit<JointDef, 'id'>>,
): CreatureDesign {
  return {
    ...design,
    joints: design.joints.map((j) => {
      if (j.id !== jointId) return j;
      const next = { ...j, ...patch };
      if (patch.isGuideRing === false) {
        delete next.isGuideRing;
        delete next.guideRingMode;
      }
      if ('guideRingMode' in patch) {
        if (patch.guideRingMode === 'fixed') next.guideRingMode = 'fixed';
        else delete next.guideRingMode;
      }
      if (patch.isFoot === false) delete next.isFoot;
      if (patch.isHead === false) delete next.isHead;
      if (patch.isGlove === false) delete next.isGlove;
      if (patch.isLance === false) delete next.isLance;
      if (patch.isHitTarget === false) {
        delete next.isHitTarget;
        delete next.hitValue;
      }
      if (patch.isWheel === false) {
        delete next.isWheel;
        delete next.motorStrength;
        delete next.wheelDrive;
      }
      if ('wheelDrive' in patch) {
        if (patch.wheelDrive === 'free') next.wheelDrive = 'free';
        else delete next.wheelDrive;
      }
      if (next.wheelDrive === 'free') delete next.motorStrength;
      return next;
    }),
  };
}

export function updateBone(
  design: CreatureDesign,
  boneId: number,
  patch: Partial<Omit<BoneDef, 'id' | 'startJointId' | 'endJointId'>>,
): CreatureDesign {
  return {
    ...design,
    bones: design.bones.map((b) => {
      if (b.id !== boneId) return b;
      let next = { ...b, ...patch };
      if (patch.rigid === false) delete next.rigid;
      if (
        'slidesThroughJointIds' in patch ||
        'slidesThroughJointId' in patch
      ) {
        const ids =
          patch.slidesThroughJointIds !== undefined
            ? (patch.slidesThroughJointIds ?? [])
            : slidingGuideRingIds({
                slidesThroughJointId: patch.slidesThroughJointId,
                slidesThroughJointIds: next.slidesThroughJointIds,
              });
        next = withSlidingGuideRings(next, ids);
      }
      if (patch.aeroArea !== undefined && patch.aeroArea <= 0) {
        delete next.aeroArea;
        delete next.aeroType;
      } else if (
        patch.aeroArea !== undefined &&
        patch.aeroArea > 0 &&
        next.aeroType === undefined
      ) {
        next.aeroType = 'glider';
      }
      if ('aeroType' in patch) {
        if (patch.aeroType === undefined || !isAeroType(patch.aeroType)) {
          delete next.aeroType;
        } else {
          next.aeroType = patch.aeroType;
        }
      }
      // Rigid struts cannot host aero or slide through a guide ring.
      if (isRigidBoneDef(next)) {
        delete next.aeroArea;
        delete next.aeroType;
        next = withSlidingGuideRings(next, []);
      }
      return next;
    }),
  };
}

/**
 * Draw a guide bone: insert a ring joint at the midpoint and two hinge halves.
 * Returns null if the endpoints are invalid or already directly linked.
 */
export function addGuideBone(
  design: CreatureDesign,
  startJointId: number,
  endJointId: number,
  mode: 'hinge' | 'fixed' = 'hinge',
): CreatureDesign | null {
  if (startJointId === endJointId) return null;
  const start = design.joints.find((j) => j.id === startJointId);
  const end = design.joints.find((j) => j.id === endJointId);
  if (!start || !end) return null;
  const exists = design.bones.some(
    (b) =>
      (b.startJointId === startJointId && b.endJointId === endJointId) ||
      (b.startJointId === endJointId && b.endJointId === startJointId),
  );
  if (exists) return null;
  const mx = (start.x + end.x) / 2;
  const my = (start.y + end.y) / 2;
  if (Math.hypot(end.x - start.x, end.y - start.y) < 1e-4) return null;
  const ringId = nextId(design.joints);
  const halfA = nextId(design.bones);
  const halfB = halfA + 1;
  return {
    ...design,
    joints: [
      ...design.joints,
      {
        id: ringId,
        x: mx,
        y: my,
        isGuideRing: true,
        ...(mode === 'fixed' ? { guideRingMode: 'fixed' as const } : {}),
      },
    ],
    bones: [
      ...design.bones,
      { id: halfA, startJointId, endJointId: ringId },
      { id: halfB, startJointId: ringId, endJointId },
    ],
  };
}

/** Guide rings the bone segment passes close to, ordered along the segment. */
export function findGuideRingsForBoneSegment(
  design: CreatureDesign,
  startJointId: number,
  endJointId: number,
  maxDist = 0.35,
): number[] {
  if (!isFeatureEnabled('guideRingBones')) return [];
  const a = design.joints.find((j) => j.id === startJointId);
  const b = design.joints.find((j) => j.id === endJointId);
  if (!a || !b) return [];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return [];
  const ux = dx / len;
  const uy = dy / len;
  const hits: Array<{ id: number; t: number }> = [];
  for (const j of design.joints) {
    if (!j.isGuideRing) continue;
    if (j.id === startJointId || j.id === endJointId) continue;
    const rx = j.x - a.x;
    const ry = j.y - a.y;
    const t = rx * ux + ry * uy;
    if (t < 0 || t > len) continue;
    const px = a.x + ux * t;
    const py = a.y + uy * t;
    const dist = Math.hypot(j.x - px, j.y - py);
    if (dist <= maxDist) hits.push({ id: j.id, t });
  }
  hits.sort((p, q) => p.t - q.t);
  return hits.map((h) => h.id);
}

/** @deprecated Use findGuideRingsForBoneSegment. */
export function findGuideRingForBoneSegment(
  design: CreatureDesign,
  startJointId: number,
  endJointId: number,
  maxDist = 0.35,
): number | null {
  return (
    findGuideRingsForBoneSegment(design, startJointId, endJointId, maxDist)[0] ??
    null
  );
}

/** True when a muscle endpoint bone is a rigid strut (illegal). */
export function muscleUsesRigidBone(
  design: CreatureDesign,
  startBoneId: number,
  endBoneId: number,
): boolean {
  for (const id of [startBoneId, endBoneId]) {
    const bone = design.bones.find((b) => b.id === id);
    if (!bone) continue;
    if (isFeatureEnabled('rigidStruts') && isRigidBoneDef(bone)) return true;
    if (isFeatureEnabled('guideRingBones') && isFixedGuideHalfBone(design, bone))
      return true;
  }
  return false;
}

/** Bones that currently host a muscle (cannot become rigid). */
export function boneHasMuscle(design: CreatureDesign, boneId: number): boolean {
  return design.muscles.some(
    (m) => m.startBoneId === boneId || m.endBoneId === boneId,
  );
}

export function updateMuscle(
  design: CreatureDesign,
  muscleId: number,
  patch: Partial<Omit<MuscleDef, 'id' | 'startBoneId' | 'endBoneId'>>,
): CreatureDesign {
  return {
    ...design,
    muscles: design.muscles.map((m) => {
      if (m.id !== muscleId) return m;
      const next = { ...m, ...patch };
      if ('driveGroup' in patch) {
        const g = normalizeDriveGroup(patch.driveGroup);
        if (g === undefined) delete next.driveGroup;
        else next.driveGroup = g;
      }
      if ('startAnchor' in patch) {
        const a = normalizeMuscleAnchor(patch.startAnchor);
        if (a === 0.5) delete next.startAnchor;
        else next.startAnchor = a;
      }
      if ('endAnchor' in patch) {
        const a = normalizeMuscleAnchor(patch.endAnchor);
        if (a === 0.5) delete next.endAnchor;
        else next.endAnchor = a;
      }
      return next;
    }),
  };
}

/** Assign selected muscles to a shared drive group (new id if none given). */
export function assignDriveGroup(
  design: CreatureDesign,
  muscleIds: number[],
  groupId?: number,
): CreatureDesign {
  if (muscleIds.length === 0) return design;
  const id = groupId ?? nextDriveGroupId(design.muscles);
  const set = new Set(muscleIds);
  return {
    ...design,
    muscles: design.muscles.map((m) =>
      set.has(m.id) ? { ...m, driveGroup: id } : m,
    ),
  };
}

export function clearDriveGroup(
  design: CreatureDesign,
  muscleIds: number[],
): CreatureDesign {
  const set = new Set(muscleIds);
  return {
    ...design,
    muscles: design.muscles.map((m) => {
      if (!set.has(m.id) || m.driveGroup === undefined) return m;
      const next = { ...m };
      delete next.driveGroup;
      return next;
    }),
  };
}

/** Remove a joint and any bones/muscles that depended on it. */
export function deleteJoint(design: CreatureDesign, jointId: number): CreatureDesign {
  const removedBoneIds = new Set(
    design.bones
      .filter((b) => b.startJointId === jointId || b.endJointId === jointId)
      .map((b) => b.id),
  );
  const appearance = design.appearance
    ? scrubClothAfterDelete(
        {
          ...design.appearance,
          googlyEyes: design.appearance.googlyEyes.filter((e) => e.jointId !== jointId),
          bodyParts: design.appearance.bodyParts.filter(
            (p) =>
              p.jointId !== jointId &&
              (p.boneId === undefined || !removedBoneIds.has(p.boneId)),
          ),
        },
        new Set([jointId]),
        removedBoneIds,
      )
    : undefined;
  return {
    ...design,
    joints: design.joints.filter((j) => j.id !== jointId),
    bones: design.bones
      .filter((b) => !removedBoneIds.has(b.id))
      .map((b) => {
        const before = slidingGuideRingIds(b);
        const rings = before.filter((id) => id !== jointId);
        if (rings.length === before.length) return b;
        return withSlidingGuideRings(b, rings);
      }),
    muscles: design.muscles.filter(
      (m) => !removedBoneIds.has(m.startBoneId) && !removedBoneIds.has(m.endBoneId),
    ),
    appearance,
  };
}

/** Remove a bone and muscles attached to it. */
export function deleteBone(design: CreatureDesign, boneId: number): CreatureDesign {
  const appearance = design.appearance
    ? scrubClothAfterDelete(
        {
          ...design.appearance,
          bodyParts: design.appearance.bodyParts.filter((p) => p.boneId !== boneId),
        },
        new Set(),
        new Set([boneId]),
      )
    : undefined;
  return {
    ...design,
    bones: design.bones.filter((b) => b.id !== boneId),
    muscles: design.muscles.filter(
      (m) => m.startBoneId !== boneId && m.endBoneId !== boneId,
    ),
    appearance,
  };
}

export function deleteMuscle(design: CreatureDesign, muscleId: number): CreatureDesign {
  return {
    ...design,
    muscles: design.muscles.filter((m) => m.id !== muscleId),
  };
}

export function isGuideRingJoint(
  joint: Pick<JointDef, 'isGuideRing'>,
): boolean {
  return joint.isGuideRing === true;
}

export { isSlidingBoneDef, slidingGuideRingIds, withSlidingGuideRings };
