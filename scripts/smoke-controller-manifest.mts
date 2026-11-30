import assert from 'node:assert/strict';
import { adaptEliteToDesign } from '../src/brain/adaptElite.ts';
import { compileControllerManifest } from '../src/brain/controllerManifest.ts';
import { makeShape } from '../src/brain/network.ts';
import { exportModelJson, importModelJson } from '../src/library/jsonIO.ts';
import { loadSavedModels, saveModel } from '../src/library/savedModels.ts';
import type { CreatureDesign } from '../src/creature/types.ts';
import { flatGroundEnv } from '../src/env/types.ts';

const body = (muscleIds: number[], wheelIds: number[] = [], groups: Record<number, number> = {}): CreatureDesign => ({
  name: 'Manifest fixture',
  joints: [
    { id: 100, x: 0, y: 0 }, { id: 101, x: 1, y: 0 }, { id: 102, x: 2, y: 0 },
    ...wheelIds.map((id, i) => ({ id, x: i, y: 1, isWheel: true as const })),
  ],
  bones: [
    { id: 200, startJointId: 100, endJointId: 101 },
    { id: 201, startJointId: 101, endJointId: 102 },
  ],
  muscles: muscleIds.map((id) => ({ id, startBoneId: 200, endBoneId: 201, ...(groups[id] ? { driveGroup: groups[id] } : {}) })),
});

function shapeFor(design: CreatureDesign, inputs = 12) {
  const outputs = compileControllerManifest(design, { task: 'run', inputCount: inputs, outputCount: 99, includeWheels: true })
    .outputs.filter((c) => c.componentKind !== 'padding').length;
  return makeShape(Math.max(outputs, 1), inputs);
}

function distinctiveWeights(shape: ReturnType<typeof makeShape>): Float32Array {
  const weights = new Float32Array(shape.weightCount);
  for (let i = 0; i < weights.length; i++) weights[i] = i + 0.25;
  return weights;
}

function outputRow(shape: ReturnType<typeof makeShape>, weights: Float32Array, output: number): number[] {
  const start = shape.hiddenCount * shape.inputCount + shape.hiddenCount + output * shape.hiddenCount;
  const biasStart = shape.hiddenCount * shape.inputCount + shape.hiddenCount + shape.outputCount * shape.hiddenCount;
  return [...weights.slice(start, start + shape.hiddenCount), weights[biasStart + output]!];
}

function adapt(from: CreatureDesign, to: CreatureDesign, inputs = 12) {
  const shape = shapeFor(from, inputs);
  const weights = distinctiveWeights(shape);
  const manifest = compileControllerManifest(from, { task: 'run', inputCount: inputs, outputCount: shape.outputCount, includeWheels: true });
  const result = adaptEliteToDesign({ shape, genome: { weights, fitness: 7 }, controllerManifest: manifest }, to, { task: 'run', raycast: inputs > 12 });
  assert.ok(result);
  return { shape, weights, result };
}

// Inserting a muscle before wheel outputs must move, not overwrite, wheel rows.
{
  const from = body([10, 11], [20, 21]);
  const to = body([12, 10, 11], [20, 21]);
  const { shape, weights, result } = adapt(from, to);
  assert.deepEqual(outputRow(result.shape, result.genome.weights, 3), outputRow(shape, weights, 2));
  assert.deepEqual(outputRow(result.shape, result.genome.weights, 4), outputRow(shape, weights, 3));
}

// Reordering arrays preserves each component's learned row by identity.
{
  const from = body([10, 11], [20, 21]);
  const to = body([11, 10], [21, 20]);
  const { shape, weights, result } = adapt(from, to);
  assert.deepEqual(outputRow(result.shape, result.genome.weights, 0), outputRow(shape, weights, 1));
  assert.deepEqual(outputRow(result.shape, result.genome.weights, 2), outputRow(shape, weights, 3));
}

// Same-size replacement, group merge/split, and motor->free are explicit additions/removals.
{
  const replacement = adapt(body([10, 11]), body([11, 12]));
  assert.deepEqual(outputRow(replacement.result.shape, replacement.result.genome.weights, 0), outputRow(replacement.shape, replacement.weights, 1));
  assert.ok(replacement.result.transferReport?.addedOutputs.includes('muscle:12:drive'));
  const grouped = adapt(body([10, 11]), body([10, 11], [], { 10: 5, 11: 5 }));
  assert.deepEqual(grouped.result.transferReport?.removedOutputs.sort(), ['muscle:10:drive', 'muscle:11:drive']);
  const free = body([10], [20]); free.joints.find((j) => j.id === 20)!.wheelDrive = 'free';
  assert.ok(adapt(body([10], [20]), free).result.transferReport?.removedOutputs.includes('wheel:20:torque'));
}

// Legacy physical rays transfer by semantic key into the expanded 32-input pack.
{
  const from = body([10]);
  const sourceShape = shapeFor(from, 17);
  const weights = distinctiveWeights(sourceShape);
  const manifest = compileControllerManifest(from, { task: 'run', inputCount: 17, outputCount: 1, includeWheels: true });
  const result = adaptEliteToDesign({ shape: sourceShape, genome: { weights, fitness: 1 }, controllerManifest: manifest }, from, { task: 'run', raycast: true });
  assert.ok(result);
  for (let h = 0; h < sourceShape.hiddenCount; h++) {
    for (let i = 0; i < 17; i++) assert.equal(result.genome.weights[h * 32 + i], weights[h * 17 + i]);
  }
}

// v2 exports bind body/shape/manifest; v1 remains readable and tampering is rejected.
{
  const design = body([10], [20]);
  const shape = shapeFor(design);
  const weights = distinctiveWeights(shape);
  const environment = flatGroundEnv('Replay fixture');
  const json = exportModelJson({ name: 'fixture', task: 'run', shape, weights, fitness: 1, design, environment });
  const parsed = JSON.parse(json);
  assert.equal(parsed.version, 3);
  const imported = importModelJson(json);
  assert.equal(imported.ok, true);
  assert.equal(imported.ok && imported.value.environment?.name, 'Replay fixture');
  assert.deepEqual(parsed.replayVersions, { environment: 2, physics: 2, reward: 2 });
  const futurePhysics = structuredClone(parsed);
  futurePhysics.replayVersions.physics = 99;
  assert.equal(importModelJson(JSON.stringify(futurePhysics)).ok, false);
  const v2 = structuredClone(parsed);
  v2.version = 2;
  delete v2.environment;
  delete v2.replayVersions;
  assert.equal(importModelJson(JSON.stringify(v2)).ok, true);
  parsed.controllerManifest.outputs[0].key = 'muscle:999:drive';
  assert.equal(importModelJson(JSON.stringify(parsed)).ok, false);
  delete parsed.controllerManifest;
  delete parsed.environment;
  delete parsed.replayVersions;
  parsed.version = 1;
  assert.equal(importModelJson(JSON.stringify(parsed)).ok, true);
}

// A structural elite saves its effective topology and semantic binding locally.
{
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  }, configurable: true });
  const authored = body([10]);
  const evolved = body([10, 12], [20]); evolved.name = 'Evolved effective body';
  const shape = shapeFor(evolved);
  saveModel({ name: 'structural', task: 'run', shape, genome: { weights: distinctiveWeights(shape), fitness: 2, topology: evolved }, design: authored, environment: flatGroundEnv('Saved replay') });
  const saved = loadSavedModels()[0]!;
  assert.equal(saved.trainedDesign?.name, 'Evolved effective body');
  assert.deepEqual(saved.controllerManifest?.outputs.map((c) => c.key), ['muscle:10:drive', 'muscle:12:drive', 'wheel:20:torque']);
  assert.equal(saved.environment?.name, 'Saved replay');
  assert.deepEqual(saved.replayVersions, { environment: 2, physics: 2, reward: 2 });
}

console.log('smoke-controller-manifest: ok');
