import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importModelJson, exportModelJson } from '../src/library/jsonIO.ts';
import { loadSavedModels, modelToSeed, saveModel } from '../src/library/savedModels.ts';
import { defaultEvaluation, type EvaluationSettings } from '../src/brain/evaluationSettings.ts';
import type { Genome, NetworkShape, TaskId } from '../src/brain/types.ts';
import { FIXED_DT } from '../src/physics/constants.ts';
import { Simulation, type LiveEvolveOptions } from '../src/sim/simulation.ts';
import { openSandbox } from '../src/sim/openSandbox.ts';
import { MOTOR_CART, SIMPLE_HOPPER } from '../src/creature/presets.ts';
import { evaluateTaskEpisode } from '../src/brain/tasks.ts';
import { shapeForDesign } from '../src/sim/simulation.ts';
import { buildObservations } from '../src/brain/observations.ts';
import { compileControllerManifest, actuatorTransferPreview } from '../src/brain/controllerManifest.ts';
import { HEIGHT_SCALE, ANG_VEL_SCALE, GROUND_CONTACT_Y } from '../src/brain/constants.ts';
import { structureChannelBudget } from '../src/creature/structureGenes.ts';
import { zeroMorphGenes } from '../src/creature/morphGenes.ts';
import { makeShape } from '../src/brain/network.ts';
import { flatGroundEnv, type EnvironmentDesign } from '../src/env/types.ts';
import type { CreatureDesign } from '../src/creature/types.ts';
import type { TaskEpisodeMetrics } from '../src/brain/taskScore.ts';

const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
} });
type Replay = NonNullable<Genome['replay']>;
const point = (snap: ReturnType<Simulation['step']>) => {
  const joints = snap.agents[0]?.joints ?? snap.joints;
  return joints.map(({ x, y }) => [x, y]);
};

async function cohort(design: CreatureDesign, environment: EnvironmentDesign, task: TaskId,
  evaluation: EvaluationSettings, seed: NonNullable<LiveEvolveOptions['seedGenome']>, structure = false) {
  const sim = new Simulation();
  await sim.init();
  try {
    sim.timeScale = 1;
    sim.applyEvaluation(evaluation);
    sim.setEnvironment(environment);
    let winner: Genome | undefined;
    let layout: NetworkShape | undefined;
    let metrics: TaskEpisodeMetrics | undefined;
    sim.onEpisodeComplete = event => { metrics = event.metrics; };
    sim.startLiveEvolve({ design, task, seed: 39, populationSize: 1, batchSize: 1, maxGenerations: 1,
      raycastObservations: false, morphEvolve: structure, structuralMorphEvolve: structure,
      episodeSeconds: evaluation.episodeSeconds, priorities: evaluation.priorities,
      breed: { stopAfterFall: evaluation.stopAfterFall }, seedGenome: seed,
      onFinished: (genome, shape) => { winner = genome; layout = shape; } });
    const path = [];
    for (let tick = 0; sim.isEvolving && tick < evaluation.episodeSeconds * 60 + 3; tick++) {
      const snap = sim.step(FIXED_DT);
      if (sim.isEvolving && tick % 5 === 1) path.push(point(snap));
    }
    assert(winner?.replay && layout && metrics);
    return { winner, shape: layout, metrics, path };
  } finally { sim.world?.free(); }
}

async function replay(policy: Replay) {
  const sim = await openSandbox({ ...policy, brain: policy });
  try {
    sim.beginSoloEpisodeWatch(policy.evaluation.episodeSeconds, policy.evaluation.priorities, policy.evaluation.stopAfterFall);
    const path = [];
    for (let tick = 0; tick < policy.evaluation.episodeSeconds * 60 + 3; tick++) {
      const snap = sim.step(FIXED_DT);
      if (snap.lastEpisodeMetrics) return { metrics: snap.lastEpisodeMetrics, path };
      if (tick % 5 === 1) path.push(point(snap));
    }
    throw new Error('Replay did not return metrics');
  } finally { sim.world?.free(); }
}

async function verify(run: Awaited<ReturnType<typeof cohort>>, structure: boolean) {
  const policy = run.winner.replay!;
  const file = importModelJson(exportModelJson({ ...policy, fitness: run.winner.fitness, name: policy.design.name }));
  assert(file.ok && file.value.environment && file.value.evaluation);
  const reopened = { ...file.value, environment: file.value.environment, evaluation: file.value.evaluation };
  saveModel({ ...policy, name: policy.design.name, shape: run.shape, genome: run.winner });
  const local = loadSavedModels().find(model => model.name === policy.design.name)!;
  assert(local.trainedDesign && local.environment && local.evaluation);
  const library = { ...modelToSeed(local), task: local.task, design: local.trainedDesign,
    environment: local.environment, evaluation: local.evaluation };
  for (const candidate of [policy, reopened, library]) {
    assert.deepEqual(candidate.weights, policy.weights);
    const played = await replay(candidate);
    assert.deepEqual(played.path, run.path, policy.design.name + ' trajectory');
    assert.deepEqual(played.metrics, run.metrics, policy.design.name + ' score and raw measurements');
  }
  const continued = await cohort(reopened.design, reopened.environment, reopened.task, reopened.evaluation,
    { ...reopened, replay: reopened }, structure);
  assert.deepEqual(continued.path, run.path, 'first candidate after Keep training');
  assert.deepEqual(continued.metrics, run.metrics);
  console.log(policy.design.name, { score: run.metrics.fitness, raw: run.metrics.rawFitness,
    distance: run.metrics.distance, checkpoints: run.metrics.checkpointsHit, samples: run.path.length });
}

const pipit = importModelJson(readFileSync(new URL('../public/experiments/pipit.json', import.meta.url), 'utf8'));
assert(pipit.ok && pipit.value.environment);
const walker = pipit.value;
// Previously published files used the solo body's implicit global foot mass and the first label contract.
const legacy = JSON.parse(readFileSync(new URL('../public/experiments/pipit.json', import.meta.url), 'utf8'));
delete legacy.evaluation;
delete legacy.design.footMass;
legacy.replayVersions.physics = legacy.replayVersions.reward = 1;
legacy.controllerManifest = compileControllerManifest(legacy.design, { task: legacy.task, ...legacy.shape,
  includeWheels: true, semanticsVersion: 1 });
for (const version of [1, 2, 3]) {
  const migrated = importModelJson(JSON.stringify({ ...legacy, version }));
  assert(migrated.ok && migrated.value.evaluation?.legacyLanding);
  assert.equal(migrated.value.design.footMass, 1);
  assert.deepEqual(migrated.value.weights, walker.weights);
  if (version > 1) assert.equal(migrated.value.controllerManifest?.semanticsVersion, 2);
}
await verify(await cohort(walker.design, walker.environment!, walker.task, {
  ...defaultEvaluation(walker.phaseClockHz), episodeSeconds: 20,
  priorities: { distance: 0.5, speed: 0.5, upright: 0.5, dontFall: 0.5 },
}, walker), false);

// Rapier contact ordering must not depend on prior plays or on other candidates' collider handles.
{
  const sim = new Simulation();
  await sim.init();
  const policy = { ...walker, environment: walker.environment!, evaluation: defaultEvaluation(walker.phaseClockHz) };
  try {
    let standard: number | undefined;
    for (let repetition = 0; repetition < 4; repetition++) {
      sim.playRecordedEpisode(policy);
      let completed: TaskEpisodeMetrics | undefined;
      while (!completed) completed = sim.step(FIXED_DT).lastEpisodeMetrics ?? undefined;
      standard ??= completed.fitness;
      assert.equal(completed.fitness, standard, 'repeat Play');
    }
    let scored: Genome | undefined;
    sim.startLiveEvolve({ design: policy.design, task: policy.task, seedGenome: { ...policy, replay: policy },
      raycastObservations: false, populationSize: 4, batchSize: 4, maxGenerations: 1, episodeSeconds: 20,
      breed: { mutationSigma: 0, mutationResetRate: 0 }, priorities: null, onFinished: best => { scored = best; } });
    for (let tick = 0; sim.isEvolving && tick < 1203; tick++) {
      const snap = sim.step(FIXED_DT);
      if (sim.isEvolving && tick % 60 === 0) {
        assert.equal(snap.agents.length, 4);
        const path = snap.agents[0]!.joints.map(j => [j.x, j.y]);
        for (const agent of snap.agents.slice(1)) assert.deepEqual(agent.joints.map(j => [j.x, j.y]), path);
      }
    }
    assert.equal(scored?.fitness, standard, 'the same brain earns the same score in larger batches');
  } finally { sim.dispose(); }
}

const budget = structureChannelBudget(MOTOR_CART);
const layout = makeShape(budget.outputCount, 12);
const weights = new Float32Array(layout.weightCount);
weights[weights.length - layout.outputCount + budget.maxMuscleChannels] = 2;
weights[weights.length - layout.outputCount + budget.maxMuscleChannels + 1] = -2;
const morph = zeroMorphGenes(MOTOR_CART);
morph.jointDx[0] = 0.1;
const cart = await cohort(MOTOR_CART, flatGroundEnv('Parity track'), 'motor', {
  ...defaultEvaluation(2.1), brainHz: 60, episodeSeconds: 3, footGrip: 3.2, worldGrip: 0.82, antiScoot: 0.3,
  priorities: { distance: 0.8, speed: 0.2, upright: 0.1, dontFall: 0.6 },
}, { shape: layout, weights, morph, topology: MOTOR_CART }, true);
assert.notEqual(cart.winner.replay!.design.joints[0]!.x, MOTOR_CART.joints[0]!.x);
assert.deepEqual([...cart.winner.replay!.weights.slice(-2)], [2, -2]);
await verify(cart, true);

const hopperShape = shapeForDesign(SIMPLE_HOPPER, { raycast: false });
const zero = new Float32Array(hopperShape.weightCount);
for (const scene of ['floor', 'platform', 'flight'] as const) {
  const environment = flatGroundEnv(scene);
  if (scene === 'platform') {
    environment.obstacles = [{ id: 'raised', kind: 'box', x: 0, y: 1, w: 60, h: 2 }];
    environment.spawn = { x: 0, y: 2.4 };
  }
  if (scene === 'flight') environment.spawn = { x: 0, y: 24 };
  const evaluation = { ...defaultEvaluation(), episodeSeconds: 3, stopAfterFall: true };
  const engine = await openSandbox({ design: SIMPLE_HOPPER, environment });
  try {
    const headless = evaluateTaskEpisode(engine, SIMPLE_HOPPER, hopperShape, zero, 'flight_para', 3);
    const live = await cohort(SIMPLE_HOPPER, environment, 'flight_para', evaluation, { shape: hopperShape, weights: zero });
    const solo = await replay(live.winner.replay!);
    assert.deepEqual(headless, live.metrics, scene + ' headless/cohort');
    assert.deepEqual(headless, solo.metrics, scene + ' headless/solo');
    if (scene === 'platform') assert(headless.airTime < 1);
    if (scene === 'flight') assert(headless.airTime > 1);
    console.log(scene, 'airtime', headless.airTime.toFixed(3));
  } finally { engine.world?.free(); }
}

for (const altitude of [12, 0] as const) {
  const environment = flatGroundEnv('Landing');
  environment.spawn = { x: 0, y: 12 };
  environment.regions = [{ id: 'landing', kind: 'landing', x: 0, y: altitude, w: 100, h: 3, rate: 12 }];
  const evaluation = { ...defaultEvaluation(), episodeSeconds: 3 };
  const result = await replay({ shape: hopperShape, weights: zero, evaluation, task: 'flight_para', design: SIMPLE_HOPPER, environment });
  assert.equal(result.metrics.regionReward > 0, altitude === 0);
  assert.equal(result.metrics.termination, altitude === 0 ? 'Landing' : 'Time limit');
}

{
  const engine = await openSandbox({ design: SIMPLE_HOPPER });
  try {
    const creature = engine.creature!;
    creature.joints.forEach((joint, i) => { joint.body.setTranslation({ x: i, y: i ? 4 : 0 }, true); });
    creature.bones.forEach(bone => { bone.body.setRotation(0.5, true); bone.body.setAngvel(2, true); });
    const readings = buildObservations(creature);
    const manifest = compileControllerManifest(SIMPLE_HOPPER, { task: 'run', ...hopperShape, includeWheels: true });
    const value = (key: string) => readings[manifest.inputs.findIndex(channel => channel.key === key)];
    assert.equal(value('body:min-clearance'), 0 / HEIGHT_SCALE);
    assert(Math.abs(value('body:mean-angular-velocity')! - 2 / ANG_VEL_SCALE) < 1e-6);
    assert(Math.abs(value('body:mean-angle')! - 0.5 / Math.PI) < 1e-6);
    const touching = creature.joints.filter(joint => joint.body.translation().y < GROUND_CONTACT_Y).length;
    assert(Math.abs(value('body:joint-contact')! - touching / creature.joints.length) < 1e-6);
    assert.deepEqual(manifest.inputs[0]!.range, [null, null]);
    const source = compileControllerManifest(MOTOR_CART, { task: 'motor', inputCount: 12, outputCount: 4, includeWheels: true });
    const target = compileControllerManifest({ ...MOTOR_CART, muscles: [...MOTOR_CART.muscles].reverse() },
      { task: 'motor', inputCount: 12, outputCount: 4, includeWheels: true });
    assert.match(actuatorTransferPreview(source, target), /4 actuator bindings kept, 2 reordered/);
  } finally { engine.world?.free(); }
}
