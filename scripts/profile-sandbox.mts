/** Local, headless measurements; timings are reports, not machine-dependent gates. */
import assert from 'node:assert/strict';
import { SIMPLE_HOPPER, MOTOR_CART, SIMPLE_FLAPPER } from '../src/creature/presets.ts';
import { cloneDesign, type CreatureDesign } from '../src/creature/types.ts';
import { duplicateSelection } from '../src/editor/selectionOps.ts';
import { buildObservations } from '../src/brain/observations.ts';
import { createRng, evaluateNetwork, randomWeights } from '../src/brain/network.ts';
import { flatGroundEnv } from '../src/env/types.ts';
import { FIXED_DT } from '../src/physics/constants.ts';
import { Simulation, shapeForDesign } from '../src/sim/simulation.ts';

const sim = new Simulation();
await sim.init();
try {
  const rawStep = sim.world!.step.bind(sim.world!);
  let physicsMs = 0;
  sim.world!.step = (...args) => {
    const start = performance.now(); rawStep(...args); physicsMs += performance.now() - start;
  };
  let large = cloneDesign(SIMPLE_HOPPER);
  const sourceIds = large.joints.map((j) => j.id);
  for (let i = 1; i < 16; i++) large = duplicateSelection(large, sourceIds, i * 4, 0).design;
  large.name = '16 disconnected hoppers';
  const single: CreatureDesign = { name: 'Single passive joint', joints: [{ id: 1, x: 0, y: 1 }], bones: [], muscles: [] };
  const extremes = cloneDesign(SIMPLE_HOPPER);
  extremes.name = 'Mixed masses and strong muscles';
  extremes.joints[0].mass = 0.01; extremes.joints[1].mass = 100;
  extremes.muscles.forEach((m) => { m.strength = 2000; });
  const tiny = cloneDesign(single);
  tiny.name = 'Tiny bone'; tiny.joints.push({ id: 2, x: 1e-8, y: 1 });
  tiny.bones.push({ id: 1, startJointId: 1, endJointId: 2 });
  for (const design of [single, tiny, SIMPLE_HOPPER, MOTOR_CART, SIMPLE_FLAPPER, extremes, large]) {
    sim.setEnvironment(flatGroundEnv());
    sim.loadDesign(cloneDesign(design));
    const shape = shapeForDesign(design);
    const weights = randomWeights(shape, createRng(42));
    sim.setBrain(shape, weights); sim.driveMode = 'brain';
    for (let i = 0; i < 60; i++) sim.step(FIXED_DT);
    physicsMs = 0;
    const started = performance.now();
    for (let i = 0; i < 600; i++) {
      sim.step(FIXED_DT);
      if (i % 60 === 0) {
        for (const part of [...sim.creature!.joints, ...sim.creature!.bones]) {
          assert(Object.values(part.body.translation()).every(Number.isFinite), `${design.name}: finite position`);
          assert(Object.values(part.body.linvel()).every(Number.isFinite), `${design.name}: finite velocity`);
        }
      }
    }
    const elapsed = performance.now() - started;
    const inputs = new Float32Array(shape.inputCount);
    const hidden = new Float32Array(shape.hiddenCount), outputs = new Float32Array(shape.outputCount);
    const obsStart = performance.now();
    for (let i = 0; i < 1000; i++) buildObservations(sim.creature!, inputs);
    const obsMs = (performance.now() - obsStart) / 1000;
    const netStart = performance.now();
    for (let i = 0; i < 10000; i++) evaluateNetwork(shape, weights, inputs, outputs, hidden);
    const netMs = (performance.now() - netStart) / 10000;
    console.log(JSON.stringify({ design: design.name, joints: design.joints.length,
      muscles: design.muscles.length, stepMs: +(elapsed / 600).toFixed(4),
      rapierMs: +(physicsMs / 600).toFixed(4), obsMs: +obsMs.toFixed(4), networkMs: +netMs.toFixed(4) }));
  }
  const course = flatGroundEnv('Large authored course');
  course.obstacles = Array.from({ length: 100 }, (_, i) => ({
    id: `box-${i}`, kind: 'box' as const, x: 10 + i * 10, y: 0.5, w: 2, h: 1,
  }));
  course.terrain = { startX: -20, endX: 1100, amplitude: 1,
    samples: Array.from({ length: 512 }, (_, i) => (1 + Math.sin(i / 8)) / 2) };
  sim.setEnvironment(course); sim.loadDesign(SIMPLE_HOPPER);
  const courseStart = performance.now(); physicsMs = 0;
  for (let i = 0; i < 600; i++) sim.step(FIXED_DT);
  assert(buildObservations(sim.creature!).every(Number.isFinite));
  console.log(JSON.stringify({ design: 'Hopper / 100 obstacles / 512 terrain samples',
    stepMs: +((performance.now() - courseStart) / 600).toFixed(4), rapierMs: +(physicsMs / 600).toFixed(4) }));
  sim.setEnvironment(flatGroundEnv());
  const gravity = { ...sim.world!.gravity };
  for (const y of [0, 5, -100]) {
    sim.world!.gravity = { x: 0, y };
    sim.loadDesign(SIMPLE_HOPPER);
    for (let i = 0; i < 120; i++) sim.step(FIXED_DT);
    assert(buildObservations(sim.creature!).every(Number.isFinite), `gravity ${y}: finite observations`);
  }
  sim.world!.gravity = gravity;
  sim.loadDesign(SIMPLE_HOPPER);
  const bodies = sim.world!.bodies.len(), colliders = sim.world!.colliders.len();
  for (let i = 0; i < 30; i++) { sim.reset(); sim.step(FIXED_DT); }
  assert.equal(sim.world!.bodies.len(), bodies, 'reset must not leak bodies');
  assert.equal(sim.world!.colliders.len(), colliders, 'reset must not leak colliders');
  const champions: string[] = [];
  for (let run = 0; run < 3; run++) {
    let done = false;
    sim.startLiveEvolve({ design: cloneDesign(SIMPLE_HOPPER), seed: 77,
      populationSize: 8, batchSize: 4, maxGenerations: 2, episodeSeconds: 0.5,
      onFinished: (result) => { done = true; champions.push(JSON.stringify(result)); } });
    for (let i = 0; i < 400 && !done; i++) sim.step(FIXED_DT);
    assert(done && !sim.isEvolving, 'training must finish after restart');
  }
  assert.equal(champions[0], champions[1], 'seeded restarted run matches');
  assert.equal(champions[1], champions[2], 'second restarted run matches');
  console.log('reset counts stable; 3 seeded live training runs identical');
} finally {
  sim.world!.free();
}
