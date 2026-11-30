import {
  shapeForBoxingDesign,
  shapeForDanceDesign,
  shapeForDesign,
  shapeForJoustingDesign,
  type ShapeForDesignOptions,
} from '../sim/simulation';
import type { CreatureDesign } from '../creature/types';
import { shapesCompatible } from '../library/savedModels';
import { OBS_COUNT, isRaycastObservationCount } from './constants';
import { transplantWeights, transplantWeightsMapped, trimInputPrefix } from './transplantWeights';
import {
  compareControllerManifests,
  compileControllerManifest,
  type ControllerManifest,
  type ControllerTransferReport,
} from './controllerManifest';
import {
  obsPackFamily,
  type Genome,
  type NetworkShape,
  type TaskId,
} from './types';

export type EliteBundle = {
  shape: NetworkShape;
  genome: Genome;
  controllerManifest?: ControllerManifest;
  transferReport?: ControllerTransferReport;
};

export type AdaptEliteOptions = ShapeForDesignOptions & {
  /** Destination observation pack. Omitting treats the brain as loco. */
  task?: TaskId;
  /**
   * Pack the elite was trained on. Omit on body edits (same pack as `task`).
   * Required for skill switches so boxing/joust/dance (similar sizes) are not mixed.
   */
  sourceTask?: TaskId;
  /** Body that owns an unmanifested in-memory elite (legacy adapter only). */
  sourceDesign?: CreatureDesign;
};

function expectedShapeFor(
  design: CreatureDesign,
  opts?: AdaptEliteOptions,
): NetworkShape {
  if (opts?.task === 'boxing') return shapeForBoxingDesign(design);
  if (opts?.task === 'jousting') return shapeForJoustingDesign(design);
  if (opts?.task === 'dance') return shapeForDanceDesign(design);
  return shapeForDesign(design, opts);
}

function transplantElite(
  elite: EliteBundle,
  expected: NetworkShape,
): EliteBundle | null {
  const weights = transplantWeights(
    elite.shape,
    elite.genome.weights,
    expected,
  );
  if (!weights) return null;
  return {
    shape: expected,
    genome: {
      ...elite.genome,
      weights,
    },
  };
}

function manifestFor(
  design: CreatureDesign,
  task: TaskId,
  shape: NetworkShape,
): ControllerManifest {
  return compileControllerManifest(design, {
    task,
    inputCount: shape.inputCount,
    outputCount: shape.outputCount,
    includeWheels: task !== 'dance',
  });
}

function transplantByManifest(
  elite: EliteBundle,
  expected: NetworkShape,
  from: ControllerManifest,
  to: ControllerManifest,
): EliteBundle | null {
  if (from.family !== to.family && from.family !== 'loco') return null;
  const inputByKey = new Map(from.inputs.map((channel, index) => [channel.key, index]));
  const outputByKey = new Map(from.outputs.map((channel, index) => [
    `${channel.key}|${channel.componentIds.join(',')}|${channel.actionMode}|${channel.unit}|${channel.normalization}`,
    index,
  ]));
  const weights = transplantWeightsMapped(
    elite.shape,
    elite.genome.weights,
    expected,
    to.inputs.map((channel) => inputByKey.get(channel.key)),
    to.outputs.map((channel) => outputByKey.get(
      `${channel.key}|${channel.componentIds.join(',')}|${channel.actionMode}|${channel.unit}|${channel.normalization}`,
    )),
  );
  if (!weights) return null;
  const report = compareControllerManifests(from, to);
  return {
    shape: expected,
    genome: { ...elite.genome, weights },
    controllerManifest: to,
    transferReport: report,
  };
}

/**
 * Keep a trained elite usable after a design edit or a skill switch.
 * Same pack + same actuators → unchanged; new muscles/wheels → transplant.
 * Loco → boxing / joust / dance → drop extra raycast inputs, then prefix-expand.
 * Other pack swaps (Box → Walk, Box → Joust) are refused.
 */
export function adaptEliteToDesign(
  elite: EliteBundle | null,
  design: CreatureDesign,
  shapeOpts?: AdaptEliteOptions,
): EliteBundle | null {
  if (!elite) return null;

  const destTask = shapeOpts?.task ?? 'run';
  const sourceTask = shapeOpts?.sourceTask ?? destTask;
  const replay = elite.genome.replay;
  if (replay) {
    // Transferring a winner starts from its expressed policy, including any structural wheel rows.
    // Its previous evaluation belongs to its original body and task.
    elite = { shape: replay.shape, genome: { weights: replay.weights, fitness: elite.genome.fitness },
      controllerManifest: manifestFor(replay.design, replay.task, replay.shape) };
  }
  const sourceFamily = obsPackFamily(sourceTask);
  const destFamily = obsPackFamily(destTask);
  const expected = expectedShapeFor(design, shapeOpts);
  const destinationManifest = manifestFor(design, destTask, expected);
  const sourceManifest = elite.controllerManifest?.semanticsVersion === 1 && shapeOpts?.sourceDesign
    ? manifestFor(shapeOpts.sourceDesign, sourceTask, elite.shape)
    : elite.controllerManifest ??
    (shapeOpts?.sourceDesign
      ? manifestFor(shapeOpts.sourceDesign, sourceTask, elite.shape)
      : undefined);

  if (sourceManifest) {
    if (sourceManifest.hash === destinationManifest.hash && shapesCompatible(elite.shape, expected)) {
      return elite.controllerManifest ? elite : { ...elite, controllerManifest: destinationManifest };
    }
    return transplantByManifest(elite, expected, sourceManifest, destinationManifest);
  }

  if (sourceFamily === destFamily) {
    if (shapesCompatible(elite.shape, expected)) return { ...elite, controllerManifest: destinationManifest };
    if (elite.shape.inputCount === expected.inputCount) {
      const transplanted = transplantElite(elite, expected);
      return transplanted ? { ...transplanted, controllerManifest: destinationManifest } : null;
    }
    const locoPrefix =
      elite.shape.inputCount === OBS_COUNT ||
      isRaycastObservationCount(elite.shape.inputCount);
    if (!locoPrefix) return null;
    let src = elite;
    if (src.shape.inputCount > OBS_COUNT && destFamily !== 'loco') {
      const trimmed = trimInputPrefix(
        src.shape,
        src.genome.weights,
        OBS_COUNT,
      );
      if (!trimmed) return null;
      src = {
        shape: trimmed.shape,
        genome: { ...src.genome, weights: trimmed.weights },
      };
    }
    const transplanted = transplantElite(src, expected);
    return transplanted ? { ...transplanted, controllerManifest: destinationManifest } : null;
  }

  if (sourceFamily !== 'loco' || destFamily === 'loco') return null;

  let src = elite;
  if (src.shape.inputCount > OBS_COUNT) {
    const trimmed = trimInputPrefix(
      src.shape,
      src.genome.weights,
      OBS_COUNT,
    );
    if (!trimmed) return null;
    src = {
      shape: trimmed.shape,
      genome: { ...src.genome, weights: trimmed.weights },
    };
  }

  if (shapesCompatible(src.shape, expected)) return { ...src, controllerManifest: destinationManifest };
  const transplanted = transplantElite(src, expected);
  return transplanted ? { ...transplanted, controllerManifest: destinationManifest } : null;
}
