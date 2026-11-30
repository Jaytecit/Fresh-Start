import type { Genome } from '../brain/types';
import type { TaskEpisodeMetrics } from '../brain/taskScore';
import { cloneEnvironment } from '../env/types';
import { FIXED_DT } from '../physics/constants';
import { openSandbox } from './openSandbox';

export type ComparisonPolicy = NonNullable<Genome['replay']>;
export interface ComparisonResult {
  offset: number;
  controller: 'Winner' | 'Zero drive';
  metrics: TaskEpisodeMetrics;
  termination: string;
}

/** Run independent worlds sequentially and release the main thread between short slices. */
export async function compareWinner(policy: ComparisonPolicy, shifted: boolean, signal: AbortSignal,
  onProgress: (completed: number, total: number) => void, onResult: (result: ComparisonResult) => void) {
  const offsets = shifted && policy.environment.obstacles.length ? [0, -0.5, -0.25, 0.25, 0.5] : [0];
  const total = offsets.length * 2;
  let completed = 0;
  const { evaluation } = policy;
  for (const offset of offsets) {
    const environment = cloneEnvironment(policy.environment);
    environment.obstacles.forEach(obstacle => { obstacle.x += offset; });
    for (const controller of ['Winner', 'Zero drive'] as const) {
      if (signal.aborted) return;
      onProgress(completed, total);
      const weights = controller === 'Winner' ? policy.weights : new Float32Array(policy.shape.weightCount);
      const sim = await openSandbox({ ...policy, environment, brain: { shape: policy.shape, weights } });
      try {
        sim.timeScale = 1;
        sim.beginSoloEpisodeWatch(evaluation.episodeSeconds, evaluation.priorities, evaluation.stopAfterFall);
        let lastYield = performance.now();
        while (!signal.aborted) {
          const metrics = sim.step(FIXED_DT).lastEpisodeMetrics;
          if (metrics) {
            const termination = metrics.termination ?? 'Time limit';
            onResult({ offset, controller, metrics, termination });
            completed++;
            onProgress(completed, total);
            break;
          }
          if (performance.now() - lastYield >= 8) {
            await new Promise(resolve => setTimeout(resolve, 0));
            lastYield = performance.now();
          }
        }
      } finally { sim.world?.free(); sim.world = null; }
    }
  }
}
