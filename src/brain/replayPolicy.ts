import type { CreatureDesign } from '../creature/types';
import { countBrainActuatorChannels, countDesignActuatorChannels } from './driveGroups';
import { OBS_COUNT, isRaycastObservationCount } from './constants';
import { BOXING_OBS_COUNT } from './boxingObs';
import { JOUST_OBS_COUNT } from './joustObs';
import { DANCE_OBS_COUNT } from './danceObs';
import type { NetworkShape, TaskId } from './types';

export function controllerFitsBody(task: TaskId, design: CreatureDesign, shape: NetworkShape): boolean {
  const inputsMatch = task === 'boxing' ? shape.inputCount === BOXING_OBS_COUNT :
    task === 'jousting' ? shape.inputCount === JOUST_OBS_COUNT :
    task === 'dance' ? shape.inputCount === DANCE_OBS_COUNT :
    shape.inputCount === OBS_COUNT || isRaycastObservationCount(shape.inputCount);
  return inputsMatch && shape.outputCount === Math.max(1, countDesignActuatorChannels(design, task !== 'dance')) &&
    shape.weightCount === (shape.inputCount + 1) * shape.hiddenCount + (shape.hiddenCount + 1) * shape.outputCount;
}

/** Project actual muscle and wheel rows without shrinking the trained hidden representation. */
export function compactActuatorPolicy(design: CreatureDesign, shape: NetworkShape, weights: Float32Array, wheelOffset?: number) {
  const muscles = countBrainActuatorChannels(design.muscles);
  const outputCount = Math.max(1, countDesignActuatorChannels(design));
  if (shape.outputCount === outputCount && (wheelOffset === undefined || wheelOffset === muscles)) {
    return { shape: { ...shape }, weights: new Float32Array(weights) };
  }
  const hidden = shape.hiddenCount;
  const prefix = hidden * (shape.inputCount + 1);
  const compact = new Float32Array(prefix + outputCount * (hidden + 1));
  compact.set(weights.subarray(0, prefix));
  for (let output = 0; output < outputCount; output++) {
    const source = output < muscles ? output : (wheelOffset ?? muscles) + output - muscles;
    if (source >= shape.outputCount) continue; // An acquired actuator had zero drive during this evaluation.
    compact.set(weights.subarray(prefix + source * hidden, prefix + (source + 1) * hidden), prefix + output * hidden);
    compact[prefix + outputCount * hidden + output] = weights[prefix + shape.outputCount * hidden + source]!;
  }
  return { shape: { ...shape, outputCount, weightCount: compact.length }, weights: compact };
}
