/**
 * C6/C7 — Share payload validation, local store, and catalog gallery.
 * Run: npm run smoke:share
 */
import strictAssert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { validateShareBody, summarizeShareModel } from '../api/_lib/validateShare.ts';
import { renderSharePageHtml, SHARE_PAGE_CSP } from '../api/_lib/sharePageHtml.ts';
import { tmpdir } from 'node:os';
import { publishShare } from '../api/_lib/publish.ts';
import { latestCatalogEntries, parseSharePostBody, type CatalogEntry } from '../api/_lib/catalog.ts';
import { join } from 'node:path';
import { createRng, makeShape, randomWeights } from '../src/brain/network.ts';
import { SIMPLE_HOPPER } from '../src/creature/presets.ts';
import { cloneDesign } from '../src/creature/types.ts';
import { flatGroundEnv } from '../src/env/types.ts';
import {
  galleryEntryFromShareSummary,
  listCatalogFs,
  readCatalogFs,
  writeCatalogFs,
} from '../src/library/catalogStoreFs.ts';
import {
  exportModelJson,
  importModelJson,
} from '../src/library/jsonIO.ts';
import { createShareId, isValidShareId } from '../src/library/shareIds.ts';
import {
  readShareFs,
  writeShareFs,
} from '../src/library/shareStoreFs.ts';
import {
  validateSharePayload,
} from '../src/library/shareValidate.ts';

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

function buildSampleModelJson(): string {
  const design = cloneDesign(SIMPLE_HOPPER);
  const shape = makeShape(design.muscles.length);
  const weights = randomWeights(shape, createRng(42));
  return exportModelJson({
    name: 'TriangleWalkerT · 2.5 Hz',
    task: 'run',
    shape,
    weights,
    fitness: 12.34,
    design,
    environment: flatGroundEnv(),
    phaseClockHz: 2.5,
  });
}

function testSerializeUnchanged(): void {
  const json = buildSampleModelJson();
  const again = buildSampleModelJson();
  assert(json === again, 'exportModelJson must be deterministic for fixed seed');
  const validated = validateSharePayload(json);
  assert(validated.ok, 'valid export must pass share validation');
  if (!validated.ok) return;
  const reimported = importModelJson(validated.raw);
  assert(reimported.ok, 'validated share raw must import');
  if (!reimported.ok) return;
  const original = importModelJson(json);
  assert(original.ok, 'original export must import');
  if (!original.ok) return;
  assert(original.value.name === reimported.value.name, 'name preserved');
  assert(original.value.task === reimported.value.task, 'task preserved');
  assert(
    original.value.fitness === reimported.value.fitness,
    'fitness preserved',
  );
  assert(
    original.value.phaseClockHz === 2.5 &&
      reimported.value.phaseClockHz === 2.5,
    'phaseClockHz preserved through share validate',
  );
  assert(
    original.value.shape.weightCount === reimported.value.shape.weightCount,
    'shape preserved',
  );
  assert(
    original.value.weights.length === reimported.value.weights.length,
    'weights length preserved',
  );
  for (let i = 0; i < original.value.weights.length; i++) {
    assert(
      original.value.weights[i] === reimported.value.weights[i],
      `weight[${i}] mismatch`,
    );
  }
  assert(
    original.value.design.joints.length ===
      reimported.value.design.joints.length,
    'joints preserved',
  );
  console.log('serialize / validate round-trip OK');
}

function testRejectInvalid(): void {
  const badKind = validateSharePayload(
    JSON.stringify({ kind: 'nope', version: 1 }),
  );
  assert(!badKind.ok && badKind.code === 'invalid_model', 'reject bad kind');

  const badVersion = validateSharePayload(
    JSON.stringify({
      kind: 'freshstart-model',
      version: 99,
      name: 'X',
      task: 'run',
      shape: { inputCount: 1, hiddenCount: 1, outputCount: 1, weightCount: 1 },
      weightsB64: 'AA==',
      fitness: 0,
      design: cloneDesign(SIMPLE_HOPPER),
    }),
  );
  assert(
    !badVersion.ok && badVersion.code === 'unsupported_version',
    'reject unsupported version',
  );

  const huge = 'x'.repeat(300 * 1024);
  const tooLarge = validateSharePayload(huge);
  assert(!tooLarge.ok && tooLarge.code === 'too_large', 'reject oversized');

  const corrupt = validateSharePayload('{not json');
  assert(!corrupt.ok && corrupt.code === 'invalid_json', 'reject corrupt JSON');

  console.log('invalid payload rejection OK');
}

async function testFsStoreRoundTrip(): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'solemn-share-'));
  try {
    const id = createShareId();
    assert(isValidShareId(id), 'share id format');
    const json = buildSampleModelJson();
    const validated = validateSharePayload(json);
    assert(validated.ok, 'sample must validate');
    if (!validated.ok) return;
    await writeShareFs(dir, id, validated.raw);
    const loaded = await readShareFs(dir, id);
    assert(loaded !== null, 'stored share must load');
    const missing = await readShareFs(dir, createShareId());
    assert(missing === null, 'missing id returns null');
    const again = validateSharePayload(loaded!);
    assert(again.ok, 'loaded share must validate');
    if (!again.ok) return;
    const imported = importModelJson(again.raw);
    assert(imported.ok, 'loaded share must import via canonical importer');
    // Cross-browser invariant: storage is filesystem/Blob, not localStorage.
    assert(
      !again.raw.includes('freshstart_saved_models'),
      'share payload must not embed localStorage keys',
    );
    console.log('filesystem store round-trip OK');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function testIdUtility(): void {
  const a = createShareId();
  const b = createShareId();
  assert(a !== b, 'ids must not collide trivially');
  assert(!isValidShareId('1'), 'reject sequential short ids');
  assert(!isValidShareId('../etc'), 'reject path-like ids');
  console.log('share id utility OK');
}

async function testCatalogOptIn(): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'solemn-catalog-'));
  const shareDir = join(root, 'shares');
  const catalogDir = join(root, 'catalog');
  try {
    const json = buildSampleModelJson();
    const validated = validateSharePayload(json);
    assert(validated.ok, 'sample must validate');
    if (!validated.ok) return;

    const unlistedId = createShareId();
    await writeShareFs(shareDir, unlistedId, validated.raw);
    let gallery = await listCatalogFs(catalogDir);
    assert(gallery.length === 0, 'unlisted share must not appear in gallery');

    const listedId = createShareId();
    await writeShareFs(shareDir, listedId, validated.raw);
    const m = validated.model;
    const entry = galleryEntryFromShareSummary(listedId, {
      name: m.name,
      task: m.task,
      fitness: m.fitness,
      joints: m.design.joints.length,
      bones: m.design.bones.length,
      muscles: m.design.muscles.length,
      inputCount: m.shape.inputCount,
      hiddenCount: m.shape.hiddenCount,
      outputCount: m.shape.outputCount,
      version: m.version,
    });
    await writeCatalogFs(catalogDir, entry);

    const loaded = await readCatalogFs(catalogDir, listedId);
    assert(loaded !== null, 'catalog entry must load');
    assert(loaded!.id === listedId, 'catalog id matches');
    assert(!('weightsB64' in (loaded as object)), 'catalog has no weights');

    gallery = await listCatalogFs(catalogDir);
    assert(gallery.length === 1, 'gallery returns only listed entries');
    assert(gallery[0]!.id === listedId, 'gallery entry id matches');

    const shareRaw = await readShareFs(shareDir, listedId);
    assert(shareRaw !== null, 'full share still loads');
    const imported = importModelJson(shareRaw!);
    assert(imported.ok, 'listed share still imports via canonical path');

    console.log('catalog opt-in / gallery OK');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function testPublicShareContract(): Promise<void> {
  const pipit = JSON.parse(await readFile(new URL('../public/experiments/pipit.json', import.meta.url), 'utf8'));
  for (const version of [1, 2, 3]) {
    const file = structuredClone(pipit);
    file.version = version;
    if (version < 3) { delete file.environment; delete file.replayVersions; }
    if (version < 2) delete file.controllerManifest;
    const raw = JSON.stringify(file);
    const local = validateSharePayload(raw);
    const hosted = validateShareBody(raw);
    assert(local.ok && hosted.ok, `v${version} must be readable by both services`);
    if (!local.ok || !hosted.ok) continue;
    assert(local.raw === hosted.raw, 'local and hosted canonical JSON must match');
    const before = importModelJson(raw), after = importModelJson(hosted.raw);
    strictAssert.ok(before.ok && after.ok);
    strictAssert.deepEqual(after.value, before.value);
    strictAssert.equal(after.value.phaseClockHz, 1.6);
  }

  for (const task of ['boxing', 'jousting', 'dance'] as const) {
    const shape = makeShape(SIMPLE_HOPPER.muscles.length, task === 'boxing' ? 24 : task === 'jousting' ? 26 : 20);
    const file = exportModelJson({
      name: 'R&D <blue> "sample"', task, shape, weights: new Float32Array(shape.weightCount),
      fitness: 2, design: SIMPLE_HOPPER, environment: flatGroundEnv(),
      ...(task === 'boxing' ? { boxingMeta: { divisionId: 'upright', ruleVersion: 1, obsPackVersion: 3, brainHz: 30 } as const } : {}),
      ...(task === 'jousting' ? { joustingMeta: { divisionId: 'mounted', ruleVersion: 1, obsPackVersion: 2, brainHz: 30 } as const } : {}),
      ...(task === 'dance' ? { danceMeta: { stage: 'refine', obsPackVersion: 1 } as const } : {}),
    });
    const result = validateShareBody(file);
    strictAssert.ok(result.ok);
    const before = importModelJson(file), after = importModelJson(result.raw);
    strictAssert.ok(before.ok && after.ok);
    strictAssert.deepEqual(after.value, before.value);
    const html = renderSharePageHtml({ origin: 'https://example.test', id: 'publicExample',
      state: { kind: 'ok', summary: summarizeShareModel('publicExample', result.model) } });
    strictAssert.ok(html.includes('R&amp;D &lt;blue&gt; &quot;sample&quot;'));
    strictAssert.deepEqual(html.match(/<script\b[^>]*>[\s\S]*?<\/script>/g),
      ['<script type="module" src="/share-preview.js"></script>']);
    strictAssert.ok(html.includes('href="/api/share/publicExample" download='));
    strictAssert.ok(SHARE_PAGE_CSP.includes("script-src 'self';"));
  }
  console.log('public preview, v1/v2/v3 hosted codec and specialist metadata OK');
}

async function testPublicationRetry(): Promise<void> {
  const validated = validateShareBody(buildSampleModelJson());
  strictAssert.ok(validated.ok);
  const files = new Map<string, string>();
  let catalogOnline = false;
  const entries = new Map<string, CatalogEntry>();
  const store = {
    saveModel: async (id: string, raw: string) => { files.set(id, raw); },
    listModel: async (entry: CatalogEntry) => {
      if (!catalogOnline) throw Error('listing temporarily unavailable');
      if (!entries.has(entry.id)) entries.set(entry.id, entry);
    },
  };
  const partial = await publishShare(validated, { listPublic: true }, store);
  strictAssert.equal(partial.listed, false);
  strictAssert.equal(partial.listingPending, true);
  strictAssert.equal(files.get(partial.id), validated.raw);
  catalogOnline = true;
  const retry = parseSharePostBody(JSON.stringify({ model: validated.model, listPublic: true, publicationKey: partial.publicationKey }));
  strictAssert.ok(retry);
  const done = await publishShare(validated, retry, store);
  strictAssert.equal(done.id, partial.id); strictAssert.equal(done.listed, true);
  await publishShare(validated, retry, store);
  strictAssert.equal(files.size, 1); strictAssert.equal(entries.size, 1);
  const unlisted = await publishShare(validated, { publicationKey: done.publicationKey, listPublic: false }, store);
  strictAssert.notEqual(unlisted.id, done.id); strictAssert.equal(unlisted.listed, false);
  const first = entries.get(done.id)!;
  const records = [3, 10, 4, 9, 22, 7].map((listedAt, i) => ({ ...first, id: `testpage${i}`, listedAt }));
  const top = await latestCatalogEntries(3,
    async (cursor = '0') => {
      const index = Number(cursor);
      return { blobs: [index, index + 1].map(n => ({ url: String(n) })), hasMore: index < 4, cursor: String(index + 2) };
    }, async url => records[Number(url)]!);
  strictAssert.deepEqual(top.map(entry => entry.listedAt), [22, 10, 9]);
  console.log('partial publication, same-link retry and multi-page gallery OK');
}

async function main(): Promise<void> {
  await testPublicationRetry();
  await testPublicShareContract();
  testIdUtility();
  testSerializeUnchanged();
  testRejectInvalid();
  await testFsStoreRoundTrip();
  await testCatalogOptIn();
  console.log('smoke:share passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
