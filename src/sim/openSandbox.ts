import { PHASE_CLOCK_HZ } from '../brain/constants';
import type { NetworkShape, TaskId } from '../brain/types';
import type { CreatureDesign } from '../creature/types';
import { flatGroundEnv, type EnvironmentDesign } from '../env/types';
import { Simulation } from './simulation';
import type { EvaluationSettings } from '../brain/evaluationSettings';

/** Open an independent, fixed-step sandbox for a script or a browser replay.
 * The caller owns the returned engine and frees its Rapier world on close.
 */
export async function openSandbox(options: {
  design: CreatureDesign;
  environment?: EnvironmentDesign;
  task?: TaskId;
  phaseClockHz?: number;
  brain?: { shape: NetworkShape; weights: Float32Array };
  evaluation?: EvaluationSettings;
}): Promise<Simulation> {
  const sim = new Simulation();
  await sim.init();
  try {
    if (options.evaluation) sim.applyEvaluation(options.evaluation);
    sim.setEnvironment(options.environment ?? flatGroundEnv());
    sim.setTask(options.task ?? 'run');
    sim.loadDesign(options.design);
    sim.setPhaseClockHz(options.evaluation?.phaseClockHz ?? options.phaseClockHz ?? PHASE_CLOCK_HZ);
    if (options.brain) sim.setBrain(options.brain.shape, options.brain.weights);
    sim.driveMode = options.brain ? 'brain' : 'manual';
    return sim;
  } catch (error) {
    sim.world?.free();
    throw error;
  }
}
