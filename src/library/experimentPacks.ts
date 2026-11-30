/**
 * Shareable training recipes / experiment packs (metadata only).
 */
import type { CreatureDesign } from '../creature/types';
import type { EnvironmentDesign } from '../env/types';
import { defaultGaKnobSet, MUTATION_STYLES, TRAINING_RECIPES, type GaKnobSet } from '../brain/trainingRecipes';
import { clampEpisodeSeconds } from '../brain/constants';
import { importCreatureJson, importEnvironmentJson, importModelJson, isNetworkShape, isTaskId, type ModelExport } from './jsonIO';
import { encodeWeights } from './weightEncoding';
import type { NetworkShape } from '../brain/types';
import type { TaskId } from '../brain/types';
import {
  CURRENT_REPLAY_VERSIONS, isReplayVersionSnapshot, supportsReplayVersions,
  type ReplayVersionSnapshot,
} from './replayMetadata';

export { CURRENT_REPLAY_VERSIONS, type ReplayVersionSnapshot } from './replayMetadata';

export const EXPERIMENT_PACK_VERSION = 3 as const;
export const EXPERIMENT_PACK_V2 = 2 as const;
/** Pre–env-world-scale packs (embedded environments are dropped). */
export const EXPERIMENT_PACK_LEGACY_VERSION = 1 as const;

/** Named knob set only (how you search). */
export interface TrainingRecipeSave {
  kind: 'training_recipe';
  version: typeof EXPERIMENT_PACK_VERSION | typeof EXPERIMENT_PACK_V2 | typeof EXPERIMENT_PACK_LEGACY_VERSION;
  name: string;
  knobs: GaKnobSet;
  createdAt: number;
}

/** Full experiment: body + env + goal + recipe + optional brain. */
export interface ExperimentPack {
  kind: 'experiment_pack';
  version: typeof EXPERIMENT_PACK_VERSION | typeof EXPERIMENT_PACK_V2 | typeof EXPERIMENT_PACK_LEGACY_VERSION;
  name: string;
  goalId: string;
  task: TaskId;
  design: CreatureDesign;
  environment?: EnvironmentDesign;
  knobs: GaKnobSet;
  brain?: {
    shape: NetworkShape;
    weights: number[];
    fitness: number;
    metadata?: Omit<ModelExport, 'kind' | 'version' | 'name' | 'task' | 'design' | 'shape' | 'weightsB64' | 'fitness' | 'environment' | 'replayVersions'>;
  };
  replayVersions?: ReplayVersionSnapshot;
  createdAt: number;
}

import { readLibrary, writeLibrary } from './libraryStore';
const RECIPE_KEY = 'freshstart_named_recipes_v1';

export function loadNamedRecipes(forUpdate = false): TrainingRecipeSave[] {
  return readLibrary<TrainingRecipeSave>(RECIPE_KEY, forUpdate);
}

export function saveNamedRecipe(recipe: TrainingRecipeSave): void {
  const list = loadNamedRecipes(true).filter((r) => r.name !== recipe.name);
  list.unshift({ ...recipe, version: EXPERIMENT_PACK_VERSION });
  writeLibrary(RECIPE_KEY, list.slice(0, 40));
}

export function deleteNamedRecipe(name: string): void {
  writeLibrary(RECIPE_KEY, loadNamedRecipes(true).filter((r) => r.name !== name));
}
export function exportExperimentPackJson(pack: ExperimentPack): string {
  const payload: ExperimentPack = {
    ...pack,
    version: EXPERIMENT_PACK_VERSION,
    replayVersions: pack.replayVersions ?? CURRENT_REPLAY_VERSIONS,
  };
  return JSON.stringify(payload, null, 2);
}

type RecipeEnvelope = TrainingRecipeSave | ExperimentPack;
type ImportedModel = Extract<ReturnType<typeof importModelJson>, { ok: true }>['value'];

function checkHeader(file: RecipeEnvelope, expected: RecipeEnvelope['kind']): void {
  if (!file || file.kind !== expected) throw new Error(`Choose a Solemn Sandbox ${expected.replaceAll('_', ' ')} file.`);
  if (![1, 2, 3].includes(file.version)) throw new Error('Unsupported file version. Keep the original file.');
  if (typeof file.name !== 'string' || !file.name.trim() || !Number.isFinite(file.createdAt)) {
    throw new Error('The file is missing its name or creation date.');
  }
}

function checkedKnobs(raw: GaKnobSet): GaKnobSet {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Missing training settings.');
  const defaults = defaultGaKnobSet();
  const knobs = { ...defaults };
  for (const key of Object.keys(defaults) as (keyof GaKnobSet)[]) {
    if (raw[key] === undefined) continue; // Older recipes predate some controls.
    if (key === 'savedModelId') {
      if (raw[key] !== null && typeof raw[key] !== 'string') throw new Error('Invalid saved brain link.');
    } else if (typeof raw[key] !== typeof defaults[key]) throw new Error(`Invalid training setting: ${key}`);
    Object.assign(knobs, { [key]: raw[key] });
  }
  const limits: [number, number, number][] = [
    [knobs.populationSize, 2, 120], [knobs.batchSize, 1, knobs.populationSize],
    [knobs.eliteCount, 1, 4], [knobs.tournamentSize, 2, 8], [knobs.maxGenerations, 1, 500],
  ];
  if (limits.some(([n, min, max]) => !Number.isSafeInteger(n) || n < min || n > max) ||
      !Number.isFinite(knobs.mutationSigma) || knobs.mutationSigma < 0 ||
      !Number.isFinite(knobs.mutationResetRate) || knobs.mutationResetRate < 0 || knobs.mutationResetRate > 1 ||
      !Number.isFinite(knobs.phaseClockHz) || knobs.phaseClockHz < 0 || knobs.phaseClockHz > 8 ||
      !Number.isFinite(knobs.episodeSeconds) || (knobs.episodeSeconds <= 0 && knobs.episodeSeconds !== -1) ||
      !TRAINING_RECIPES.some(r => r.id === knobs.recipeId) || !MUTATION_STYLES.some(m => m.id === knobs.mutationStyle) ||
      !['fresh', 'best_of_run', 'saved'].includes(knobs.startFrom)) throw new Error('Unsupported training settings.');
  knobs.episodeSeconds = clampEpisodeSeconds(knobs.episodeSeconds === -1 ? Infinity : knobs.episodeSeconds);
  return knobs;
}

export function parseRecipeJson(json: string): TrainingRecipeSave {
  const file = JSON.parse(json) as TrainingRecipeSave;
  checkHeader(file, 'training_recipe');
  return { kind: 'training_recipe', version: EXPERIMENT_PACK_VERSION, name: file.name.trim(),
    createdAt: file.createdAt, knobs: checkedKnobs(file.knobs) };
}

export function experimentFromModel(name: string, knobs: GaKnobSet, modelJson: string): ExperimentPack {
  const parsed = importModelJson(modelJson);
  if (!parsed.ok) throw new Error(parsed.error);
  const { design, task, environment, shape, weights, fitness, name: _name, replayVersions, ...metadata } = parsed.value;
  return { kind: 'experiment_pack', version: EXPERIMENT_PACK_VERSION, name, createdAt: Date.now(),
    goalId: task, task, design, environment, replayVersions, knobs,
    brain: { shape, weights: Array.from(weights), fitness, metadata } };
}

export function importExperimentPack(json: string): { pack: ExperimentPack; model?: ImportedModel; warning: string } {
  const file = JSON.parse(json) as ExperimentPack;
  checkHeader(file, 'experiment_pack');
  if (!isTaskId(file.task) || file.goalId !== file.task) throw new Error('Unsupported experiment goal.');
  const knobs = checkedKnobs(file.knobs);
  const body = importCreatureJson(JSON.stringify(file.design));
  if (!body.ok) throw new Error(body.error);
  const warnings: string[] = [];
  let environment: EnvironmentDesign | undefined;
  if (file.environment && file.version === EXPERIMENT_PACK_LEGACY_VERSION) {
    warnings.push('The v1 course used an older world scale. Flat Ground is open so you can rebuild it.');
  } else if (file.environment) {
    const world = importEnvironmentJson(JSON.stringify({ kind: 'freshstart-environment', version: 2, environment: file.environment }));
    if (!world.ok) throw new Error(world.error);
    environment = world.value;
  }
  if (file.replayVersions && (!isReplayVersionSnapshot(file.replayVersions) || !supportsReplayVersions(file.replayVersions))) {
    throw new Error('Unsupported experiment physics, course or reward version.');
  }
  let model: ImportedModel | undefined;
  if (file.brain !== undefined) {
    const brain = file.brain;
    if (!brain || !isNetworkShape(brain.shape) || !Array.isArray(brain.weights) ||
        brain.weights.length !== brain.shape.weightCount || !brain.weights.every(Number.isFinite) || !Number.isFinite(brain.fitness)) {
      throw new Error('Invalid experiment brain shape, weights or fitness.');
    }
    const meta = brain.metadata ?? {};
    const version = meta.controllerManifest ? (environment && file.replayVersions ? 3 : 2) : 1;
    const specialist = !meta.boxingMeta && file.task === 'boxing'
      ? { boxingMeta: { divisionId: 'open-frame', ruleVersion: 1, obsPackVersion: 3, brainHz: 30 } }
      : !meta.joustingMeta && file.task === 'jousting'
        ? { joustingMeta: { divisionId: 'open-frame', ruleVersion: 1, obsPackVersion: 2, brainHz: 30 } } : {};
    if (Object.keys(specialist).length) warnings.push('This older pack omitted its division. The open-frame division is selected.');
    const restored = importModelJson(JSON.stringify({ ...meta, ...specialist, kind: 'freshstart-model', version,
      name: file.name, task: file.task, design: body.value, shape: brain.shape, fitness: brain.fitness,
      weightsB64: encodeWeights(new Float32Array(brain.weights)), phaseClockHz: meta.phaseClockHz ?? knobs.phaseClockHz,
      replayVersions: file.replayVersions, environment }));
    if (!restored.ok) throw new Error(restored.error);
    model = { ...restored.value, ...(environment ? { environment } : {}) };
  }
  const pack: ExperimentPack = { kind: 'experiment_pack', version: EXPERIMENT_PACK_VERSION,
    name: file.name.trim(), task: file.task, goalId: file.goalId, design: body.value, environment,
    createdAt: file.createdAt, knobs, brain: file.brain, replayVersions: file.replayVersions };
  return { pack, model, warning: warnings.join(' ') };
}

export function parseExperimentPack(json: string): ExperimentPack {
  return importExperimentPack(json).pack;
}
export function exportRecipeJson(recipe: TrainingRecipeSave): string {
  return JSON.stringify(
    { ...recipe, version: EXPERIMENT_PACK_VERSION },
    null,
    2,
  );
}
