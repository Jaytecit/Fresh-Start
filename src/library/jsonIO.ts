/**
 * C5 — JSON import/export for creatures, trained models, and environments.
 */
import { cloneAppearance } from '../appearance/types.js';
import type { NetworkShape, TaskId } from '../brain/types';
import { cloneDesign, isFixedGuideHalfBone, normalizeMuscleAnchor, type CreatureDesign } from '../creature/types.js';
import { isAeroType } from '../editor/aeroValidation.js';
import { clampTerrain } from '../env/terrainMath.js';
import { clampAuthoredCurriculum } from '../env/courseCurriculum.js';
import { clampScoreRegion } from '../brain/scoreRegions.js';
import { clampCourseMarker } from '../brain/courseMarkers.js';
import {
  cloneEnvironment,
  clampTower,
  defaultSpawn,
  isCourseMarkerKind,
  isEnvTheme,
  isObstacleKind,
  isScoreRegionKind,
  type EnvironmentDesign,
  type EnvCourseMarker,
  type EnvObstacle,
  type EnvScoreRegion,
  type EnvSpawn,
  type EnvTerrain,
  type EnvTower,
} from '../env/types.js';
import {
  clampFootMass,
  clampLaunchPadApex,
  clampWheelMass,
  clampWheelRadius,
} from '../physics/constants.js';
import { decodeWeights, encodeWeights } from './weightEncoding.js';
import {
  type BoxingModelMeta,
  type DanceCurriculumMeta,
  type JoustingModelMeta,
} from './savedModels';
import { BOXING_OBS_PACK_VERSION, JOUST_OBS_PACK_VERSION, clampPhaseClockHz } from '../brain/constants.js';
import { creatureGraphError, nonFiniteNumberPath } from './importValidation.js';
import {
  compileControllerManifest,
  isControllerManifest,
  type ControllerManifest,
} from '../brain/controllerManifest.js';
import {
  CURRENT_REPLAY_VERSIONS,
  isReplayVersionSnapshot,
  supportsReplayVersions,
  type ReplayVersionSnapshot,
} from './replayMetadata.js';

export type JsonResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };
import { isTrainingBodySource, type TrainingBodySource } from './bodySnapshot.js';

import { defaultEvaluation, isEvaluationSettings, type EvaluationSettings } from '../brain/evaluationSettings.js';
import { FOOT_MASS_DEFAULT, WHEEL_MASS_DEFAULT } from '../physics/constants.js';

export interface CreatureExport {
  kind: 'freshstart-creature';
  version: 1;
  design: CreatureDesign;
}

export interface ModelExport {
  kind: 'freshstart-model';
  version: 1 | 2 | 3;
  name: string;
  task: TaskId;
  shape: NetworkShape;
  weightsB64: string;
  fitness: number;
  design: CreatureDesign;
  trainingSource?: TrainingBodySource;
  danceMeta?: DanceCurriculumMeta;
  boxingMeta?: BoxingModelMeta;
  joustingMeta?: JoustingModelMeta;
  /** Phase-clock rhythm (Hz) used during training. */
  phaseClockHz?: number;
  controllerManifest?: ControllerManifest;
  environment?: EnvironmentDesign;
  replayVersions?: ReplayVersionSnapshot;
  evaluation?: EvaluationSettings;
}

export interface EnvironmentExport {
  kind: 'freshstart-environment';
  version: 2;
  environment: EnvironmentDesign;
}

const TASK_IDS: ReadonlySet<string> = new Set([
  'run',
  'jump',
  'climb',
  'motor',
  'flight',
  'flight_wing',
  'flight_glider',
  'flight_para',
  'flight_height',
  'flight_distance',
  'rough',
  'roll',
  'sprint',
  'speed',
  'stay',
  'hang',
  'longjump',
  'clear_bar',
  'hop',
  'motor_ramp',
  'motor_gap',
  'motor_hurdles',
  'motor_sprint',
  'boxing',
  'jousting',
  'dance',
]);

export function isTaskId(v: unknown): v is TaskId {
  return typeof v === 'string' && TASK_IDS.has(v);
}

function isBoxingModelMeta(v: unknown): v is BoxingModelMeta {
  if (!v || typeof v !== 'object') return false;
  const meta = v as Partial<BoxingModelMeta>;
  return (
    (meta.divisionId === 'upright' ||
      meta.divisionId === 'grounded' ||
      meta.divisionId === 'open-frame') &&
    meta.ruleVersion === 1 &&
    meta.obsPackVersion === BOXING_OBS_PACK_VERSION &&
    meta.brainHz === 30
  );
}

function isJoustingModelMeta(v: unknown): v is JoustingModelMeta {
  if (!v || typeof v !== 'object') return false;
  const meta = v as Partial<JoustingModelMeta>;
  if (
    meta.ruleVersion !== 1 ||
    meta.obsPackVersion !== JOUST_OBS_PACK_VERSION ||
    meta.brainHz !== 30
  ) {
    return false;
  }
  if (meta.divisionId === undefined) return true;
  return (
    meta.divisionId === 'mounted' ||
    meta.divisionId === 'grounded' ||
    meta.divisionId === 'open-frame'
  );
}

export function isNetworkShape(v: unknown): v is NetworkShape {
  if (!v || typeof v !== 'object') return false;
  const s = v as Partial<NetworkShape>;
  return (
    typeof s.inputCount === 'number' && Number.isSafeInteger(s.inputCount) && s.inputCount > 0 &&
    typeof s.hiddenCount === 'number' && Number.isSafeInteger(s.hiddenCount) && s.hiddenCount > 0 &&
    typeof s.outputCount === 'number' && Number.isSafeInteger(s.outputCount) && s.outputCount >= 0 &&
    typeof s.weightCount === 'number' && Number.isSafeInteger(s.weightCount) &&
    s.weightCount === s.hiddenCount * s.inputCount + s.hiddenCount +
      s.outputCount * s.hiddenCount + s.outputCount
  );
}

export function exportCreatureJson(design: CreatureDesign): string {
  const payload: CreatureExport = {
    kind: 'freshstart-creature',
    version: 1,
    design: cloneDesign(design),
  };
  return JSON.stringify(payload, null, 2);
}

export function exportModelJson(opts: {
  name: string;
  task: TaskId;
  shape: NetworkShape;
  weights: Float32Array;
  fitness: number;
  design: CreatureDesign;
  trainingSource?: TrainingBodySource;
  danceMeta?: DanceCurriculumMeta;
  boxingMeta?: BoxingModelMeta;
  joustingMeta?: JoustingModelMeta;
  phaseClockHz?: number;
  environment: EnvironmentDesign;
  evaluation?: EvaluationSettings;
}): string {
  const controllerManifest = compileControllerManifest(opts.design, {
    task: opts.task,
    inputCount: opts.shape.inputCount,
    outputCount: opts.shape.outputCount,
    includeWheels: opts.task !== 'dance',
  });
  const payload: ModelExport = {
    kind: 'freshstart-model',
    version: 3,
    name: opts.name,
    task: opts.task,
    shape: { ...opts.shape },
    weightsB64: encodeWeights(opts.weights),
    fitness: opts.fitness,
    design: cloneDesign(opts.design),
    ...(opts.trainingSource ? {trainingSource: {...opts.trainingSource}} : {}),
    controllerManifest,
    environment: cloneEnvironment(opts.environment),
    replayVersions: { ...CURRENT_REPLAY_VERSIONS },
    evaluation: opts.evaluation ?? defaultEvaluation(opts.phaseClockHz),
    ...(opts.danceMeta ? { danceMeta: { ...opts.danceMeta } } : {}),
    ...(opts.boxingMeta ? { boxingMeta: { ...opts.boxingMeta } } : {}),
    ...(opts.joustingMeta ? { joustingMeta: { ...opts.joustingMeta } } : {}),
    ...(typeof opts.phaseClockHz === 'number' && Number.isFinite(opts.phaseClockHz)
      ? { phaseClockHz: clampPhaseClockHz(opts.phaseClockHz) }
      : {}),
  };
  return JSON.stringify(payload, null, 2);
}

export function importModelJson(raw: string): JsonResult<{
  name: string;
  task: TaskId;
  shape: NetworkShape;
  weights: Float32Array;
  fitness: number;
  design: CreatureDesign;
  trainingSource?: TrainingBodySource;
  danceMeta?: DanceCurriculumMeta;
  boxingMeta?: BoxingModelMeta;
  joustingMeta?: JoustingModelMeta;
  phaseClockHz?: number;
  controllerManifest?: ControllerManifest;
  environment?: EnvironmentDesign;
  replayVersions?: ReplayVersionSnapshot;
  evaluation?: EvaluationSettings;
}> {
  try {
    const data = JSON.parse(raw) as Partial<ModelExport>;
    if (data.kind !== 'freshstart-model') {
      return { ok: false, error: 'Invalid model JSON: expected freshstart-model' };
    }
    if (data.version !== 1 && data.version !== 2 && data.version !== 3) {
      return {
        ok: false,
        error: 'Invalid model JSON: unsupported version',
      };
    }
    if (!isTaskId(data.task) || !isNetworkShape(data.shape)) {
      return { ok: false, error: 'Invalid model JSON: bad task/shape' };
    }
    if (data.task === 'boxing' && !isBoxingModelMeta(data.boxingMeta)) {
      return {
        ok: false,
        error: 'Invalid Boxing model JSON: incompatible division/brain metadata',
      };
    }
    if (data.task === 'jousting' && !isJoustingModelMeta(data.joustingMeta)) {
      return {
        ok: false,
        error: 'Invalid Jousting model JSON: incompatible brain metadata',
      };
    }
    if (
      typeof data.shape.inputCount !== 'number' ||
      !Number.isFinite(data.shape.inputCount) ||
      typeof data.shape.hiddenCount !== 'number' ||
      !Number.isFinite(data.shape.hiddenCount) ||
      typeof data.shape.outputCount !== 'number' ||
      !Number.isFinite(data.shape.outputCount) ||
      typeof data.shape.weightCount !== 'number' ||
      !Number.isFinite(data.shape.weightCount)
    ) {
      return { ok: false, error: 'Invalid model JSON: bad task/shape' };
    }
    if (typeof data.weightsB64 !== 'string' || !data.weightsB64) {
      return { ok: false, error: 'Invalid model JSON: missing weights' };
    }
    const designResult = data.design
      ? importCreatureJson(
          JSON.stringify({
            kind: 'freshstart-creature',
            version: 1,
            design: data.design,
          }),
        )
      : { ok: false as const, error: 'Invalid model JSON: missing design' };
    if (!designResult.ok) {
      return { ok: false, error: designResult.error };
    }
    let controllerManifest: ControllerManifest | undefined;
    if (data.version === 2 || data.version === 3) {
      if (!isControllerManifest(data.controllerManifest)) {
        return { ok: false, error: 'Invalid model JSON: bad controller manifest' };
      }
      const expectedManifest = compileControllerManifest(designResult.value, {
        semanticsVersion: data.controllerManifest.semanticsVersion,
        task: data.task,
        inputCount: data.shape.inputCount,
        outputCount: data.shape.outputCount,
        includeWheels: data.task !== 'dance',
      });
      if (data.controllerManifest.hash !== expectedManifest.hash) {
        return { ok: false, error: 'Invalid model JSON: controller manifest does not match body/shape' };
      }
      controllerManifest = compileControllerManifest(designResult.value, {
        task: data.task, inputCount: data.shape.inputCount, outputCount: data.shape.outputCount, includeWheels: data.task !== 'dance',
      });
    }
    let environment: EnvironmentDesign | undefined;
    let replayVersions: ReplayVersionSnapshot | undefined;
    if (data.version === 3) {
      if (!isReplayVersionSnapshot(data.replayVersions)) {
        return { ok: false, error: 'Invalid model JSON: bad replay versions' };
      }
      if (!supportsReplayVersions(data.replayVersions)) {
        return { ok: false, error: 'Invalid model JSON: unsupported physics, reward, or environment version' };
      }
      if (!data.environment) {
        return { ok: false, error: 'Invalid model JSON: missing replay environment' };
      }
      const environmentResult = importEnvironmentJson(JSON.stringify({
        kind: 'freshstart-environment',
        version: CURRENT_REPLAY_VERSIONS.environment,
        environment: data.environment,
      }));
      if (!environmentResult.ok) return { ok: false, error: environmentResult.error };
      environment = environmentResult.value;
      replayVersions = { ...data.replayVersions };
    }
    if (data.evaluation !== undefined && !isEvaluationSettings(data.evaluation)) {
      return { ok: false, error: 'Invalid model JSON: incompatible evaluation settings' };
    }
    if (data.trainingSource !== undefined && !isTrainingBodySource(data.trainingSource))
      return {ok:false, error:'Invalid model JSON: bad training body revision'};
    const evaluation = data.evaluation ?? defaultEvaluation(data.phaseClockHz);
    if (!data.evaluation && (replayVersions?.reward ?? 1) === 1) evaluation.legacyLanding = true;
    // Historical solo Play applied body-wide defaults after spawn, overriding individual feet/wheels.
    const design = designResult.value;
    if ((replayVersions?.physics ?? 1) === 1) {
      if (design.footMass === undefined && design.joints.some(j => j.isFoot && !j.isWheel && j.mass !== undefined && j.mass !== FOOT_MASS_DEFAULT)) design.footMass = FOOT_MASS_DEFAULT;
      if (design.wheelMass === undefined && design.joints.some(j => j.isWheel && j.mass !== undefined && j.mass !== WHEEL_MASS_DEFAULT)) design.wheelMass = WHEEL_MASS_DEFAULT;
    }
    let weights: Float32Array;
    try {
      weights = decodeWeights(data.weightsB64);
    } catch {
      return { ok: false, error: 'Invalid model JSON: bad weights encoding' };
    }
    if (weights.length !== data.shape.weightCount) {
      return { ok: false, error: 'Invalid model JSON: weight count mismatch' };
    }
    if (!weights.every(Number.isFinite)) {
      return { ok: false, error: 'Invalid model JSON: non-finite weights' };
    }
    if (data.fitness !== undefined &&
        (typeof data.fitness !== 'number' || !Number.isFinite(data.fitness))) {
      return { ok: false, error: 'Invalid model JSON: non-finite fitness' };
    }
    return {
      ok: true,
      value: {
        name: (typeof data.name === 'string' && data.name.trim()) || 'Imported',
        task: data.task,
        shape: { ...data.shape },
        weights,
        fitness: typeof data.fitness === 'number' ? data.fitness : 0,
        design,
        evaluation,
        ...(data.trainingSource ? {trainingSource:{...data.trainingSource}} : {}),
        ...(controllerManifest ? { controllerManifest } : {}),
        ...(environment ? { environment } : {}),
        ...(replayVersions ? { replayVersions } : {}),
        ...(data.danceMeta ? { danceMeta: { ...data.danceMeta } } : {}),
        ...(data.boxingMeta ? { boxingMeta: { ...data.boxingMeta } } : {}),
        ...(data.joustingMeta ? { joustingMeta: { ...data.joustingMeta } } : {}),
        ...(typeof data.phaseClockHz === 'number' && Number.isFinite(data.phaseClockHz)
          ? { phaseClockHz: clampPhaseClockHz(data.phaseClockHz) }
          : {}),
      },
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function importCreatureJson(raw: string): JsonResult<CreatureDesign> {
  try {
    const data = JSON.parse(raw) as Partial<CreatureExport> &
      Partial<ModelExport> &
      Partial<CreatureDesign>;
    const nonFinite = nonFiniteNumberPath(data);
    if (nonFinite) return { ok: false, error: `Invalid creature JSON: non-finite number at ${nonFinite}` };
    if (data.kind === 'freshstart-creature' && data.version !== 1) {
      return { ok: false, error: 'Invalid creature JSON: unsupported version' };
    }
    if (data.kind === 'freshstart-model' && data.version !== 1 && data.version !== 2 && data.version !== 3) {
      return { ok: false, error: 'Invalid creature JSON: unsupported version' };
    }
    // Accept creature wrapper, trained-model wrapper (design nested), or bare design.
    const design =
      (data.kind === 'freshstart-creature' || data.kind === 'freshstart-model') &&
      data.design
        ? data.design
        : (data as CreatureDesign);

    if (!design || !Array.isArray(design.joints) || !Array.isArray(design.bones)) {
      return { ok: false, error: 'Invalid creature JSON: missing joints/bones' };
    }
    if (!Array.isArray(design.muscles)) {
      return { ok: false, error: 'Invalid creature JSON: missing muscles' };
    }
    const graphError = creatureGraphError(design);
    if (graphError) return { ok: false, error: `Invalid creature JSON: ${graphError}` };
    const footMassRaw = (design as { footMass?: unknown }).footMass;
    const footMass =
      typeof footMassRaw === 'number' ? clampFootMass(footMassRaw) : undefined;
    const wheelMassRaw = (design as { wheelMass?: unknown }).wheelMass;
    const wheelMass =
      typeof wheelMassRaw === 'number' ? clampWheelMass(wheelMassRaw) : undefined;
    const wheelRadiusRaw = (design as { wheelRadius?: unknown }).wheelRadius;
    const wheelRadius =
      typeof wheelRadiusRaw === 'number'
        ? clampWheelRadius(wheelRadiusRaw)
        : undefined;

    return {
      ok: true,
      value: {
        name: design.name || 'Imported',
        joints: design.joints.map((j) => {
          const next = { ...j };
          if (next.isGuideRing !== true) {
            delete next.isGuideRing;
            delete next.guideRingMode;
          } else if (next.guideRingMode !== 'fixed') {
            delete next.guideRingMode;
          }
          if (next.isWheel !== true) {
            delete next.isWheel;
            delete next.wheelDrive;
            delete next.motorStrength;
          } else if (next.wheelDrive === 'free') {
            next.wheelDrive = 'free';
            delete next.motorStrength;
          } else {
            delete next.wheelDrive;
          }
          return next;
        }),
        bones: design.bones.map((b) => {
          const next = { ...b };
          if (next.rigid !== true) delete next.rigid;
          const ringIds = [
            ...(Array.isArray(next.slidesThroughJointIds)
              ? next.slidesThroughJointIds
              : []),
            ...(typeof next.slidesThroughJointId === 'number' &&
            Number.isFinite(next.slidesThroughJointId)
              ? [next.slidesThroughJointId]
              : []),
          ].filter((id) => typeof id === 'number' && Number.isFinite(id));
          delete next.slidesThroughJointId;
          if (ringIds.length > 0) {
            next.slidesThroughJointIds = [...new Set(ringIds)];
          } else {
            delete next.slidesThroughJointIds;
          }
          if (next.aeroType !== undefined && !isAeroType(next.aeroType)) {
            delete next.aeroType;
          }
          if ((next.aeroArea ?? 0) <= 0) {
            delete next.aeroArea;
            delete next.aeroType;
          }
          // Rigid struts cannot host aero or slide through a guide.
          if (next.rigid === true) {
            delete next.aeroArea;
            delete next.aeroType;
            delete next.slidesThroughJointIds;
            delete next.slidesThroughJointId;
          }
          return next;
        }),
        muscles: design.muscles
          .map((m) => {
            const next = { ...m };
            const sa = normalizeMuscleAnchor(next.startAnchor);
            const ea = normalizeMuscleAnchor(next.endAnchor);
            if (sa === 0.5) delete next.startAnchor;
            else next.startAnchor = sa;
            if (ea === 0.5) delete next.endAnchor;
            else next.endAnchor = ea;
            return next;
          })
          .filter((m) => {
          const a = design.bones.find((b) => b.id === m.startBoneId);
          const b = design.bones.find((bb) => bb.id === m.endBoneId);
          // Drop muscles that target rigid struts / fixed-guide halves.
          if (!a || !b) return false;
          if (a.rigid === true || b.rigid === true) return false;
          if (isFixedGuideHalfBone(design, a) || isFixedGuideHalfBone(design, b))
            return false;
          return true;
        }),
        appearance: cloneAppearance(design.appearance),
        ...(footMass !== undefined ? { footMass } : {}),
        ...(wheelMass !== undefined ? { wheelMass } : {}),
        ...(wheelRadius !== undefined ? { wheelRadius } : {}),
      },
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function exportEnvironmentJson(environment: EnvironmentDesign): string {
  const payload: EnvironmentExport = {
    kind: 'freshstart-environment',
    version: 2,
    environment: cloneEnvironment(environment),
  };
  return JSON.stringify(payload, null, 2);
}

export function importEnvironmentJson(raw: string): JsonResult<EnvironmentDesign> {
  try {
    const data = JSON.parse(raw) as Partial<EnvironmentExport> &
      Partial<EnvironmentDesign>;
    const nonFinite = nonFiniteNumberPath(data);
    if (nonFinite) return { ok: false, error: `Invalid environment JSON: non-finite number at ${nonFinite}` };
    const fileVersion =
      data.kind === 'freshstart-environment' && typeof data.version === 'number'
        ? data.version
        : 1;
    if (fileVersion !== 2) {
      return {
        ok: false,
        error:
          'Unsupported environment version. Keep the original file; only v2 world-scale environments can be opened by this version.',
      };
    }
    const environment =
      data.kind === 'freshstart-environment' && data.environment
        ? data.environment
        : (data as EnvironmentDesign);

    if (!environment || typeof environment.name !== 'string') {
      return { ok: false, error: 'Invalid environment JSON: missing name' };
    }
    if (!isEnvTheme(environment.theme ?? '')) {
      return { ok: false, error: 'Invalid environment JSON: bad theme' };
    }
    if (!Array.isArray(environment.obstacles)) {
      return { ok: false, error: 'Invalid environment JSON: missing obstacles' };
    }
    const obstacles: EnvObstacle[] = [];
    for (const raw of environment.obstacles) {
      const o = raw as Partial<EnvObstacle>;
      if (!o || typeof o.id !== 'string' || !isObstacleKind(o.kind ?? '')) {
        return { ok: false, error: 'Invalid environment JSON: bad obstacle' };
      }
      if (
        typeof o.x !== 'number' ||
        typeof o.y !== 'number' ||
        typeof o.w !== 'number' ||
        typeof o.h !== 'number'
      ) {
        return { ok: false, error: 'Invalid environment JSON: obstacle numbers' };
      }
      obstacles.push({
        id: o.id,
        kind: o.kind!,
        x: o.x,
        y: o.y,
        w: o.w,
        h: o.h,
        ...(typeof o.rot === 'number' ? { rot: o.rot } : {}),
        ...(o.kind === 'stair' && (o.ascend === 'left' || o.ascend === 'right')
          ? { ascend: o.ascend }
          : {}),
        ...(o.kind === 'pad' && typeof o.launchApex === 'number'
          ? { launchApex: o.launchApex }
          : {}),
      });
    }
    const regions: EnvScoreRegion[] = [];
    if (environment.regions !== undefined && environment.regions !== null) {
      if (!Array.isArray(environment.regions)) {
        return { ok: false, error: 'Invalid environment JSON: bad regions' };
      }
      for (const raw of environment.regions) {
        const r = raw as Partial<EnvScoreRegion>;
        if (!r || typeof r.id !== 'string' || !isScoreRegionKind(r.kind ?? '')) {
          return { ok: false, error: 'Invalid environment JSON: bad region' };
        }
        if (
          typeof r.x !== 'number' ||
          typeof r.y !== 'number' ||
          typeof r.w !== 'number' ||
          typeof r.h !== 'number' ||
          typeof r.rate !== 'number'
        ) {
          return {
            ok: false,
            error: 'Invalid environment JSON: region numbers',
          };
        }
        regions.push(
          clampScoreRegion({
            id: r.id,
            kind: r.kind!,
            x: r.x,
            y: r.y,
            w: r.w,
            h: r.h,
            rate: r.rate,
            ...(typeof r.rot === 'number' ? { rot: r.rot } : {}),
          }),
        );
      }
    }
    const markers: EnvCourseMarker[] = [];
    if (environment.markers !== undefined && environment.markers !== null) {
      if (!Array.isArray(environment.markers)) {
        return { ok: false, error: 'Invalid environment JSON: bad markers' };
      }
      for (const raw of environment.markers) {
        const m = raw as Partial<EnvCourseMarker>;
        if (!m || typeof m.id !== 'string' || !isCourseMarkerKind(m.kind ?? '')) {
          return { ok: false, error: 'Invalid environment JSON: bad marker' };
        }
        if (
          typeof m.x !== 'number' ||
          typeof m.y !== 'number' ||
          typeof m.w !== 'number' ||
          typeof m.h !== 'number'
        ) {
          return {
            ok: false,
            error: 'Invalid environment JSON: marker numbers',
          };
        }
        markers.push(
          clampCourseMarker({
            id: m.id,
            kind: m.kind!,
            x: m.x,
            y: m.y,
            w: m.w,
            h: m.h,
            ...(typeof m.rot === 'number' ? { rot: m.rot } : {}),
            ...(m.kind === 'checkpoint' && typeof m.order === 'number'
              ? { order: m.order }
              : {}),
          }),
        );
      }
    }
    let terrain: EnvTerrain | undefined;
    if (environment.terrain !== undefined && environment.terrain !== null) {
      const rawT = environment.terrain as Partial<EnvTerrain>;
      if (
        typeof rawT.startX !== 'number' ||
        typeof rawT.endX !== 'number' ||
        typeof rawT.amplitude !== 'number' ||
        !Array.isArray(rawT.samples) ||
        rawT.samples.length < 2 ||
        !rawT.samples.every((s) => typeof s === 'number' && Number.isFinite(s))
      ) {
        return { ok: false, error: 'Invalid environment JSON: bad terrain' };
      }
      terrain = {
        startX: rawT.startX,
        endX: rawT.endX,
        amplitude: rawT.amplitude,
        samples: rawT.samples.slice(),
        ...(typeof rawT.waves === 'number' && Number.isFinite(rawT.waves)
          ? { waves: rawT.waves }
          : {}),
      };
    }
    let tower: EnvTower | undefined;
    if (environment.tower !== undefined && environment.tower !== null) {
      const rawTower = environment.tower as Partial<EnvTower>;
      if (
        typeof rawTower.x !== 'number' ||
        typeof rawTower.baseW !== 'number' ||
        typeof rawTower.height !== 'number'
      ) {
        return { ok: false, error: 'Invalid environment JSON: bad tower' };
      }
      tower = {
        x: rawTower.x,
        baseW: rawTower.baseW,
        height: rawTower.height,
      };
    }
    let spawn: EnvSpawn = defaultSpawn();
    if (environment.spawn !== undefined && environment.spawn !== null) {
      const rawSpawn = environment.spawn as Partial<EnvSpawn>;
      if (typeof rawSpawn.x !== 'number' || typeof rawSpawn.y !== 'number') {
        return { ok: false, error: 'Invalid environment JSON: bad spawn' };
      }
      spawn = { x: rawSpawn.x, y: rawSpawn.y };
    }
    const curriculum = clampAuthoredCurriculum(
      environment.curriculum as Parameters<typeof clampAuthoredCurriculum>[0],
    );
    let value = cloneEnvironment({
      ...(environment as EnvironmentDesign),
      obstacles,
      regions,
      markers,
      curriculum,
      terrain,
      tower,
      spawn,
    });
    value = cloneEnvironment({
      ...value,
      obstacles: value.obstacles.map((o) =>
        o.kind === 'pad'
          ? { ...o, launchApex: clampLaunchPadApex(o.launchApex) }
          : o,
      ),
      terrain: value.terrain ? clampTerrain(value.terrain) : undefined,
      tower: value.tower ? clampTower(value.tower) : undefined,
    });
    return { ok: true, value };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
