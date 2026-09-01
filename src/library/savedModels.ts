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
}

export function encodeWeights(weights: Float32Array): string {
  const bytes = new Uint8Array(weights.buffer, weights.byteOffset, weights.byteLength);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export function decodeWeights(b64: string): Float32Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

/** @deprecated Use displayNameForTrained from fileVocabulary. */
export function trainedModelName(buildName: string): string {
  const base = (buildName || 'Creature').trim() || 'Creature';
  return base;
}

function readAll(): SavedModel[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedModel[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(models: SavedModel[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(models));
}

function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

function dedupeByName(models: SavedModel[]): SavedModel[] {
  const best = new Map<string, SavedModel>();
  for (const model of models) {
    const key = nameKey(model.name) || model.id;
    const prev = best.get(key);
    if (!prev || model.savedAt >= prev.savedAt) best.set(key, model);
  }
  return [...best.values()];
}

export function loadSavedModels(): SavedModel[] {
  const all = readAll();
  const deduped = dedupeByName(all);
  if (deduped.length !== all.length) writeAll(deduped);
  return deduped.sort((a, b) => b.savedAt - a.savedAt);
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
};

function buildSavedModel(opts: SaveModelOpts, id: string): SavedModel {
  return {
    id,
    name: opts.name || `${opts.task} model`,
    kind: opts.kind ?? 'trained',
    task: opts.task,
    shape: { ...opts.shape },
    weightsB64: encodeWeights(opts.genome.weights),
    designFingerprint: recipeFingerprint(opts.task, opts.design),
    designName: opts.design.name,
    fitness: opts.genome.fitness,
    savedAt: Date.now(),
    ...(opts.genome.morph
      ? {
          morph: opts.genome.morph,
          morphFingerprint: morphFingerprint(opts.genome.morph),
        }
      : {}),
    ...(opts.danceMeta ? { danceMeta: { ...opts.danceMeta } } : {}),
    ...(opts.boxingMeta ? { boxingMeta: { ...opts.boxingMeta } } : {}),
    ...(opts.task === 'boxing' ? { boxingDesign: cloneDesign(opts.design) } : {}),
    ...(opts.joustingMeta ? { joustingMeta: { ...opts.joustingMeta } } : {}),
    ...(opts.task === 'jousting' ? { joustingDesign: cloneDesign(opts.design) } : {}),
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
  const all = readAll();
  all.push(model);
  writeAll(all);
  return model;
}

export function replaceSavedModel(id: string, opts: SaveModelOpts): SavedModel | null {
  const all = readAll();
  const idx = all.findIndex((m) => m.id === id);
  if (idx < 0) return null;
  const model = buildSavedModel(opts, id);
  all[idx] = model;
  writeAll(all);
  return model;
}

export function deleteSavedModel(id: string): void {
  writeAll(readAll().filter((m) => m.id !== id));
}

/** Rename a saved trained/brain entry. Empty names are ignored. */
export function renameSavedModel(id: string, name: string): SavedModel | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const all = readAll();
  const idx = all.findIndex((m) => m.id === id);
  if (idx < 0) return null;
  const next: SavedModel = { ...all[idx], name: trimmed };
  all[idx] = next;
  writeAll(all);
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
} {
  return {
    shape: { ...model.shape },
    weights: decodeWeights(model.weightsB64),
    ...(model.morph ? { morph: model.morph } : {}),
  };
}
