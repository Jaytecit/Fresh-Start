import type { AeroType, CreatureDesign } from '../creature/types';
import {
  isFixedGuideRing,
  isRigidBoneDef,
  isSlidingBoneDef,
  muscleAnchorLocalY,
  slidingGuideRingIds,
} from '../creature/types';
import {
  boneLocalPoint,
  type RuntimeMuscle,
} from '../control/muscleDrive';
import { isFeatureEnabled } from '../port/featureFlags';
import {
  ANGULAR_DAMPING,
  BODY_FRICTION,
  BODY_RESTITUTION,
  BONE_HALF_WIDTH,
  DEFAULT_BONE_MASS,
  DEFAULT_JOINT_MASS,
  GUIDE_RING_SLIDE_STOP_INSET,
  clampFootMass,
  clampWheelMass,
  clampWheelRadius,
  FOOT_ANGULAR_DAMPING,
  FOOT_FRICTION,
  FOOT_FRICTION_MAX,
  JOINT_ANGULAR_DAMPING,
  JOINT_FRICTION,
  JOINT_RADIUS,
  LINEAR_DAMPING,
  WHEEL_RADIUS_DEFAULT,
  MUSCLE_MAX_FORCE,
  SOFT_CCD_PREDICTION,
  SOFT_CCD_SPEED_GATE,
} from './constants';
import { defaultColliderDesc, RAPIER } from './world';

/** Friction / spin damping for a joint ball (feet sticky, wheels roll). */
function jointContactMaterial(j: {
  isFoot?: boolean;
  isWheel?: boolean;
}): { friction: number; angularDamping: number } {
  if (j.isWheel) {
    return { friction: BODY_FRICTION, angularDamping: ANGULAR_DAMPING };
  }
  if (j.isFoot) {
    return { friction: FOOT_FRICTION, angularDamping: FOOT_ANGULAR_DAMPING };
  }
  return { friction: JOINT_FRICTION, angularDamping: JOINT_ANGULAR_DAMPING };
}

export interface RuntimeJoint {
  id: number;
  body: RAPIER.RigidBody;
  radius: number;
  isFoot?: boolean;
  isHead?: boolean;
  isGlove?: boolean;
  isLance?: boolean;
  isHitTarget?: boolean;
  hitValue?: number;
  isWheel?: boolean;
  wheelDrive?: 'motor' | 'free';
  motorStrength?: number;
}

export interface RuntimeBone {
  id: number;
  body: RAPIER.RigidBody;
  startJointId: number;
  endJointId: number;
  halfLength: number;
  halfWidth: number;
  aeroArea?: number;
  aeroType?: AeroType;
  /** Runtime parachute inflation 0…1 (not authored). */
  chuteInflation: number;
}

/** G8 — solid strut (fixed joint only; no capsule body). */
export interface RuntimeStrut {
  id: number;
  startJointId: number;
  endJointId: number;
}

export interface SpawnedCreature {
  joints: RuntimeJoint[];
  bones: RuntimeBone[];
  /** Rigid struts (present when rigidStruts flag + BoneDef.rigid). */
  struts: RuntimeStrut[];
  muscles: RuntimeMuscle[];
  impulseJoints: RAPIER.ImpulseJoint[];
  /**
   * Unrotated helper bodies for guide-ring prismatics (see spawn sliding path).
   * Not rendered; removed in destroyCreature.
   */
  guideCarriages: RAPIER.RigidBody[];
  /**
   * Max design-space Y among marked heads (0 = upright scoring inactive).
   * Used as the intended vertical target for head height.
   */
  designedHeadY: number;
}

/** World translation applied on top of creature design coordinates. */
export interface SpawnOffset {
  x: number;
  y: number;
}

export function clampFootFriction(friction: number): number {
  if (!Number.isFinite(friction)) return FOOT_FRICTION;
  return Math.min(FOOT_FRICTION_MAX, Math.max(0, friction));
}

/** Live-update friction on every marked non-wheel foot node. */
export function applyFootFriction(
  creature: SpawnedCreature | null | undefined,
  friction: number,
): void {
  if (!creature) return;
  const grip = clampFootFriction(friction);
  for (const joint of creature.joints) {
    if (!joint.isFoot || joint.isWheel) continue;
    for (let ci = 0; ci < joint.body.numColliders(); ci++) {
      joint.body.collider(ci).setFriction(grip);
    }
  }
}

/**
 * Arm soft CCD on fast-moving creature parts only (anti-tunneling into
 * obstacles without changing slow planted gait / idle coast).
 * Call once per fixed physics step before `world.step()`.
 */
export function syncCreatureSoftCcd(creature: SpawnedCreature): void {
  if (SOFT_CCD_PREDICTION <= 0) return;
  const gate = SOFT_CCD_SPEED_GATE;
  const pred = SOFT_CCD_PREDICTION;
  for (const j of creature.joints) {
    const v = j.body.linvel();
    const speed = Math.hypot(v.x, v.y);
    j.body.setSoftCcdPrediction(speed >= gate ? pred : 0);
  }
  for (const b of creature.bones) {
    const v = b.body.linvel();
    const speed = Math.hypot(v.x, v.y);
    b.body.setSoftCcdPrediction(speed >= gate ? pred : 0);
  }
}

export function jointSpawnMass(design: CreatureDesign, j: CreatureDesign['joints'][number]): number {
  // Wheel mass wins when both flags are set (airborne pivot / undercarriage bias).
  if (j.isWheel && design.wheelMass !== undefined) {
    return clampWheelMass(design.wheelMass);
  }
  if (j.isFoot && design.footMass !== undefined) {
    return clampFootMass(design.footMass);
  }
  return j.mass ?? DEFAULT_JOINT_MASS;
}

function jointSpawnRadius(
  design: CreatureDesign,
  j: CreatureDesign['joints'][number],
): number {
  if (j.isWheel) {
    return clampWheelRadius(design.wheelRadius ?? WHEEL_RADIUS_DEFAULT);
  }
  return JOINT_RADIUS;
}

/** Live-update Rapier ball radius on every marked wheel (keeps authored mass). */
export function applyWheelRadius(
  creature: SpawnedCreature | null | undefined,
  radius: number,
  mass: number,
): void {
  if (!creature) return;
  const r = clampWheelRadius(radius);
  const m = clampWheelMass(mass);
  for (const joint of creature.joints) {
    if (!joint.isWheel) continue;
    joint.radius = r;
    for (let ci = 0; ci < joint.body.numColliders(); ci++) {
      const col = joint.body.collider(ci);
      col.setRadius(r);
      col.setMass(m);
    }
    joint.body.wakeUp();
  }
}

function jointMap(design: CreatureDesign): Map<number, { x: number; y: number; mass: number }> {
  const map = new Map<number, { x: number; y: number; mass: number }>();
  for (const j of design.joints) {
    map.set(j.id, { x: j.x, y: j.y, mass: jointSpawnMass(design, j) });
  }
  return map;
}

export function spawnCreature(
  world: RAPIER.World,
  design: CreatureDesign,
  offset: SpawnOffset = { x: 0, y: 0 },
): SpawnedCreature {
  const ox = Number.isFinite(offset.x) ? offset.x : 0;
  const oy = Number.isFinite(offset.y) ? offset.y : 0;
  const jdefs = jointMap(design);
  const joints: RuntimeJoint[] = [];
  const jointBodies = new Map<number, RAPIER.RigidBody>();

  let designedHeadY = 0;
  for (const j of design.joints) {
    const mass = jointSpawnMass(design, j);
    const radius = jointSpawnRadius(design, j);
    const mat = jointContactMaterial(j);
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(j.x + ox, j.y + oy)
        .setLinearDamping(LINEAR_DAMPING)
        .setAngularDamping(mat.angularDamping),
    );
    world.createCollider(
      RAPIER.ColliderDesc.ball(radius)
        .setMass(mass)
        .setFriction(mat.friction)
        .setRestitution(BODY_RESTITUTION),
      body,
    );
    jointBodies.set(j.id, body);
    if (j.isHead) designedHeadY = Math.max(designedHeadY, j.y);
    joints.push({
      id: j.id,
      body,
      radius,
      isFoot: j.isFoot,
      isHead: j.isHead,
      isGlove: j.isGlove,
      isLance: j.isLance,
      isHitTarget: j.isHitTarget,
      hitValue: j.hitValue,
      isWheel: j.isWheel,
      ...(j.isWheel && j.wheelDrive === 'free'
        ? { wheelDrive: 'free' as const }
        : {}),
      motorStrength:
        j.isWheel && j.wheelDrive !== 'free' ? j.motorStrength : undefined,
    });
  }

  const bones: RuntimeBone[] = [];
  const struts: RuntimeStrut[] = [];
  const boneBodies = new Map<number, RAPIER.RigidBody>();
  const impulseJoints: RAPIER.ImpulseJoint[] = [];
  const guideCarriages: RAPIER.RigidBody[] = [];
  const useRigidStruts = isFeatureEnabled('rigidStruts');
  const useGuideRings = isFeatureEnabled('guideRingBones');

  const jointById = new Map(design.joints.map((j) => [j.id, j]));
  for (const b of design.bones) {
    const start = jdefs.get(b.startJointId);
    const end = jdefs.get(b.endJointId);
    const startBody = jointBodies.get(b.startJointId);
    const endBody = jointBodies.get(b.endJointId);
    if (!start || !end || !startBody || !endBody) {
      throw new Error(`Bone ${b.id} references missing joints`);
    }

    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy) || 0.01;
    const halfLength = length / 2;

    const startJ = jointById.get(b.startJointId);
    const endJ = jointById.get(b.endJointId);
    const fixedGuideHalf =
      useGuideRings &&
      ((startJ != null && isFixedGuideRing(startJ)) ||
        (endJ != null && isFixedGuideRing(endJ)));
    // G8 — solid strut: fixed joint only (no capsule / no hinge DOF).
    // Fixed guide halves (ring guideRingMode=fixed) use the same path.
    if ((useRigidStruts && isRigidBoneDef(b)) || fixedGuideHalf) {
      const ta = startBody.translation();
      const tb = endBody.translation();
      // Force start origin onto the point on end that currently coincides with it.
      const jd = RAPIER.JointData.fixed(
        { x: 0, y: 0 },
        0,
        { x: ta.x - tb.x, y: ta.y - tb.y },
        0,
      );
      const fj = world.createImpulseJoint(jd, startBody, endBody, true);
      impulseJoints.push(fj);
      struts.push({
        id: b.id,
        startJointId: b.startJointId,
        endJointId: b.endJointId,
      });
      continue;
    }

    const cx = (start.x + end.x) / 2 + ox;
    const cy = (start.y + end.y) / 2 + oy;
    const angle = Math.atan2(dy, dx);
    const mass = b.mass ?? DEFAULT_BONE_MASS;

    // Capsule along local Y in Rapier; rotate so local Y aligns with bone axis.
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(cx, cy)
        .setRotation(angle - Math.PI / 2)
        .setLinearDamping(LINEAR_DAMPING)
        .setAngularDamping(ANGULAR_DAMPING),
    );
    world.createCollider(
      defaultColliderDesc(
        RAPIER.ColliderDesc.capsule(
          Math.max(0.01, halfLength - BONE_HALF_WIDTH),
          BONE_HALF_WIDTH,
        ).setMass(mass),
      ),
      body,
    );

    // Hinge at each end: local anchors on bone are ±halfLength along local Y.
    const boneAnchorStart = { x: 0, y: -halfLength };
    const boneAnchorEnd = { x: 0, y: halfLength };
    const jointAnchor = { x: 0, y: 0 };

    const hj1 = world.createImpulseJoint(
      RAPIER.JointData.revolute(jointAnchor, boneAnchorStart),
      startBody,
      body,
      true,
    );
    const hj2 = world.createImpulseJoint(
      RAPIER.JointData.revolute(jointAnchor, boneAnchorEnd),
      endBody,
      body,
      true,
    );
    impulseJoints.push(hj1, hj2);

    // Guide rings: one prismatic per ring (axle through one or more bearings).
    //
    // Rapier JS prismatic() takes a single local axis for *both* bodies. Our bone
    // capsules are rotated (local Y = bone axis), so passing the world slide dir
    // misaligns body2's free axis and the bone swings through the ring. Fix:
    // unrotated "carriage" at the ring, fixed to the bone, prismatic ring↔carriage
    // (both identity frames at spawn so the axis matches).
    if (useGuideRings && isSlidingBoneDef(b)) {
      const dirX = dx / length;
      const dirY = dy / length;
      const boneAngle = angle - Math.PI / 2;
      const inset = Math.min(
        GUIDE_RING_SLIDE_STOP_INSET,
        Math.max(0, halfLength * 0.45),
      );
      for (const ringId of slidingGuideRingIds(b)) {
        const ringDef = jdefs.get(ringId);
        const ringBody = jointBodies.get(ringId);
        if (!ringDef || !ringBody) {
          throw new Error(
            `Bone ${b.id} slidesThrough joint ${ringId} references a missing joint`,
          );
        }
        if (ringId === b.startJointId || ringId === b.endJointId) {
          throw new Error(
            `Bone ${b.id} cannot slide through one of its own end joints`,
          );
        }
        const ringX = ringDef.x + ox;
        const ringY = ringDef.y + oy;
        const along = (ringX - cx) * dirX + (ringY - cy) * dirY;
        const minLim = along - halfLength + inset;
        const maxLim = along + halfLength - inset;

        const carriage = world.createRigidBody(
          RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(ringX, ringY)
            .setLinearDamping(LINEAR_DAMPING)
            .setAngularDamping(ANGULAR_DAMPING)
            // No collider — mass only so the helper participates in the island.
            .setAdditionalMass(0.05),
        );
        guideCarriages.push(carriage);

        const weld = world.createImpulseJoint(
          RAPIER.JointData.fixed(
            { x: 0, y: 0 },
            0,
            { x: 0, y: along },
            -boneAngle,
          ),
          carriage,
          body,
          true,
        );
        weld.setContactsEnabled(false);
        impulseJoints.push(weld);

        const jd = RAPIER.JointData.prismatic(
          { x: 0, y: 0 },
          { x: 0, y: 0 },
          { x: dirX, y: dirY },
        );
        if (maxLim > minLim) {
          jd.limitsEnabled = true;
          jd.limits = [minLim, maxLim];
        }
        const pj = world.createImpulseJoint(jd, ringBody, carriage, true);
        pj.setContactsEnabled(false);
        impulseJoints.push(pj);
      }
    }

    boneBodies.set(b.id, body);
    bones.push({
      id: b.id,
      body,
      startJointId: b.startJointId,
      endJointId: b.endJointId,
      halfLength,
      halfWidth: BONE_HALF_WIDTH,
      aeroArea: b.aeroArea,
      aeroType: b.aeroType,
      chuteInflation: 0,
    });
  }

  // Disable joint–bone and bone–bone self-collision within the creature via collision groups.
  // Group membership: joints=1, bones=2, ground=default. Filter so creature parts don't collide.
  for (const j of joints) {
    for (let i = 0; i < j.body.numColliders(); i++) {
      const c = j.body.collider(i);
      // membership = joint bit 0; filter = ground bit 2 only (no self-collide)
      c.setCollisionGroups(encodeGroups(0b0001, 0b0100));
      c.setSolverGroups(encodeGroups(0b0001, 0b0100));
    }
  }
  for (const b of bones) {
    for (let i = 0; i < b.body.numColliders(); i++) {
      const c = b.body.collider(i);
      c.setCollisionGroups(encodeGroups(0b0010, 0b0100));
      c.setSolverGroups(encodeGroups(0b0010, 0b0100));
    }
  }
  // Ground was created without groups (default 0xFFFF_FFFF) — interacts with all.

  const muscles: RuntimeMuscle[] = [];
  const boneById = new Map(bones.map((b) => [b.id, b]));
  for (const m of design.muscles) {
    const startBone = boneBodies.get(m.startBoneId);
    const endBone = boneBodies.get(m.endBoneId);
    const startRt = boneById.get(m.startBoneId);
    const endRt = boneById.get(m.endBoneId);
    if (!startBone || !endBone || !startRt || !endRt) {
      throw new Error(
        `Muscle ${m.id} references missing hinge bones (rigid / fixed-guide halves cannot host muscles)`,
      );
    }
    const startLocalY = muscleAnchorLocalY(startRt.halfLength, m.startAnchor);
    const endLocalY = muscleAnchorLocalY(endRt.halfLength, m.endAnchor);
    const a = boneLocalPoint(startBone, startLocalY);
    const b = boneLocalPoint(endBone, endLocalY);
    const restLength = Math.hypot(b.x - a.x, b.y - a.y) || 0.01;
    muscles.push({
      id: m.id,
      startBone,
      endBone,
      startLocalY,
      endLocalY,
      restLength,
      strength: m.strength ?? MUSCLE_MAX_FORCE,
      canExpand: m.canExpand !== false,
    });
  }

  return {
    joints,
    bones,
    struts,
    muscles,
    impulseJoints,
    guideCarriages,
    designedHeadY,
  };
}

/** Rapier packs membership in low 16 bits, filter in high 16 bits. */
export function encodeGroups(membership: number, filter: number): number {
  return (membership & 0xffff) | ((filter & 0xffff) << 16);
}

export function destroyCreature(world: RAPIER.World, creature: SpawnedCreature): void {
  for (const j of creature.impulseJoints) {
    world.removeImpulseJoint(j, true);
  }
  for (const b of creature.bones) {
    world.removeRigidBody(b.body);
  }
  for (const c of creature.guideCarriages ?? []) {
    world.removeRigidBody(c);
  }
  for (const j of creature.joints) {
    world.removeRigidBody(j.body);
  }
  creature.impulseJoints.length = 0;
  creature.bones.length = 0;
  creature.struts.length = 0;
  creature.joints.length = 0;
  creature.muscles.length = 0;
  if (creature.guideCarriages) creature.guideCarriages.length = 0;
}
