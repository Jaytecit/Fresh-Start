/**
 * D5 — Saved models hub + continue-training transfer.
 */
import { clampPhaseClockHz } from '../brain/constants';
import type { Genome, NetworkShape, TaskId } from '../brain/types';
import type { MorphGenes } from '../creature/morphGenes';
import { morphFingerprint } from '../creature/morphGenes';
import { cloneDesign, type CreatureDesign } from '../creature/types';
import type { BoxingDivisionId } from '../boxing/divisions';
import type { JoustingDivisionId } from '../jousting/divisions';
import { recipeFingerprint } from './bestEver';
import { compileControllerManifest, currentControllerManifest, type ControllerManifest } from '../brain/controllerManifest';
import { cloneEnvironment, type EnvironmentDesign } from '../env/types';
import { CURRENT_REPLAY_VERSIONS, type ReplayVersionSnapshot } from './replayMetadata';
import type { EvaluationSettings } from '../brain/evaluationSettings';
import { applyMorphToDesign } from '../creature/morphGenes';

import { readLibrary, writeLibrary } from './libraryStore';
const STORAGE_KEY = 'freshstart_saved_models_v1';

/** H7 — optional dance curriculum metadata on saved models. */
export interface DanceCurriculumMeta {
  obsPackVersion: number;
  stage: 'imitate' | 'refine';
  playlistFingerprint?: string;
  holdoutLoss?: number;
}

export interface BoxingModelMeta {
  divisionId: BoxingDivisionId;
  ruleVersion: 1;
  obsPackVersion: 3;
  brainHz: 30;
}

export interface JoustingModelMeta {
  ruleVersion: 1;
  obsPackVersion: 2;
  brainHz: 30;
  divisionId?: JoustingDivisionId;
}

export interface SavedModel {
  id: string;
  name: string;
  /** brain = weights only; trained = body + brain + goal. Inferred if omitted. */
  kind?: 'brain' | 'trained';
  task: TaskId;
  shape: NetworkShape;
  /** Base64 of Float32 weights for compact JSON. */
  weightsB64: string;
  designFingerprint: string;
  designName: string;
  fitness: number;
  savedAt: number;
  /** D17 — soft morph genes snapshot (fixed topology). */
  morph?: MorphGenes;
  morphFingerprint?: string;
  /** Present on dance curriculum saves (Phase 4). */
  danceMeta?: DanceCurriculumMeta;
  /** K6 — division and observation compatibility for Boxing brains. */
  boxingMeta?: BoxingModelMeta;
  /** Boxing keeps its marked fighter body beside the brain for exact resolution. */
  boxingDesign?: CreatureDesign;
  /** L6 — observation compatibility for Jousting brains. */
  joustingMeta?: JoustingModelMeta;
  /** Jousting keeps its marked body beside the brain for exact resolution. */
  joustingDesign?: CreatureDesign;
  /**
   * Phase-clock rhythm (Hz) the brain was trained with.
   * Restored into Train → Rhythm on load so obs 10–11 match training.
   */
  phaseClockHz?: number;
  /** Ordered semantic binding for every observation and actuator channel. */
  controllerManifest?: ControllerManifest;
  /** Self-contained body snapshot for trained saves (all task families). */
  trainedDesign?: CreatureDesign;
  trainingSource?: NonNullable<Genome['replay']>['trainingSource'];
  /** Authored world used to evaluate this trained controller. */
  environment?: EnvironmentDesign;
  /** Simulation/scoring contracts required to interpret the snapshot. */
  replayVersions?: ReplayVersionSnapshot;
  evaluation?: EvaluationSettings;
}

export { decodeWeights, encodeWeights } from './weightEncoding.js';
import { decodeWeights, encodeWeights } from './weightEncoding.js';
/** @deprecated Use displayNameForTrained from fileVocabulary. */
export function trainedModelName(buildName: string): string {
  const base = (buildName || 'Creature').trim() || 'Creature';
  return base;
}

function readAll(forUpdate = false): SavedModel[] {
  return readLibrary<SavedModel>(STORAGE_KEY, forUpdate);
}

function writeAll(items: SavedModel[]): void {
  writeLibrary(STORAGE_KEY, items);
}
function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

export function loadSavedModels(): SavedModel[] {
  // Different goals/brains can legitimately share a display name.
  return readAll().sort((a, b) => b.savedAt - a.savedAt);
}

export function findSavedModelByName(name: string): SavedModel | undefined {
  const key = nameKey(name);
  if (!key) return undefined;
  return readAll().find((m) => nameKey(m.name) === key);
}

type SaveModelOpts = {
  name: string;
  task: TaskId;
  shape: NetworkShape;
  genome: Genome;
  design: CreatureDesign;
  kind?: 'brain' | 'trained';
  danceMeta?: DanceCurriculumMeta;
  boxingMeta?: BoxingModelMeta;
  joustingMeta?: JoustingModelMeta;
  phaseClockHz?: number;
  environment?: EnvironmentDesign;
  evaluation?: EvaluationSettings;
};

function buildSavedModel(opts: SaveModelOpts, id: string): SavedModel {
  const replay = opts.genome.replay;
  const effectiveDesign = replay?.design ?? applyMorphToDesign(opts.genome.topology ?? opts.design, opts.genome.morph);
  const shape = replay?.shape ?? opts.shape;
  const environment = replay?.environment ?? opts.environment;
  const evaluation = replay?.evaluation ?? opts.evaluation;
  const controllerManifest = compileControllerManifest(effectiveDesign, {
    task: opts.task,
    inputCount: shape.inputCount,
    outputCount: shape.outputCount,
    includeWheels: opts.task !== 'dance',
  });
  return {
    id,
    name: opts.name || `${opts.task} model`,
    kind: opts.kind ?? 'trained',
    task: opts.task,
    shape: { ...shape },
    weightsB64: encodeWeights(replay?.weights ?? opts.genome.weights),
    designFingerprint: recipeFingerprint(opts.task, effectiveDesign),
    designName: effectiveDesign.name,
    fitness: opts.genome.fitness,
    savedAt: Date.now(),
    controllerManifest,
    replayVersions: { ...CURRENT_REPLAY_VERSIONS },
    ...(replay?.trainingSource ? {trainingSource:{...replay.trainingSource}} : {}),
    ...(evaluation ? { evaluation: structuredClone(evaluation) } : {}),
    ...(opts.kind !== 'brain'
      ? {
          trainedDesign: cloneDesign(effectiveDesign),
          ...(environment
            ? {
                environment: cloneEnvironment(environment),
              }
            : {}),
        }
      : {}),
    ...(opts.genome.morph
      ? {
          morph: opts.genome.morph,
          morphFingerprint: morphFingerprint(opts.genome.morph),
        }
      : {}),
    ...(opts.danceMeta ? { danceMeta: { ...opts.danceMeta } } : {}),
    ...(opts.boxingMeta ? { boxingMeta: { ...opts.boxingMeta } } : {}),
    ...(opts.task === 'boxing' ? { boxingDesign: cloneDesign(effectiveDesign) } : {}),
    ...(opts.joustingMeta ? { joustingMeta: { ...opts.joustingMeta } } : {}),
    ...(opts.task === 'jousting' ? { joustingDesign: cloneDesign(effectiveDesign) } : {}),
    ...(typeof opts.phaseClockHz === 'number' && Number.isFinite(opts.phaseClockHz)
      ? { phaseClockHz: clampPhaseClockHz(opts.phaseClockHz) }
      : {}),
  };
}

export function saveModel(opts: SaveModelOpts): SavedModel {
  const model = buildSavedModel(
    opts,
    `m_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`,
  );
  const all = readAll(true);
  all.push(model);
  writeAll(all);
  return model;
}

export function replaceSavedModel(id: string, opts: SaveModelOpts): SavedModel | null {
  const all = readAll(true);
  const idx = all.findIndex((m) => m.id === id);
  if (idx < 0) return null;
  const model = buildSavedModel(opts, id);
  all[idx] = model;
  writeAll(all);
  return model;
}

export function deleteSavedModel(id: string): void {
  writeAll(readAll(true).filter((m) => m.id !== id));
}

/** Rename a saved trained/brain entry. Empty names are ignored. */
export function renameSavedModel(id: string, name: string, replaceId?: string): SavedModel | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const all = readAll(true);
  const idx = all.findIndex((m) => m.id === id);
  if (idx < 0) return null;
  const next: SavedModel = { ...all[idx], name: trimmed };
  all[idx] = next;
  writeAll(replaceId && replaceId !== id ? all.filter(model => model.id !== replaceId) : all);
  return next;
}

export function shapesCompatible(a: NetworkShape, b: NetworkShape): boolean {
  return (
    a.inputCount === b.inputCount &&
    a.hiddenCount === b.hiddenCount &&
    a.outputCount === b.outputCount &&
    a.weightCount === b.weightCount
  );
}

export function modelToSeed(model: SavedModel): {
  shape: NetworkShape;
  weights: Float32Array;
  morph?: MorphGenes;
  controllerManifest?: ControllerManifest;
} {
  return {
    shape: { ...model.shape },
    weights: decodeWeights(model.weightsB64),
    ...(!model.trainedDesign && (model.replayVersions?.physics ?? 1) === 1 && model.morph ? { morph: model.morph } : {}),
    ...(model.controllerManifest ? { controllerManifest: currentControllerManifest(model.controllerManifest) } : {}),
  };
}
