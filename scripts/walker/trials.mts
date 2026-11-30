import { shapeForDesign } from '../../src/sim/simulation.ts';
import { openSandbox } from '../../src/sim/openSandbox.ts';
import { FIXED_DT } from '../../src/physics/constants.ts';
import { trackWalkerGait, WALKER_LESSON_SECONDS } from '../../src/sim/walkerGait.ts';
import { createRng, gaussian } from '../../src/brain/network.ts';
import { courseCurriculumFromAuthored, applyCourseCurriculumStage } from '../../src/env/courseCurriculum.ts';
import { lessons, walker, workshop } from './workshop.mts';
import type { EnvironmentDesign } from '../../src/env/types.ts';

export const shape = shapeForDesign(walker, { raycast: false });
export const clockHz = 1.6;
const curriculum = courseCurriculumFromAuthored(workshop())!;
export function lessonWorld(i: number) {
  return i === lessons.length - 1 ? workshop() : applyCourseCurriculumStage(curriculum, i);
}

// A compact search space inside the standard sandbox MLP. Each actuator learns
// its rhythm, bias, and feedback from contact, pitch velocity and terrain grade.
const features = [10, 11, 6, 3, 8];
const stride = features.length + 1;
export function brain(genes: number[]) {
  const { inputCount, hiddenCount, outputCount } = shape;
  const weights = new Float32Array(shape.weightCount);
  const bias = inputCount * hiddenCount;
  const outputs = bias + hiddenCount;
  for (let m = 0; m < outputCount; m++) {
    features.forEach((input, j) => { weights[m * inputCount + input] = genes[m * stride + j]; });
    weights[bias + m] = genes[m * stride + features.length];
    weights[outputs + m * hiddenCount + m] = 2.8;
  }
  return weights;
}
export function randomGenes(rng: ReturnType<typeof createRng>) {
  return Array.from({ length: shape.outputCount * stride }, (_, i) =>
    gaussian(rng, i % stride < 2 ? 1.6 : 0.55));
}

export async function runTrial(
  weights: Float32Array,
  lesson: number,
  env: EnvironmentDesign = lessonWorld(lesson),
  model = { design: walker, shape, phaseClockHz: clockHz },
) {
  const sim = await openSandbox({ ...model, environment: env, task: 'sprint',
    brain: { shape: model.shape, weights } });
  try {
    const tick = trackWalkerGait(sim.creature!, env, sim.getEnvObstacles()?.visuals, WALKER_LESSON_SECONDS[lesson]!);
    while (true) {
      sim.step(FIXED_DT);
      const result = tick(sim.time);
      if (result.done) return { ...result, distance: +result.distance.toFixed(3), time: +result.time.toFixed(3) };
    }
  } finally {
    sim.world!.free();
  }
}
