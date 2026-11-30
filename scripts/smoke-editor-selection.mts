/**
 * C1.11 selectionOps invariants — duplicate / mirror / scale / rotate.
 * Also C2.1 ramp two-point draw / flush snap geometry.
 * Run: npm run smoke:editor-selection
 */
import {
  containedBones,
  containedMuscles,
  duplicateSelection,
  extractAssembly,
  insertAssembly,
  moveSelection,
  mirrorDuplicateSelection,
  rotateSelection,
  scaleSelection,
  selectionCentroid,
  selectionFootprint,
  jointsInRect,
} from '../src/editor/selectionOps.ts';
import type { CreatureDesign } from '../src/creature/types.ts';
import {
  collectRampSnapGeometry,
  rampFromTopEndpoints,
  rampTopEndpoints,
  snapRampEndpoint,
} from '../src/env/rampDraw.ts';
import { flatGroundEnv, type EnvironmentDesign } from '../src/env/types.ts';
import { addCheckpointAt, buildCurriculumFromMarkers, ensureCourseGates, reconcileMarkerStages } from '../src/env/courseAuthoring.ts';
import { deleteSelectables, duplicateSelection as duplicateGates, moveSelection as moveCourseSelection } from '../src/env/envSelectionOps.ts';
import { applyCourseCurriculumStage, courseCurriculumFromAuthored } from '../src/env/courseCurriculum.ts';

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

function nearly(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

function sampleDesign(): CreatureDesign {
  return {
    name: 'SmokeSel',
    joints: [
      { id: 1, x: 0, y: 1 },
      { id: 2, x: 1, y: 1 },
      { id: 3, x: 1, y: 2 },
    ],
    bones: [
      { id: 1, startJointId: 1, endJointId: 2 },
      { id: 2, startJointId: 2, endJointId: 3 },
    ],
    muscles: [{ id: 1, startBoneId: 1, endBoneId: 2, canExpand: true }],
  };
}

function assertAssemblyAndGateEdits(d: CreatureDesign, ids: number[]) {
  const upright = { ...d, joints: [{ id: 1, x: 0, y: 1 }, { id: 2, x: 0, y: 3 }] };
  const floor = moveSelection(upright, [1, 2], 1, -8);
  assert(nearly(floor.joints[1].y - floor.joints[0].y, 2), 'group retains its bone length at floor');
  assert(nearly(upright.joints[0].y, 1) && nearly(upright.joints[1].y, 3), 'Undo base is intact');
  const decorated: CreatureDesign = { ...d, muscles: d.muscles.map(m => ({ ...m, driveGroup: 1 })),
    appearance: { version: 1, googlyEyes: [{ jointId: 1 }], bodyParts: [{ assetId: 'ear', boneId: 1 }] } };
  const limb = extractAssembly(decorated, ids, 'Test limb');
  const inserted = insertAssembly(decorated, JSON.parse(JSON.stringify(limb)));
  assert(inserted.design.joints.length === 6 && inserted.newJointIds.every(id => !ids.includes(id)), 'insert allocates joint IDs');
  const addedBones = inserted.design.bones.slice(d.bones.length);
  assert(addedBones.every(b => inserted.newJointIds.includes(b.startJointId) && inserted.newJointIds.includes(b.endJointId)), 'assembly bone attachments');
  const addedMuscle = inserted.design.muscles.at(-1)!;
  assert(addedMuscle.driveGroup !== 1 && addedBones.some(b => b.id === addedMuscle.startBoneId) &&
    addedBones.some(b => b.id === addedMuscle.endBoneId), 'inserted actuator uses copied bones and its own drive group');
  assert(addedBones.some(b => b.id === inserted.design.appearance?.bodyParts.at(-1)?.boneId), 'inserted sprite follows new bone');
  let env = ensureCourseGates(flatGroundEnv());
  for (const x of [7.5, 13, 18.5]) env = addCheckpointAt(env, x);
  env.curriculum = buildCurriculumFromMarkers(env)!;
  const checkpoints = env.markers!.filter(m => m.kind === 'checkpoint');
  const grouped = moveCourseSelection(env, [{ kind: 'marker', id: checkpoints[0].id }, { kind: 'spawn' }], 10, 0);
  assert(grouped.markers!.find(m => m.id === checkpoints[0].id)!.x === checkpoints[0].x + 10 &&
    grouped.spawn!.x === (env.spawn?.x ?? 0) + 10, 'marker and spawn receive the same group translation');
  const removed = reconcileMarkerStages(env, deleteSelectables(env, [{ kind: 'marker', id: checkpoints[0].id }]));
  const dup = duplicateGates(removed, [{ kind: 'marker', id: checkpoints[1].id }]);
  const rebuilt = reconcileMarkerStages(removed, dup.env);
  for (const current of [removed, rebuilt]) {
    const gates = current.markers!.filter(m => m.kind === 'checkpoint').sort((a,b) => a.order! - b.order!);
    const lessons = courseCurriculumFromAuthored(current)!;
    assert(lessons.stages.length === gates.length + 1, 'one lesson for each surviving gate and the finish');
    assert(gates.every((m,i) => m.order === i && lessons.stages[i].id === m.id && lessons.stages[i].finishX === m.x), 'stable checkpoint targets');
    const full = applyCourseCurriculumStage(lessons, gates.length);
    assert(full.markers!.filter(m => m.kind === 'checkpoint').length === gates.length, 'all remaining checkpoints retained in full course');
  }

}

function main(): void {
  const d = sampleDesign();
  const ids = [1, 2, 3];
  assertAssemblyAndGateEdits(d, ids);
  assert(containedBones(d, ids).length === 2, 'all bones contained');
  assert(containedMuscles(d, ids).length === 1, 'muscle contained');
  assert(containedBones(d, [1, 2]).length === 1, 'partial bone set');
  assert(containedMuscles(d, [1, 2]).length === 0, 'muscle needs both bones');

  const inBox = jointsInRect(d, -0.1, 0.9, 1.1, 1.1);
  assert(inBox.length === 2 && inBox.includes(1) && inBox.includes(2), 'marquee AABB');

  const fp = selectionFootprint(d, ids);
  assert(fp != null && fp.hw > 0 && fp.hh > 0, 'footprint');

  const dup = duplicateSelection(d, ids, 0.5, 0.5);
  assert(dup.design.joints.length === 6, 'duplicate joints');
  assert(dup.design.bones.length === 4, 'duplicate bones');
  assert(dup.design.muscles.length === 2, 'duplicate muscles');
  assert(dup.newJointIds.length === 3, 'new joint ids');

  const c = selectionCentroid(d, ids)!;
  const mir = mirrorDuplicateSelection(d, ids);
  assert(mir.design.joints.length === 6, 'mirror joints');
  const mirrored = mir.design.joints.filter((j) => mir.newJointIds.includes(j.id));
  const srcJ1 = d.joints.find((j) => j.id === 1)!;
  const m1 = mirrored.find((j) => nearly(j.x, 2 * c.x - srcJ1.x) && nearly(j.y, srcJ1.y));
  assert(m1 != null, 'mirror flips X about centroid');

  const scaled = scaleSelection(d, ids, 2, c);
  const s2 = scaled.joints.find((j) => j.id === 2)!;
  assert(nearly(s2.x, c.x + (1 - c.x) * 2), 'scale X');
  assert(nearly(s2.y, c.y + (1 - c.y) * 2), 'scale Y');

  const rotated = rotateSelection(d, [1, 2], Math.PI / 2, { x: 0.5, y: 1 });
  const r1 = rotated.joints.find((j) => j.id === 1)!;
  const r2 = rotated.joints.find((j) => j.id === 2)!;
  // (0,1) about (0.5,1) → 90° CCW → (0.5, 0.5); (1,1) → (0.5, 1.5)
  assert(nearly(r1.x, 0.5) && nearly(r1.y, 0.5), 'rotate joint 1');
  assert(nearly(r2.x, 0.5) && nearly(r2.y, 1.5), 'rotate joint 2');

  // --- Ramp two-point draw / flush snap ---
  const env: EnvironmentDesign = {
    ...flatGroundEnv(),
    obstacles: [{ id: 'box1', kind: 'box', x: 20, y: 2.5, w: 10, h: 5 }],
  };
  const geom = collectRampSnapGeometry(env);
  // Box top-left / top-right at (15,5) and (25,5)
  const snapTL = snapRampEndpoint(15.5, 4.75, { geometry: geom });
  assert(nearly(snapTL.x, 15) && nearly(snapTL.y, 5), 'snap to box top-left');
  const snapG = snapRampEndpoint(6.25, 1, { geometry: geom });
  assert(nearly(snapG.y, 0) && nearly(snapG.x, 6.25), 'snap to ground free-X');

  // LTR up: ground → box top-left
  const up = rampFromTopEndpoints({ x: 0, y: 0 }, { x: 15, y: 5 })!;
  assert(up != null && up.kind === 'ramp', 'LTR up ramp');
  const upEnds = rampTopEndpoints(up);
  assert(nearly(upEnds.a.x, 0) && nearly(upEnds.a.y, 0), 'LTR start top flush');
  assert(nearly(upEnds.b.x, 15) && nearly(upEnds.b.y, 5), 'LTR end top flush');

  // RTL down (draw high→low right-to-left)
  const rtl = rampFromTopEndpoints({ x: 25, y: 5 }, { x: 40, y: 0 })!;
  assert(rtl != null, 'RTL down ramp');
  const rtlEnds = rampTopEndpoints(rtl);
  assert(nearly(rtlEnds.a.x, 25) && nearly(rtlEnds.a.y, 5), 'RTL start flush');
  assert(nearly(rtlEnds.b.x, 40) && nearly(rtlEnds.b.y, 0), 'RTL end flush');

  // Reverse draw order yields same top surface
  const rev = rampFromTopEndpoints({ x: 15, y: 5 }, { x: 0, y: 0 })!;
  const revEnds = rampTopEndpoints(rev);
  assert(nearly(revEnds.a.x, 15) && nearly(revEnds.b.x, 0), 'reverse order ok');

  assert(rampFromTopEndpoints({ x: 0, y: 0 }, { x: 0.5, y: 0 }) == null, 'reject short');

  // Buried top endpoints must clamp to ground (no invisible straddling hump).
  const buried = rampFromTopEndpoints({ x: 265, y: 6.9 }, { x: 185, y: -8.05 })!;
  assert(buried != null, 'buried endpoints still author after clamp');
  const buriedEnds = rampTopEndpoints(buried);
  assert(buriedEnds.a.y >= -1e-9 && buriedEnds.b.y >= -1e-9, 'top surface ≥ ground');
  assert(nearly(Math.min(buriedEnds.a.y, buriedEnds.b.y), 0), 'low end flush to ground');

  // After a ground-flush ramp, bottom corners sit slightly underground — they
  // must not become snap magnets for the next draw.
  const seeded: EnvironmentDesign = {
    ...flatGroundEnv(),
    obstacles: [up],
  };
  const seededGeom = collectRampSnapGeometry(seeded);
  for (const p of seededGeom.points) {
    assert(p.y >= -1e-4, `snap point underground at (${p.x}, ${p.y})`);
  }
  const lure = snapRampEndpoint(upEnds.a.x + 0.25, -0.75, { geometry: seededGeom });
  assert(lure.y >= -1e-9, 'underground lure clamps to ground');

  console.log('smoke-editor-selection OK');
}

main();
