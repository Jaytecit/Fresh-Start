import { emptyCourseMarkerAccum, updateCourseMarkerAccum } from '../brain/courseMarkers';
import { createFootLiftState, updateFootLiftState } from '../brain/fitness';
import { avgJointX } from '../brain/observations';
import type { EnvironmentDesign } from '../env/types';
import type { SpawnedCreature } from '../physics/spawn';
import type { WorldSurfaceContext } from '../physics/worldSurface';

export const WALKER_LESSON_SECONDS = [5, 8, 12, 17] as const;

/** The published walker trial requires an ordered gate crossing and an upright gait on both feet. */
export function trackWalkerGait(creature: SpawnedCreature, environment: EnvironmentDesign,
  surfaces: WorldSurfaceContext['surfaces'], deadline: number) {
  const feet = creature.joints.flatMap((joint, i) => joint.isFoot ? [i] : []);
  const head = creature.joints.find(joint => joint.isHead);
  const markers = environment.markers ?? [];
  const finish = markers.find(marker => marker.kind === 'finish');
  if (!head || feet.length !== 2 || !finish) throw new Error('The walker trial needs two marked feet, a head and a finish gate.');
  const plant = createFootLiftState(creature.joints.length);
  const lifts = feet.map(() => 0);
  const start = avgJointX(creature);
  let gates = emptyCourseMarkerAccum(markers);
  let inverted = 0;
  let gateTime: number | null = null;
  return (time: number) => {
    const previous = feet.map(i => plant.lastPlantX[i]);
    if (updateFootLiftState(creature, plant, environment.terrain, surfaces)) {
      feet.forEach((i, f) => {
        if (!plant.planted[i] && plant.lastPlantX[i]! > previous[f]!) lifts[f]!++;
      });
    }
    gates = updateCourseMarkerAccum(creature, markers, time, gates);
    if (gates.finished && gateTime === null) gateTime = time;
    const positions = feet.map(i => creature.joints[i]!.body.translation());
    const upright = positions.every(p => head.body.translation().y > p.y);
    inverted = upright ? 0 : inverted + 1;
    const fell = inverted >= 15;
    const completed = upright && gates.finished && positions.every(p => p.x >= finish.x) && lifts.every(n => n >= 1);
    const distance = avgJointX(creature) - start;
    const score = Math.min(finish.x + 2, distance) + Math.min(2, ...lifts) * 0.6 - (fell ? 3 : 0) +
      (completed ? 8 + 5 / time : 0);
    return { completed, fell, done: completed || fell || time + 1e-8 >= deadline, time, gateTime, distance,
      checkpoints: gates.checkpointsHit, lifts: [...lifts], score };
  };
}
