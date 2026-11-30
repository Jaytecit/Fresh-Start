import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';
import { importExperimentPack, parseRecipeJson } from '../src/library/experimentPacks.ts';

const cache = await mkdtemp(join(tmpdir(), 'solemn-training-files-'));
const server = await createServer({ cacheDir: cache, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, logLevel: 'error' });
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const click = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click();
const tab = (p: Page, name: string) => p.getByRole('tab', { name, exact: true }).first().click();
async function download(p: Page, name: string, answer?: string) {
  if (answer !== undefined) p.once('dialog', dialog => dialog.accept(answer));
  const pending = p.waitForEvent('download');
  await click(p, name);
  return readFile((await (await pending).path())!, 'utf8');
}
async function upload(p: Page, button: string, raw: string) {
  const opening = p.waitForEvent('filechooser');
  await click(p, button);
  await (await opening).setFiles({ name: 'player-file.json', mimeType: 'application/json', buffer: Buffer.from(raw) });
}
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  const origin = 'http://127.0.0.1:' + (server.httpServer!.address() as AddressInfo).port;
  const source = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await source.goto(origin + '/?workshop=pipit');
  await source.getByRole('button', { name: 'Play best', exact: true }).waitFor();
  await click(source, 'Inspector');
  await click(source, 'Quick look');
  const recipe = await download(source, 'Save recipe', 'Travel recipe');
  const experiment = await download(source, 'Export experiment pack', 'Travel experiment');
  const original = importExperimentPack(experiment);
  assert(original.model); assert.equal(original.model.design.name, 'Pipit');
  assert.equal(parseRecipeJson(recipe).knobs.recipeId, 'quick_look');
  await source.close();

  const fresh = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await fresh.goto(origin);
  await tab(fresh, 'Train'); await click(fresh, 'Inspector');
  await upload(fresh, 'Import recipe', recipe);
  await fresh.getByRole('button', { name: 'Try: Travel recipe' }).waitFor();
  assert.match(await fresh.getByRole('button', { name: 'Quick look', exact: true }).getAttribute('class') ?? '', /active/);
  const againRecipe = parseRecipeJson(await download(fresh, 'Save recipe', 'Exported recipe'));
  assert.deepEqual(againRecipe.knobs, parseRecipeJson(recipe).knobs);
  await upload(fresh, 'Import experiment pack', experiment);
  await fresh.getByText('Opened experiment “Travel experiment”.', { exact: true }).first().waitFor();
  const againPack = importExperimentPack(await download(fresh, 'Export experiment pack', 'Travel experiment'));
  assert.deepEqual(againPack.model, original.model);
  assert.deepEqual(againPack.pack.knobs, original.pack.knobs);
  await fresh.close();
  console.log(`Train inspector: recipe controls and re-export matched in a fresh profile; experiment restored ${original.model.design.name}, ${original.model.weights.length} weights and ${original.model.environment?.obstacles.length} obstacles.`);

  const recovery = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const modelKey = 'freshstart_saved_models_v1', bodyKey = 'solemn.draft.body.v1';
  const badModel = '{ "future": 42, "original": "Keep these bytes" }\n';
  const badDraft = '{ an unreadable draft\n';
  await recovery.addInitScript(({ modelKey, bodyKey, badModel, badDraft }) => {
    if (sessionStorage.getItem('fixtures-loaded')) return;
    sessionStorage.setItem('fixtures-loaded', '1');
    localStorage.setItem(modelKey, badModel); localStorage.setItem(bodyKey, badDraft);
  }, { modelKey, bodyKey, badModel, badDraft });
  await recovery.goto(origin + '/?workshop=pipit');
  await recovery.getByRole('button', { name: 'Play best', exact: true }).waitFor();
  await click(recovery, 'Dismiss');
  await click(recovery, 'Save trained');
  assert.equal(await recovery.evaluate(key => localStorage.getItem(key), modelKey), badModel);
  await click(recovery, 'Open Library recovery');
  assert.equal(await download(recovery, 'Download original Trained creatures and brains data'), badModel);
  assert.equal(await download(recovery, 'Download original body draft data'), badDraft);
  recovery.once('dialog', dialog => dialog.dismiss());
  await click(recovery, 'Reset Trained creatures and brains');
  assert.equal(await recovery.evaluate(key => localStorage.getItem(key), modelKey), badModel);
  recovery.once('dialog', dialog => dialog.accept());
  await click(recovery, 'Reset Trained creatures and brains');
  await click(recovery, 'Check storage again');
  assert.equal(await recovery.evaluate(key => localStorage.getItem(key), modelKey), null);
  // A failed replacement must keep *both* the stored bytes and the working draft.
  await recovery.evaluate(key => {
    const original = Storage.prototype.setItem;
    (window as Window & { restoreWrites: () => void }).restoreWrites = () => { Storage.prototype.setItem = original; };
    Storage.prototype.setItem = function(k, v) {
      if (k === key) throw new DOMException('Full', 'QuotaExceededError');
      original.call(this, k, v);
    };
  }, bodyKey);
  recovery.once('dialog', dialog => dialog.accept());
  await click(recovery, 'Retry saving body draft');
  await recovery.getByText(/body draft could not be saved\. Your backup is still available/).waitFor();
  assert.equal(await download(recovery, 'Download original body draft data'), badDraft);
  await recovery.evaluate(() => (window as Window & { restoreWrites: () => void }).restoreWrites());
  recovery.once('dialog', dialog => dialog.accept());
  await click(recovery, 'Retry saving body draft');
  await recovery.getByText('Current body draft saved.', { exact: true }).waitFor();
  assert.equal(await recovery.evaluate(key => JSON.parse(localStorage.getItem(key)!).design.name, bodyKey), 'Pipit');
  await tab(recovery, 'Train'); await click(recovery, 'Save trained');
  assert.equal(await recovery.evaluate(key => JSON.parse(localStorage.getItem(key)!).length, modelKey), 1);
  await recovery.goto(origin); await tab(recovery, 'Library');
  assert.equal(await recovery.getByRole('heading', { name: 'Library recovery' }).count(), 0);
  const restored = await recovery.evaluate(({ bodyKey, modelKey }) => {
    const body = JSON.parse(localStorage.getItem(bodyKey)!), saved = JSON.parse(localStorage.getItem(modelKey)!)[0];
    return { name: body.design.name, draftWeights: body.brain.genome.weights.float32, savedWeights: saved.weightsB64 };
  }, { bodyKey, modelKey });
  assert.equal(restored.name, 'Pipit');
  const expectedWeights = Buffer.from(original.model.weights.buffer, original.model.weights.byteOffset, original.model.weights.byteLength).toString('base64');
  assert.equal(restored.draftWeights, expectedWeights);
  assert.equal(restored.savedWeights, expectedWeights);
  console.log('Library: exact raw backups, cancelled reset, confirmed reset and normal Save trained retry; draft original survived a quota failure, then its working brain and body recovered through reload.');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { force: true, recursive: true });
}
