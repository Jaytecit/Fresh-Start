import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cloneDesign, slidingGuideRingIds, type CreatureDesign } from '../src/creature/types.ts';
import * as presets from '../src/creature/presets.ts';
import { duplicateSelection, mirrorDuplicateSelection } from '../src/editor/selectionOps.ts';
import { exportCreatureJson, importCreatureJson, exportEnvironmentJson, importEnvironmentJson,
  exportModelJson, importModelJson } from '../src/library/jsonIO.ts';
import { loadCreaturePackages, saveNewPackage, importCreaturePackage } from '../src/library/creaturePackages.ts';
import { loadSavedModels, renameSavedModel, saveModel, encodeWeights } from '../src/library/savedModels.ts';
import { loadEnvironmentPackages, saveNewEnvironmentPackage } from '../src/library/environmentPackages.ts';
import { flatGroundEnv } from '../src/env/types.ts';
import { makeShape } from '../src/brain/network.ts';
import { defaultGaKnobSet } from '../src/brain/trainingRecipes.ts';
import { inspectLibrary, resetUnreadableLibrary } from '../src/library/libraryStore.ts';
import { experimentFromModel, exportExperimentPackJson, importExperimentPack, exportRecipeJson, parseRecipeJson } from '../src/library/experimentPacks.ts';
import { exportDiscoSetupJson, parseDiscoSetupJson } from '../src/library/discoSetups.ts';

const design: CreatureDesign = {
  name: 'Guide assembly',
  joints: [{ id: 1, x: 0, y: 2 }, { id: 2, x: 2, y: 2 },
    { id: 3, x: 1, y: 2, isGuideRing: true }],
  bones: [{ id: 1, startJointId: 1, endJointId: 2, slidesThroughJointIds: [3] }],
  muscles: [],
};
const copy = cloneDesign(design);
copy.bones[0].slidesThroughJointIds!.push(999);
assert.deepEqual(design.bones[0].slidesThroughJointIds, [3], 'undo snapshot must own its bearings');
for (const result of [duplicateSelection(design, [1, 2, 3]),
  mirrorDuplicateSelection(design, [1, 2, 3])]) {
  assert.deepEqual(slidingGuideRingIds(result.design.bones[1]), [result.newJointIds[2]],
    'copied bearing must refer to the copied ring');
  assert.deepEqual(slidingGuideRingIds(result.design.bones[0]), [3]);
}
assert.deepEqual(slidingGuideRingIds(duplicateSelection(design, [1, 2]).design.bones[1]), [],
  'partial copy must not attach to the original bearing');
const legacy = cloneDesign(design);
delete legacy.bones[0].slidesThroughJointIds;
legacy.bones[0].slidesThroughJointId = 3;
assert.deepEqual(slidingGuideRingIds(duplicateSelection(legacy, [1, 2, 3]).design.bones[1]), [6]);

for (const candidate of Object.values(presets)) {
  if (!Array.isArray(candidate) && candidate && typeof candidate === 'object' && 'joints' in candidate) {
    assert.equal(importCreatureJson(exportCreatureJson(candidate as CreatureDesign)).ok, true,
      `existing fixture ${candidate.name} must round-trip`);
  }
}
const rocky = readFileSync(new URL('../src/library/bundled/Rocky_Balbobot.json', import.meta.url), 'utf8');
assert.equal(importCreatureJson(rocky).ok, true, 'existing saved body remains readable');
for (const mutate of [
  (d: CreatureDesign) => { d.joints.push({ ...d.joints[0] }); },
  (d: CreatureDesign) => { d.bones[0].endJointId = 999; },
  (d: CreatureDesign) => { d.joints[0].mass = -1; },
  (d: CreatureDesign) => { d.bones[0].slidesThroughJointIds = [999]; },
]) {
  const bad = cloneDesign(design); mutate(bad);
  assert.equal(importCreatureJson(JSON.stringify(bad)).ok, false);
}
assert.equal(importCreatureJson(JSON.stringify({ ...design, joints: [null] })).ok, false);
assert.equal(importCreatureJson(JSON.stringify(design).replace('"x":0', '"x":1e999')).ok, false);
assert.equal(importCreatureJson(JSON.stringify({ kind: 'freshstart-creature', version: 99, design })).ok, false);
const environmentJson = exportEnvironmentJson(flatGroundEnv());
assert.equal(importEnvironmentJson(environmentJson).ok, true);
assert.equal(importEnvironmentJson(environmentJson.replace('"version": 2', '"version": 99')).ok, false);
assert.equal(importEnvironmentJson(environmentJson.replace('"x": 0', '"x": 1e999')).ok, false);

const shape = makeShape(1);
const weights = new Float32Array(shape.weightCount);
const model = JSON.parse(exportModelJson({ name: 'Test', task: 'run', shape, weights,
  fitness: 0, design: presets.SIMPLE_HOPPER, environment: flatGroundEnv() }));
assert.equal(importModelJson(JSON.stringify(model)).ok, true);
assert.equal(importModelJson(JSON.stringify({ ...model, shape: { ...shape, hiddenCount: 1.5 } })).ok, false);
assert.equal(importModelJson(JSON.stringify({ ...model, shape: { ...shape, inputCount: -12 } })).ok, false);
assert.equal(importModelJson(JSON.stringify({ ...model, shape: { ...shape, outputCount: 2 } })).ok, false);
for (const value of [NaN, Infinity, -Infinity]) {
  weights[0] = value;
  assert.equal(importModelJson(JSON.stringify({ ...model, weightsB64: encodeWeights(weights) })).ok, false);
}

// Isolated storage: never reads or modifies the user's browser library.
const storage = new Map<string, string>();
let writes = 0;
let readFailures = 0;
let quotaFull = false;
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (key: string) => {
    if (readFailures > 0) { readFailures--; throw new Error('test storage unavailable'); }
    return storage.get(key) ?? null;
  },
  setItem: (key: string, value: string) => {
    if (quotaFull) throw new Error('test quota');
    writes++; storage.set(key, value);
  },
  removeItem: (key: string) => { writes++; storage.delete(key); },
}, configurable: true });
assert(saveNewPackage(design).ok); assert(saveNewPackage(design).ok);
weights.fill(0);
const opts = { name: 'Same name', task: 'run' as const, shape,
  genome: { weights, fitness: 0 }, design: presets.SIMPLE_HOPPER };
saveModel(opts); saveModel({ ...opts, task: 'jump' });
storage.set('freshstart_environment_packages_v1', 'legacy recovery bytes');
storage.set('freshstart_environment_packages_v2', JSON.stringify([
  { schemaVersion: 1, id: 'old' }, { schemaVersion: 99, id: 'future' },
]));
const before = writes;
assert.equal(loadCreaturePackages().length, 2);
assert.equal(loadSavedModels().length, 2);
assert.equal(loadEnvironmentPackages().length, 0);
assert.equal(writes, before, 'library reads must not write or delete');
assert(saveNewEnvironmentPackage(flatGroundEnv()).ok);
assert.equal(JSON.parse(storage.get('freshstart_environment_packages_v2')!).length, 3);
assert.equal(storage.get('freshstart_environment_packages_v1'), 'legacy recovery bytes');
assert.equal(importCreaturePackage(JSON.stringify({ schemaVersion: 99, design })).ok, false);
const modelKey = 'freshstart_saved_models_v1', bodyKey = 'freshstart_creature_packages_v1';
for (const original of ['{', '{"version":42,"records":[]}']) {
  storage.set(modelKey, original); storage.set(bodyKey, original);
  assert.equal(inspectLibrary(modelKey).state, 'unreadable');
  assert.throws(() => saveModel(opts), /unreadable/i);
  assert.equal(saveNewPackage(design).ok, false);
  assert.equal(storage.get(bodyKey), original); assert.equal(storage.get(modelKey), original);
  assert.throws(() => resetUnreadableLibrary(modelKey, 'older bytes'));
  resetUnreadableLibrary(modelKey, original);
  assert.equal(inspectLibrary(modelKey).state, 'missing');
}
saveModel(opts);
const existingBytes = storage.get(modelKey);
readFailures = 1;
assert.throws(() => saveModel(opts), /unavailable/i);
assert.equal(storage.get(modelKey), existingBytes);
quotaFull = true;
assert.throws(() => saveModel(opts), /could not be saved/i);
assert.equal(storage.get(modelKey), existingBytes);
quotaFull = false;
const existing = loadSavedModels()[0], challenger = saveModel({ ...opts, name: 'Challenger' });
const beforeRename = storage.get(modelKey);
quotaFull = true;
assert.throws(() => renameSavedModel(challenger.id, existing.name, existing.id), /could not be saved/i);
assert.equal(storage.get(modelKey), beforeRename);
quotaFull = false;
renameSavedModel(challenger.id, existing.name, existing.id);
assert.deepEqual(loadSavedModels().map(m => m.id), [challenger.id]);

const pipitRaw = readFileSync(new URL('../public/experiments/pipit.json', import.meta.url), 'utf8');
const pipit = importModelJson(pipitRaw);
assert(pipit.ok);
const knobs = { ...defaultGaKnobSet(), phaseClockHz: 1.6 };
const recipe = { kind: 'training_recipe' as const, version: 3 as const, name: 'Portable settings', createdAt: 1, knobs };
assert.deepEqual(parseRecipeJson(exportRecipeJson(recipe)), recipe);
assert.throws(() => parseRecipeJson(JSON.stringify({ ...recipe, knobs: { ...knobs, populationSize: -5 } })));
const pack = experimentFromModel(pipit.value.name, knobs, pipitRaw);
const result = importExperimentPack(exportExperimentPackJson(pack));
assert.deepEqual(result.model, pipit.value);
const v2 = importExperimentPack(JSON.stringify({ ...pack, version: 2 }));
assert.deepEqual(v2.pack.environment, pipit.value.environment);
const v1 = importExperimentPack(JSON.stringify({ ...pack, version: 1 }));
assert.equal(v1.pack.environment, undefined); assert.match(v1.warning, /older world scale/i);
assert.throws(() => importExperimentPack(JSON.stringify({ ...pack, goalId: 'other' })));
assert.throws(() => importExperimentPack(JSON.stringify({ ...pack, brain: { ...pack.brain, weights: [] } })));
const dance = parseDiscoSetupJson(JSON.stringify({ kind: 'disco_setup', version: 1, id: 'set-1',
  name: 'Two dancers', createdAt: 1, slots: [{ label: 'Pipit', design: pipit.value.design }, null, { label: 'Hopper', design: presets.SIMPLE_HOPPER }] }));
assert.deepEqual(parseDiscoSetupJson(exportDiscoSetupJson(dance)), dance);
assert.throws(() => parseDiscoSetupJson(JSON.stringify({ ...dance, slots: [{ design: {} }] })));
assert.throws(() => parseDiscoSetupJson(JSON.stringify({ ...dance, routing: { low: { kind: 'other' } } })));
console.log('smoke-sandbox-audit OK: clone/mirror, storage recovery, recipe, experiment and Disco file round trips');
