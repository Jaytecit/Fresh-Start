import type { CreatureDesign } from '../../src/creature/types.ts';
import { flatGroundEnv, type EnvironmentDesign } from '../../src/env/types.ts';

/** Independently driven hips and knees beneath a triangular chassis. */
export const walker: CreatureDesign = {
  footMass: 1,
  name: 'Pipit',
  joints: [
    { id: 1, x: -1.55, y: 0.32, isFoot: true, mass: 0.65 },
    { id: 2, x: 1.65, y: 0.32, isFoot: true, mass: 0.65 },
    { id: 3, x: -0.92, y: 1.85, mass: 1.1 },
    { id: 4, x: 0.90, y: 1.85, mass: 1.1 },
    { id: 5, x: 0.32, y: 2.45, isHead: true, mass: 0.5 },
    { id: 6, x: -1.80, y: 1.20, mass: 0.48 },
    { id: 7, x: 0.82, y: 0.99, mass: 0.48 },
  ],
  bones: [
    { id: 1, startJointId: 3, endJointId: 6, mass: 0.45 },
    { id: 2, startJointId: 4, endJointId: 7, mass: 0.45 },
    { id: 3, startJointId: 3, endJointId: 4, mass: 0.8 },
    { id: 4, startJointId: 3, endJointId: 5, rigid: true },
    { id: 5, startJointId: 4, endJointId: 5, rigid: true },
    { id: 6, startJointId: 6, endJointId: 1, mass: 0.35 },
    { id: 7, startJointId: 7, endJointId: 2, mass: 0.35 },
  ],
  muscles: [
    { id: 1, startBoneId: 1, endBoneId: 3, startAnchor: 0.75, endAnchor: 0.75, strength: 480, canExpand: true },
    { id: 2, startBoneId: 2, endBoneId: 3, startAnchor: 0.75, endAnchor: 0.25, strength: 480, canExpand: true },
    { id: 3, startBoneId: 1, endBoneId: 6, startAnchor: 0.25, endAnchor: 0.75, strength: 370, canExpand: true },
    { id: 4, startBoneId: 2, endBoneId: 7, startAnchor: 0.25, endAnchor: 0.75, strength: 370, canExpand: true },
  ],
};

export const lessons = [
  { id: 'flat', label: 'Find a stride', x: 5 },
  { id: 'curb', label: 'Step over the curb', x: 12 },
  { id: 'ramp', label: 'Climb and descend', x: 23 },
  { id: 'stairs', label: 'Finish the steps', x: 33 },
];

export function workshop(): EnvironmentDesign {
  const environment = flatGroundEnv('Pipit proving ground');
  environment.theme = 'mint';
  environment.obstacles = [
    { id: 'curb', kind: 'box', x: 8, y: -0.06, w: 1.2, h: 0.6 },
    { id: 'incline', kind: 'ramp', x: 17, y: 0.13, w: 6, h: 0.6, rot: 0.15 },
    { id: 'steps', kind: 'stair', x: 25, y: 0, w: 5, h: 1.1 },
  ];
  environment.markers = [
    { id: 'start', kind: 'start', x: 0, y: 2, w: 4, h: 4 },
    ...lessons.map(({ id, x }, i) => ({
      id, kind: i === lessons.length - 1 ? 'finish' as const : 'checkpoint' as const,
      order: i, x, y: 2, w: 1, h: 4,
    })),
  ];
  environment.curriculum = { stages: lessons.map(({ id, label }, i) => ({
    id, label, finishAt: i === lessons.length - 1 ? 'finish' : i,
    maxCheckpointOrder: i - 1, threshold: 8 + i * 1.5,
  })) };
  return environment;
}
