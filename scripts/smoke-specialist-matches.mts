import assert from 'node:assert/strict';
import { DART_STRIDER } from '../src/creature/presets.ts';
import { JOUSTBOT } from '../src/creature/joustBot.ts';
import { UPRIGHT_FIGHTER } from '../src/boxing/referenceFighters.ts';
import type { BoxingFighterClock } from '../src/boxing/knockdown.ts';
import { boxingRingEnv } from '../src/env/boxingRingEnv.ts';
import { joustLaneEnv } from '../src/env/joustLaneEnv.ts';
import { flatGroundEnv } from '../src/env/types.ts';
import { BOXING_COUNT_SECONDS, FIXED_DT } from '../src/physics/constants.ts';
import { OBS_COUNT } from '../src/brain/constants.ts';
import { analyzePcm } from '../src/audio/trackAnalysis.ts';
import { evaluateDanceRollout } from '../src/brain/danceCurriculum.ts';
import { raceWinner, shapeForDesign, shapeForDanceDesign, shapeForBoxingDesign, shapeForJoustingDesign, Simulation,
  type HeadToHeadResult, type BoxingMatchResult, type JoustMatchResult } from '../src/sim/simulation.ts';

async function withWorld(run: (sim: Simulation) => void) {
  const sim = new Simulation();
  await sim.init();
  try { run(sim); }
  finally { sim.world?.free(); sim.world = null; }
}

const frames = (sim: Simulation, count: number) => {
  for (let i = 0; i < count; i++) sim.step(FIXED_DT);
};

function near(actual: number, expected: number, tolerance = 0.0001) {
  assert(Math.abs(actual - expected) < tolerance, `expected ${expected}, observed ${actual}`);
}

await withWorld(sim => {
  const design = DART_STRIDER, shape = shapeForDanceDesign(design);
  const weights = new Float32Array(shape.weightCount), zero = new Float32Array(shape.weightCount);
  let bass = 1, reads = 0;
  // Channel 12 is live bass. Only one hidden unit and each output use it.
  weights[OBS_COUNT] = 2;
  for (let i = 0; i < shape.outputCount; i++) weights[(shape.inputCount + 1 + i) * shape.hiddenCount] = 2;
  sim.audioObsProvider = () => { reads++; return { bass, lowMid: 0, highMid: 0, treble: 0, onset: 0, energy: bass }; };
  sim.setTask('dance'); sim.loadDesign(design); sim.setBrain(shape, weights); sim.driveMode = 'brain';
  frames(sim, 20);
  assert(reads >= 8);
  for (const drive of sim.getBrainChannelDrives()) near(drive, Math.tanh(2 * Math.tanh(2)));
  bass = 0; frames(sim, 8);
  assert(sim.getBrainChannelDrives().every(n => n === 0));
  const pcm = Float32Array.from({ length: 16000 }, (_, i) => .6 * Math.sin(2 * Math.PI * 85 * i / 8000));
  const audio = analyzePcm(pcm, 8000);
  const quietScore = evaluateDanceRollout(sim, design, shape, zero, audio, 1, null);
  const activeScore = evaluateDanceRollout(sim, design, shape, weights, audio, 1, null);
  assert(Math.abs(activeScore - quietScore) > 0.005, 'offline rollout must distinguish policies');

  // Capture the same reactive teacher before and after stage and combat teardown.
  const drives = design.muscles.map((_, i) => .55 + i * .06);
  const recordings: number[][] = [];
  sim.discoDriveProvider = () => drives;
  sim.discoSampleHook = sample => recordings.push([...sample.muscleDrives]);
  function record(label: string) {
    sim.setTask('dance'); sim.loadDesign(design); sim.driveMode = 'disco';
    recordings.length = 0; frames(sim, 24);
    assert(recordings.length >= 8, label);
    for (const row of recordings) assert.deepEqual(row, drives, label);
  }
  record('before transition');
  sim.startMultiDisco([{ design, offsetX: 3 }], () => drives.map(n => -n));
  frames(sim, 10); sim.clearDiscoDancers(); record('after staged dancer');
  const box = shapeForBoxingDesign(UPRIGHT_FIGHTER);
  const corner = { design: UPRIGHT_FIGHTER, shape: box, weights: new Float32Array(box.weightCount) };
  sim.setEnvironment(boxingRingEnv());
  sim.startBoxingMatch({ entries: [corner, corner], divisionId: 'upright', episodeSeconds: 2 });
  frames(sim, 2); sim.abortBoxingMatch(); record('after boxing');
  console.log(`M1/M2: live bass produced four ${Math.tanh(2 * Math.tanh(2)).toFixed(3)} drives, silence zero; offline scores ${quietScore.toFixed(3)}/${activeScore.toFixed(3)}, teacher restored after stage and boxing.`);
});

await withWorld(sim => {
  const shape = shapeForDesign(DART_STRIDER);
  const entry = { design: DART_STRIDER, shape, weights: new Float32Array(shape.weightCount) };
  const course = flatGroundEnv('Offset course'); course.spawn = { x: 100, y: 1.5 };
  const starts: number[][] = [];
  for (const env of [course, flatGroundEnv(), course]) {
    const results: HeadToHeadResult[] = [];
    sim.setEnvironment(env);
    sim.startHeadToHead({ entries: [entry, entry], divisionId: 'open-frame', task: 'run',
      episodeSeconds: FIXED_DT * 2, roundCount: 2, onFinished: value => results.push(value) });
    function checkStart() {
      const joints = sim.snapshot().agents.map(agent => agent.joints[0]);
      assert.equal(joints.length, 2);
      const offsets = joints.map(joint => joint.x - entry.design.joints[0].x);
      offsets.forEach((value, i) => near(value, env.spawn!.x + (i === 0 ? -3.5 : 3.5)));
      joints.forEach(joint => near(joint.y - entry.design.joints[0].y, env.spawn!.y));
      starts.push(offsets.map(n => +n.toFixed(1)));
    }
    checkStart(); frames(sim, 2); checkStart();
    for (let i = 0; i < 6 && !results.length; i++) sim.step(FIXED_DT);
    assert.equal(results.length, 1);
    assert.deepEqual(results[0].heatWins, [0, 0]);
    assert.equal(results[0].winner, null);
  }
  assert.equal(raceWinner([3,3]), null); assert.equal(raceWinner([3,2.9]), 0); assert.equal(raceWinner([2.9,3]), 1);
  console.log('M4/M5: custom/default/custom rematch heat starts', starts, 'and tied heats awarded no winner.');
});

await withWorld(sim => {
  const shape = shapeForJoustingDesign(JOUSTBOT);
  const corner = { design: JOUSTBOT, shape, weights: new Float32Array(shape.weightCount) };
  const results: JoustMatchResult[] = [];
  sim.setEnvironment(joustLaneEnv());
  sim.startJoustMatch({ entries: [corner, corner], divisionId: 'mounted', episodeSeconds: 6, onFinished: value => results.push(value) });
  for (let i = 0; i < 600 && !results.length; i++) sim.step(FIXED_DT);
  const result = results[0]; assert(result);
  assert.equal(result.scorecard.pass.clashReason, 'timeout');
  assert.deepEqual(result.scorecard.hits.map(f => f.hits), [0, 0]);
  assert.deepEqual(result.scorecard.fighters.map(f => [f.unhorse, f.knockback]), [[0,0],[0,0]]);
  assert.equal(result.winner, null);
  console.log(`M6: neutral mounted pass, minimum distance ${result.scorecard.pass.minComDist.toFixed(2)}m, zero hits, unhorse and knockback points; draw.`);
});

// Set up the final half tick of a ten-count, then let the actual simulation
// update stance, clocks, scoring and finish callbacks in both entry points.
type Pair = {
  clocks: [BoxingFighterClock, BoxingFighterClock];
  stop: { reason: string; winner: number | null } | null;
  behavior: BoxingMatchResult['behavior']; score: BoxingMatchResult['score'];
  trainee: { uprightSum: number; uprightSteps: number }; sparring: { uprightSum: number; uprightSteps: number };
};
const shape = shapeForBoxingDesign(UPRIGHT_FIGHTER);
const boxer = { design: UPRIGHT_FIGHTER, shape, weights: new Float32Array(shape.weightCount) };
function primeCount(clocks: [BoxingFighterClock, BoxingFighterClock], double: boolean) {
  for (const clock of double ? clocks : [clocks[1]]) {
    Object.assign(clock, { down: true, fallen: true, countElapsed: BOXING_COUNT_SECONDS - FIXED_DT / 2, knockdowns: 1 });
  }
}
for (const double of [false, true]) {
  const terminal: BoxingMatchResult[] = [];
  const winner = double ? null : 0, reason = double ? 'draw' : 'count-out';
  await withWorld(sim => {
    sim.setEnvironment(boxingRingEnv());
    sim.startBoxingMatch({ entries: [boxer, boxer], divisionId: 'upright', episodeSeconds: 3, onFinished: r => terminal.push(r) });
    primeCount((sim as unknown as { boxing: { clocks: Pair['clocks'] } }).boxing.clocks, double);
    frames(sim, 1);
    assert.equal(terminal.length, 1); assert.equal(terminal[0].reason, reason); assert.equal(terminal[0].winner, winner);
  });
  await withWorld(sim => {
    sim.setEnvironment(boxingRingEnv());
    sim.startBoxingLiveEvolve({ design: boxer.design, divisionId: 'upright', opponentDesign: boxer.design,
      populationSize: 2, batchSize: 2, maxGenerations: 1, episodeSeconds: 3, seed: 1,
      seedGenome: { shape, weights: boxer.weights }, opponentWeights: boxer.weights });
    const pairs = (sim as unknown as { boxingLive: { pairs: Pair[] } }).boxingLive.pairs;
    primeCount(pairs[0].clocks, double);
    frames(sim, 1);
    const pair = pairs[0], match = terminal[0];
    assert.deepEqual(pair.stop, { winner, reason });
    assert.deepEqual(pair.score, match.score);
    for (const [k,v] of Object.entries(match.behavior)) {
      const actual = pair.behavior[k as keyof typeof pair.behavior];
      if (typeof v === 'number' && typeof actual === 'number') near(actual, v, 0.0003);
      else assert.deepEqual(actual, v, k);
    }
    near(pair.trainee.uprightSum / pair.trainee.uprightSteps, match.upright[0]);
    near(pair.sparring.uprightSum / pair.sparring.uprightSteps, match.upright[1]);
    const inputs = () => structuredClone([pair.score, pair.behavior, pair.clocks, pair.trainee.uprightSum,
      pair.trainee.uprightSteps, pair.sparring.uprightSum, pair.sparring.uprightSteps]);
    const stopped = inputs();
    frames(sim, 90);
    assert.deepEqual(inputs(), stopped);
    assert(pairs[1].trainee.uprightSteps > 60, 'an unfinished pair continued in the same live batch');
    console.log(`M7: ${reason} on the same tick in exhibition and training; scores stayed frozen for 90 more steps while the other pair continued.`);
  });
}
