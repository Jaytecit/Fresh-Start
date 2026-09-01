/**
 * Guide-ring bones — midpoint bearing + prismatic through-bone.
 * Run: npx tsx scripts/smoke-guide-ring.mts
 */
import { addGuideBone } from '../src/editor/editOps.ts';
import { cloneDesign, type CreatureDesign } from '../src/creature/types.ts';
import { FIXED_DT, GUIDE_RING_SLIDE_STOP_INSET } from '../src/physics/constants.ts';
import {
  destroyCreature,
  spawnCreature,
} from '../src/physics/spawn.ts';
import { createWorld, initRapier } from '../src/physics/world.ts';
import { featureFlags } from '../src/port/featureFlags.ts';

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

function jointPos(
  creature: ReturnType<typeof spawnCreature>,
  id: number,
): { x: number; y: number } {
  const j = creature.joints.find((x) => x.id === id);
  assert(!!j, `missing joint ${id}`);
  const t = j!.body.translation();
  return { x: t.x, y: t.y };
}

function angleAtRing(
  creature: ReturnType<typeof spawnCreature>,
  ringId: number,
  aId: number,
  bId: number,
): number {
  const r = jointPos(creature, ringId);
  const a = jointPos(creature, aId);
  const b = jointPos(creature, bId);
  const ax = a.x - r.x;
  const ay = a.y - r.y;
  const bx = b.x - r.x;
  const by = b.y - r.y;
  const la = Math.hypot(ax, ay) || 1e-6;
  const lb = Math.hypot(bx, by) || 1e-6;
  const dot = (ax * bx + ay * by) / (la * lb);
  return Math.acos(Math.max(-1, Math.min(1, dot)));
}

async function main(): Promise<void> {
  assert(featureFlags.guideRingBones === true, 'guideRingBones flag must be on');
  await initRapier();
  const world = createWorld();
  world.timestep = FIXED_DT;

  const base: CreatureDesign = {
    name: 'GuideSmoke',
    joints: [
      { id: 1, x: -1.2, y: 2.2 },
      { id: 2, x: 1.2, y: 2.2 },
    ],
    bones: [],
    muscles: [],
  };
  const withGuide = addGuideBone(base, 1, 2);
  assert(!!withGuide, 'addGuideBone should expand design');
  const ring = withGuide!.joints.find((j) => j.isGuideRing);
  assert(!!ring, 'guide should create isGuideRing joint');
  assert(withGuide!.bones.length === 2, 'guide should create two halves');

  // 1) Guide halves alone flex like hinges (fold at the ring).
  const guideDesign = {
    ...withGuide!,
    joints: withGuide!.joints.map((j) =>
      j.id === 1 ? { ...j, y: 0.5, isFoot: true as const } : { ...j, y: 0.5 },
    ),
  };
  // Keep ring midspan after lowering ends.
  const ringJ = guideDesign.joints.find((j) => j.isGuideRing)!;
  ringJ.y = 0.5;
  const guideOnly = spawnCreature(world, cloneDesign(guideDesign));
  const ang0 = angleAtRing(guideOnly, ring!.id, 1, 2);
  for (let i = 0; i < 45; i++) world.step();
  const halfB = guideOnly.bones.find(
    (b) => b.startJointId === ring!.id || b.endJointId === ring!.id,
  )!;
  // Prefer the half attached to joint 2.
  const rightHalf =
    guideOnly.bones.find(
      (b) => b.startJointId === 2 || b.endJointId === 2,
    ) ?? halfB;
  rightHalf.body.applyTorqueImpulse(12, true);
  rightHalf.body.applyImpulse({ x: 0, y: 8 }, true);
  for (let i = 0; i < 150; i++) world.step();
  const ang1 = angleAtRing(guideOnly, ring!.id, 1, 2);
  console.log(
    `guide fold angle before=${ang0.toFixed(3)} after=${ang1.toFixed(3)}`,
  );
  assert(
    Math.abs(ang1 - ang0) > 0.2,
    'guide halves should fold at the ring like hinges',
  );
  destroyCreature(world, guideOnly);

  // 2) Through-bone + muscle on halves.
  const design: CreatureDesign = {
    ...withGuide!,
    joints: [
      ...withGuide!.joints,
      { id: 10, x: ring!.x, y: ring!.y - 1.0 },
      { id: 11, x: ring!.x, y: ring!.y + 1.0 },
    ],
    bones: [
      ...withGuide!.bones,
      {
        id: 20,
        startJointId: 10,
        endJointId: 11,
        slidesThroughJointId: ring!.id,
      },
    ],
    muscles: [
      {
        id: 1,
        startBoneId: withGuide!.bones[0]!.id,
        endBoneId: withGuide!.bones[1]!.id,
        canExpand: true,
      },
    ],
  };

  const creature = spawnCreature(world, cloneDesign(design));
  assert(creature.bones.length === 3, 'two halves + sliding bone');
  assert(creature.muscles.length === 1, 'muscle on guide halves should spawn');
  assert(
    creature.impulseJoints.length >= 7,
    `expected revolutes + prismatic, got ${creature.impulseJoints.length}`,
  );

  const slide = creature.bones.find((b) => b.id === 20)!;
  const ringBody = creature.joints.find((j) => j.id === ring!.id)!;
  const boneY0 = slide.body.translation().y;
  for (let i = 0; i < 20; i++) world.step();
  slide.body.applyImpulse({ x: 0, y: 10 }, true);
  for (let i = 0; i < 150; i++) world.step();

  const r = ringBody.body.translation();
  const c = jointPos(creature, 10);
  const d = jointPos(creature, 11);
  const mid = {
    x: (c.x + d.x) / 2,
    y: (c.y + d.y) / 2,
  };
  const axisLen = Math.hypot(d.x - c.x, d.y - c.y) || 1e-6;
  const ux = (d.x - c.x) / axisLen;
  const uy = (d.y - c.y) / axisLen;
  // Project ring onto the bone segment; t in [0,1] means between the ends.
  const t =
    ((r.x - c.x) * ux + (r.y - c.y) * uy) / axisLen;
  const closest = { x: c.x + ux * t * axisLen, y: c.y + uy * t * axisLen };
  const ringOffAxis = Math.hypot(r.x - closest.x, r.y - closest.y);
  const distC = Math.hypot(c.x - r.x, c.y - r.y);
  const distD = Math.hypot(d.x - r.x, d.y - r.y);
  const boneY1 = slide.body.translation().y;
  console.log(
    `slide t=${t.toFixed(3)} offAxis=${ringOffAxis.toFixed(3)} ` +
      `distC=${distC.toFixed(3)} distD=${distD.toFixed(3)} ` +
      `boneΔy=${(boneY1 - boneY0).toFixed(3)}`,
  );
  assert(
    Math.abs(boneY1 - boneY0) > 0.08 || Math.hypot(mid.x - r.x, mid.y - r.y) > 0.08,
    'sliding bone should translate through the ring',
  );
  assert(t > 0.05 && t < 0.95, 'ring should stay between the sliding bone end joints');
  assert(
    Math.min(distC, distD) >= GUIDE_RING_SLIDE_STOP_INSET * 0.5,
    'end joint centers should stop short of passing through the ring',
  );
  assert(ringOffAxis < 0.35, 'sliding bone should stay on the ring (prismatic)');

  destroyCreature(world, creature);

  // 3) One bone through two colinear guide rings (axle through bearings).
  const g1 = addGuideBone(
    {
      name: 'DualBase',
      joints: [
        { id: 1, x: -1.5, y: 2.0 },
        { id: 2, x: -0.5, y: 2.0 },
      ],
      bones: [],
      muscles: [],
    },
    1,
    2,
  )!;
  const ringA = g1.joints.find((j) => j.isGuideRing)!;
  const g2 = addGuideBone(
    {
      ...g1,
      joints: [
        ...g1.joints,
        { id: 4, x: 0.5, y: 2.0 },
        { id: 5, x: 1.5, y: 2.0 },
      ],
    },
    4,
    5,
  )!;
  const ringB = g2.joints.find(
    (j) => j.isGuideRing && j.id !== ringA.id,
  )!;
  // Align both rings on y=2 so a horizontal axle fits.
  ringA.y = 2.0;
  ringB.y = 2.0;
  const dual: CreatureDesign = {
    ...g2,
    joints: [
      ...g2.joints.map((j) =>
        j.id === ringA.id || j.id === ringB.id ? { ...j, y: 2.0 } : j,
      ),
      { id: 20, x: -2.0, y: 2.0 },
      { id: 21, x: 2.0, y: 2.0 },
    ],
    bones: [
      ...g2.bones,
      {
        id: 30,
        startJointId: 20,
        endJointId: 21,
        slidesThroughJointIds: [ringA.id, ringB.id],
      },
    ],
    muscles: [],
  };
  const dualC = spawnCreature(world, cloneDesign(dual));
  const prismCount = dualC.impulseJoints.filter((j) => j.type() === 2).length;
  assert(prismCount >= 2, `expected ≥2 prismatics, got ${prismCount}`);
  const axle = dualC.bones.find((b) => b.id === 30)!;
  for (let i = 0; i < 30; i++) world.step();
  axle.body.applyImpulse({ x: 6, y: 0 }, true);
  for (let i = 0; i < 120; i++) world.step();
  const pA = jointPos(dualC, ringA.id);
  const pB = jointPos(dualC, ringB.id);
  const e0 = jointPos(dualC, 20);
  const e1 = jointPos(dualC, 21);
  const aLen = Math.hypot(e1.x - e0.x, e1.y - e0.y) || 1e-6;
  const ax = (e1.x - e0.x) / aLen;
  const ay = (e1.y - e0.y) / aLen;
  const off = (p: { x: number; y: number }) => {
    const t = (p.x - e0.x) * ax + (p.y - e0.y) * ay;
    const cx = e0.x + ax * t;
    const cy = e0.y + ay * t;
    return Math.hypot(p.x - cx, p.y - cy);
  };
  console.log(
    `dual-ring offAxis A=${off(pA).toFixed(3)} B=${off(pB).toFixed(3)}`,
  );
  assert(off(pA) < 0.4, 'ring A should stay on the axle');
  assert(off(pB) < 0.4, 'ring B should stay on the axle');
  destroyCreature(world, dualC);

  // 4) Fixed guide: halves are struts; stay colinear under shove.
  const fixedDesign = addGuideBone(
    {
      name: 'FixedGuide',
      joints: [
        { id: 1, x: -1.2, y: 0.5, isFoot: true },
        { id: 2, x: 1.2, y: 0.5 },
      ],
      bones: [],
      muscles: [],
    },
    1,
    2,
    'fixed',
  )!;
  const fixedRing = fixedDesign.joints.find((j) => j.isGuideRing)!;
  assert(fixedRing.guideRingMode === 'fixed', 'ring should be fixed mode');
  const fixedC = spawnCreature(world, cloneDesign(fixedDesign));
  assert(fixedC.bones.length === 0, 'fixed guide should have no hinge capsules');
  assert(fixedC.struts.length === 2, 'fixed guide should have 2 struts');
  const fang0 = angleAtRing(fixedC, fixedRing.id, 1, 2);
  for (let i = 0; i < 30; i++) world.step();
  fixedC.joints.find((j) => j.id === 2)!.body.applyImpulse({ x: 0, y: 8 }, true);
  for (let i = 0; i < 120; i++) world.step();
  const fang1 = angleAtRing(fixedC, fixedRing.id, 1, 2);
  console.log(
    `fixed guide angle before=${fang0.toFixed(3)} after=${fang1.toFixed(3)}`,
  );
  assert(Math.abs(fang1 - Math.PI) < 0.08, 'fixed guide should stay colinear');
  assert(Math.abs(fang1 - fang0) < 0.08, 'fixed guide should not fold');
  destroyCreature(world, fixedC);

  // Slide through a fixed guide still works.
  const fixedSlideDesign: CreatureDesign = {
    ...fixedDesign,
    joints: [
      ...fixedDesign.joints,
      { id: 10, x: fixedRing.x, y: fixedRing.y - 1 },
      { id: 11, x: fixedRing.x, y: fixedRing.y + 1 },
    ],
    bones: [
      ...fixedDesign.bones,
      {
        id: 20,
        startJointId: 10,
        endJointId: 11,
        slidesThroughJointIds: [fixedRing.id],
      },
    ],
    muscles: [],
  };
  const fs = spawnCreature(world, cloneDesign(fixedSlideDesign));
  assert(fs.bones.length === 1, 'only the sliding bone is a capsule');
  assert(
    fs.impulseJoints.filter((j) => j.type() === 2).length >= 1,
    'prismatic on fixed guide',
  );
  destroyCreature(world, fs);

  // Muscle on fixed guide half must fail.
  const badMuscle: CreatureDesign = {
    ...fixedDesign,
    muscles: [
      {
        id: 1,
        startBoneId: fixedDesign.bones[0]!.id,
        endBoneId: fixedDesign.bones[1]!.id,
      },
    ],
  };
  let muscleThrew = false;
  try {
    spawnCreature(world, cloneDesign(badMuscle));
  } catch {
    muscleThrew = true;
  }
  assert(muscleThrew, 'muscle on fixed guide half should throw');

  // 5) Off-center muscle anchors spawn with non-zero local Y.
  const anchorDesign: CreatureDesign = {
    name: 'Anchors',
    joints: [
      { id: 1, x: 0, y: 1 },
      { id: 2, x: 2, y: 1 },
      { id: 3, x: 0, y: 2.5 },
      { id: 4, x: 2, y: 2.5 },
    ],
    bones: [
      { id: 1, startJointId: 1, endJointId: 2 },
      { id: 2, startJointId: 3, endJointId: 4 },
    ],
    muscles: [
      {
        id: 1,
        startBoneId: 1,
        endBoneId: 2,
        startAnchor: 0.25,
        endAnchor: 0.75,
      },
    ],
  };
  const ac = spawnCreature(world, cloneDesign(anchorDesign));
  assert(ac.muscles.length === 1, 'anchor muscle should spawn');
  const rm = ac.muscles[0]!;
  assert(Math.abs(rm.startLocalY) > 0.1, 'start anchor should be off-center');
  assert(Math.abs(rm.endLocalY) > 0.1, 'end anchor should be off-center');
  assert(
    Math.abs(rm.startLocalY + rm.endLocalY) < 1e-6,
    '0.25 and 0.75 local Y should be opposite on equal bones',
  );
  destroyCreature(world, ac);

  // 6) Missing ring id must throw.
  const bad: CreatureDesign = {
    name: 'BadSlide',
    joints: [
      { id: 1, x: 0, y: 1 },
      { id: 2, x: 0, y: 2 },
    ],
    bones: [
      {
        id: 1,
        startJointId: 1,
        endJointId: 2,
        slidesThroughJointIds: [99],
      },
    ],
    muscles: [],
  };
  let threw = false;
  try {
    spawnCreature(world, cloneDesign(bad));
  } catch {
    threw = true;
  }
  assert(threw, 'slidesThrough missing joint should throw');

  // 7) Horizontal axle through supported vertical guides must not fall through
  // (regression: prismatic local-axis mismatch with rotated bone capsules).
  const legDrive: CreatureDesign = {
    name: 'LegDriveSmoke',
    joints: [
      { id: 1, x: 5, y: 2 },
      { id: 2, x: 5, y: 0.15, isFoot: true },
      { id: 3, x: 7, y: 1 },
      { id: 4, x: 3, y: 1 },
      { id: 5, x: 5, y: 1, isGuideRing: true, guideRingMode: 'fixed' },
      { id: 6, x: 6, y: 2 },
      { id: 7, x: 6, y: 0.15, isFoot: true },
      { id: 8, x: 4, y: 2 },
      { id: 9, x: 4, y: 0.15, isFoot: true },
      { id: 10, x: 4, y: 1, isGuideRing: true, guideRingMode: 'fixed' },
      { id: 11, x: 6, y: 1, isGuideRing: true, guideRingMode: 'fixed' },
    ],
    bones: [
      { id: 1, startJointId: 1, endJointId: 5 },
      { id: 2, startJointId: 5, endJointId: 2 },
      { id: 4, startJointId: 1, endJointId: 6 },
      { id: 5, startJointId: 2, endJointId: 7 },
      { id: 10, startJointId: 1, endJointId: 8 },
      { id: 11, startJointId: 2, endJointId: 9 },
      { id: 14, startJointId: 8, endJointId: 7, rigid: true },
      { id: 15, startJointId: 9, endJointId: 6, rigid: true },
      { id: 16, startJointId: 8, endJointId: 10 },
      { id: 17, startJointId: 10, endJointId: 9 },
      { id: 18, startJointId: 6, endJointId: 11 },
      { id: 19, startJointId: 11, endJointId: 7 },
      {
        id: 20,
        startJointId: 4,
        endJointId: 3,
        slidesThroughJointIds: [10, 5, 11],
      },
    ],
    muscles: [],
  };
  const ld = spawnCreature(world, cloneDesign(legDrive));
  assert(
    (ld.guideCarriages?.length ?? 0) === 3,
    'expected one carriage per guide ring',
  );
  for (let i = 0; i < 180; i++) world.step();
  const ldE0 = jointPos(ld, 4);
  const ldE1 = jointPos(ld, 3);
  const ldLen = Math.hypot(ldE1.x - ldE0.x, ldE1.y - ldE0.y) || 1e-6;
  const ldAx = (ldE1.x - ldE0.x) / ldLen;
  const ldAy = (ldE1.y - ldE0.y) / ldLen;
  const ldOff = (id: number) => {
    const p = jointPos(ld, id);
    const t = (p.x - ldE0.x) * ldAx + (p.y - ldE0.y) * ldAy;
    return Math.hypot(p.x - (ldE0.x + ldAx * t), p.y - (ldE0.y + ldAy * t));
  };
  const offs = [10, 5, 11].map(ldOff);
  console.log(
    `legDrive offAxis=${offs.map((o) => o.toFixed(3)).join(',')} ` +
      `boneY=${ld.bones.find((b) => b.id === 20)!.body.translation().y.toFixed(3)}`,
  );
  for (const o of offs) {
    assert(o < 0.12, 'supported guide rings must keep the axle on-axis');
  }
  assert(
    ld.bones.find((b) => b.id === 20)!.body.translation().y > 0.7,
    'axle must not drop through the guide rings',
  );
  destroyCreature(world, ld);

  world.free();
  console.log('smoke-guide-ring: OK');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
