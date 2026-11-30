import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importModelJson } from '../../src/library/jsonIO.ts';
import { cloneEnvironment } from '../../src/env/types.ts';
import { applyCourseCurriculumStage, courseCurriculumFromAuthored } from '../../src/env/courseCurriculum.ts';
import { runTrial } from './trials.mts';

const path = process.argv[2] ?? new URL('../../public/experiments/pipit.json', import.meta.url);
const loaded = importModelJson(readFileSync(path, 'utf8'));
if (!loaded.ok) throw Error(loaded.error);
const model = loaded.value;
assert(model.environment && model.phaseClockHz !== undefined, 'Expected a complete replay');
const course = model.environment;
const curriculum = courseCurriculumFromAuthored(course);
assert(curriculum && curriculum.stages.length === 4);
const last = curriculum.stages.length - 1;
const replay = { design: model.design, shape: model.shape, phaseClockHz: model.phaseClockHz };
const baseline = await runTrial(new Float32Array(model.shape.weightCount), last, course, replay);
assert(!baseline.completed && baseline.checkpoints === 0);
console.log('Zero drive', JSON.stringify(baseline));
for (const [index, stage] of curriculum.stages.entries()) {
  const world = index === last ? course : applyCourseCurriculumStage(curriculum, index);
  const result = await runTrial(model.weights, index, world, replay);
  console.log(stage.label, JSON.stringify(result));
  assert(result.completed && result.checkpoints === index && result.lifts.every(n => n > 0),
    stage.label + ' did not pass');
}
// These probes are reported separately from the authored-course acceptance test.
for (const offset of [-0.5, -0.25, 0.25, 0.5]) {
  const world = cloneEnvironment(course);
  world.obstacles.forEach(obstacle => { obstacle.x += offset; });
  const result = await runTrial(model.weights, last, world, replay);
  console.log('Shifted obstacles', offset, JSON.stringify(result));
}
