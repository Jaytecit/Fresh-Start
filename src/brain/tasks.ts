import type { CreatureDesign } from '../creature/types';
import { FIXED_DT } from '../physics/constants';
import { Simulation } from '../sim/simulation';
import { EPISODE_SECONDS } from './constants';
import type { EpisodeResult } from './fitness';
import type { TaskEpisodeMetrics } from './taskScore';
import type { NetworkShape, TaskId } from './types';

export type { EpisodeResult } from './fitness';
export type { TaskEpisodeMetrics } from './taskScore';
export {
  createFootLiftState,
  instantUprightQuality,
  scoreRunPerformance,
  updateFallState,
  updateFootLiftState,
} from './fitness';

/**
 * Run one fixed-duration episode with a genome driving muscles.
 * Resets the sim to `design` each call.
 */
export function evaluateRunEpisode(
  sim: Simulation,
  design: CreatureDesign,
  shape: NetworkShape,
  weights: Float32Array,
  episodeSeconds = EPISODE_SECONDS,
): EpisodeResult {
  return evaluateTaskEpisode(sim, design, shape, weights, 'run', episodeSeconds);
}

/** Evaluate any TaskId with the same fixed-dt episode loop. */
export function evaluateTaskEpisode(
  sim: Simulation,
  design: CreatureDesign,
  shape: NetworkShape,
  weights: Float32Array,
  task: TaskId,
  episodeSeconds = EPISODE_SECONDS,
): TaskEpisodeMetrics {
  const previousScale = sim.timeScale;
  sim.timeScale = 1;
  try {
    sim.playRecordedEpisode({ task, design, shape, weights, environment: sim.getEnvironment(),
      evaluation: sim.evaluationSettings(episodeSeconds, null, true) });
    for (let tick = 0; tick < Math.ceil(episodeSeconds / FIXED_DT) + 2; tick++) {
      const metrics = sim.step(FIXED_DT).lastEpisodeMetrics;
      if (metrics) return metrics;
    }
    throw new Error('Episode ended without completion metrics');
  } finally {
    sim.timeScale = previousScale;
    sim.clearSoloEpisodeWatch();
  }
}
