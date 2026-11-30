/** Local JSON-lines control surface for the sandbox locomotion simulator. */
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import type { Simulation } from '../src/sim/simulation.ts';
import { openSandbox } from '../src/sim/openSandbox.ts';
import { FIXED_DT } from '../src/physics/constants.ts';
import { PHASE_CLOCK_HZ, OBS_COUNT, isRaycastObservationCount } from '../src/brain/constants.ts';
import { buildRaycastObservations } from '../src/brain/raycastObs.ts';
import { compileControllerManifest } from '../src/brain/controllerManifest.ts';
import type { NetworkShape } from '../src/brain/types.ts';
import { avgJointX, buildObservations } from '../src/brain/observations.ts';
import { emptyCourseMarkerAccum, updateCourseMarkerAccum } from '../src/brain/courseMarkers.ts';
import { applyCourseCurriculumStage, courseCurriculumFromAuthored } from '../src/env/courseCurriculum.ts';
import { flatGroundEnv } from '../src/env/types.ts';
import { exportModelJson, importModelJson, importCreatureJson, importEnvironmentJson, isTaskId } from '../src/library/jsonIO.ts';

let sim: Simulation | undefined;
let gates = emptyCourseMarkerAccum([]);
let phaseClockHz = PHASE_CLOCK_HZ;
let loadedEvaluation: import('../src/brain/evaluationSettings.ts').EvaluationSettings | undefined;
let loadedBrain: { shape: NetworkShape; weights: Float32Array } | undefined;
let startX = 0;
let markers = flatGroundEnv().markers ?? [];
const defaultModel = new URL('../public/experiments/pipit.json', import.meta.url);
const unwrap = <T,>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!result.ok) throw Error(result.error);
  return result.value;
};

async function reset(request: Record<string, unknown>) {
  if (request.body && request.model) throw Error('Choose one body or trained model.');
  const model = request.body ? null : unwrap(importModelJson(request.model
    ? JSON.stringify(request.model) : readFileSync(defaultModel, 'utf8')));
  const task = request.task ?? model?.task ?? 'run';
  if (!isTaskId(task) || ['boxing', 'dance', 'jousting'].includes(task) ||
    (model && ['boxing', 'dance', 'jousting'].includes(model.task)))
    throw Error('This bridge runs solo locomotion models.');
  const design = model?.design ?? unwrap(importCreatureJson(JSON.stringify(request.body)));
  let world = request.environment ? unwrap(importEnvironmentJson(JSON.stringify(request.environment)))
    : model?.environment ?? flatGroundEnv();
  if (request.lesson !== undefined) {
    const curriculum = courseCurriculumFromAuthored(world);
    const index = curriculum?.stages.findIndex(s => s.id === request.lesson) ?? -1;
    if (!curriculum || index < 0) throw Error('Unknown curriculum lesson.');
    world = applyCourseCurriculumStage(curriculum, index);
  }
  const clock = model?.evaluation?.phaseClockHz ?? model?.phaseClockHz ?? PHASE_CLOCK_HZ;
  const next = await openSandbox({ design, environment: world, task,
    phaseClockHz: clock, evaluation: model?.evaluation, brain: model ?? undefined });
  sim?.dispose();
  sim = next;
  loadedBrain = model ?? undefined;
  loadedEvaluation = model?.evaluation;
  markers = world.markers ?? [];
  gates = emptyCourseMarkerAccum(markers);
  startX = avgJointX(next.creature!);
  phaseClockHz = clock;
  const outputs = compileControllerManifest(design, { task, inputCount: OBS_COUNT,
    outputCount: sim.manualDrives.length, includeWheels: true }).outputs;
  return { body: design.name, environment: world.name, actionCount: outputs.length, actions: outputs.map(o => o.key),
    lessons: (world.curriculum?.stages ?? []).map(s => ({ id: s.id, label: s.label })), ...observe(next) };
}

function observe(sim: Simulation) {
  const snap = sim.snapshot();
  const creature = sim.creature!;
  const ctx = { world: sim.world, timeSec: sim.time, phaseClockHz, terrain: sim.activeTerrain(),
    scoreRegions: snap.scoreRegions, surfaces: [...snap.obstacles, ...snap.tower] };
  const inputs = loadedBrain?.shape.inputCount ?? OBS_COUNT;
  const sensors = isRaycastObservationCount(inputs)
    ? buildRaycastObservations(creature, sim.world, undefined, ctx).subarray(0, inputs)
    : buildObservations(creature, undefined, ctx);
  return { time: sim.time, distance: avgJointX(creature) - startX, mode: sim.driveMode,
    observations: Array.from(sensors), joints: snap.joints.map(({ id, x, y, vx, vy }) => ({ id, x, y, vx, vy })),
    checkpoints: gates.checkpointsHit, finished: gates.finished, finishTime: gates.finishTime };
}

function integer(value: unknown, min: number, max: number, label: string) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
    throw Error(`${label} must be an integer from ${min} to ${max}.`);
  return value;
}

async function evolve(source: Simulation, request: Record<string, unknown>) {
  const design = source.design!;
  const task = source.task;
  const environment = source.getEnvironment();
  const populationSize = integer(request.population ?? 12, 4, 128, 'population');
  const maxGenerations = integer(request.generations ?? 3, 1, 1000, 'generations');
  const episodeSeconds = integer(request.seconds ?? 10, 1, 300, 'seconds');
  const seed = integer(request.seed ?? 1, 0, 4294967295, 'seed');
  const evaluation = source.evaluationSettings(episodeSeconds, loadedEvaluation?.priorities ?? null, loadedEvaluation?.stopAfterFall ?? false);
  const search = await openSandbox({ design, environment, task, phaseClockHz, evaluation });
  try {
    let model;
    search.startLiveEvolve({ design, task, populationSize, maxGenerations, episodeSeconds, seed,
      batchSize: 1, seedGenome: loadedBrain ? { ...loadedBrain, replay: { ...loadedBrain, design, environment, task, evaluation } } : undefined,
      raycastObservations: isRaycastObservationCount(loadedBrain?.shape.inputCount ?? 0),
      priorities: evaluation.priorities, breed: { stopAfterFall: evaluation.stopAfterFall },
      onFinished: (best) => { model = JSON.parse(exportModelJson({
        ...best.replay!, name: design.name, phaseClockHz, fitness: best.fitness,
      })); },
    });
    while (search.isEvolving) search.step(FIXED_DT);
    if (!model) throw Error('The search ended without an evaluated brain.');
    return { model };
  } finally {
    search.dispose();
  }
}

async function dispatch(request: Record<string, unknown>) {
  if (request.op === 'reset') return reset(request);
  if (!sim) throw Error('Reset the bridge first.');
  if (request.op === 'observe') return observe(sim);
  if (request.op === 'scene') return { environment: sim.getEnvironment(), frame: sim.snapshot() };
  if (request.op === 'evolve') return evolve(sim, request);
  if (request.op !== 'step') throw Error('Expected reset, observe, scene, evolve, or step.');
  const ticks = integer(request.ticks ?? 1, 1, 3600, 'ticks');
  if (request.actions !== undefined) {
    const actions = request.actions;
    if (!Array.isArray(actions) || actions.length !== sim.manualDrives.length ||
      !actions.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1))
      throw Error('Expected one number in [-1, 1] per actuator.');
    sim.driveMode = 'manual';
    actions.forEach((value, i) => sim!.setManualDrive(i, value));
  }
  for (let i = 0; i < ticks; i++) {
    sim.step(FIXED_DT);
    gates = updateCourseMarkerAccum(sim.creature!, markers, sim.time, gates);
  }
  return observe(sim);
}

try {
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    try {
      const result = await dispatch(JSON.parse(line));
      console.log(JSON.stringify({ ok: true, result }));
    } catch (error) {
      console.log(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
    }
  }
} finally {
  sim?.dispose();
}
