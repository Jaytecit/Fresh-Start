/** Run npm run smoke:mobile-webkit after installing Playwright's WebKit browser. */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { devices, webkit, type Page } from 'playwright-core';
import { createServer } from 'vite';
import type { BodyDraft, CourseDraft } from '../src/library/workspaceDraft.ts';

const cache = await mkdtemp(join(tmpdir(), 'solemn-mobile-webkit-'));
const server = await createServer({ cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const evidence = process.env.MOBILE_WEBKIT_EVIDENCE;
const errors: string[] = [];
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const tab = (p: Page, name: string) => p.getByRole('tab', { name, exact: true });
const tap = (p: Page, name: string) => button(p, name).tap();
const bodyDraft = (p: Page): Promise<BodyDraft> => p.evaluate(() => JSON.parse(localStorage.getItem('solemn.draft.body.v1')!));
const courseDraft = (p: Page): Promise<CourseDraft> => p.evaluate(() => JSON.parse(localStorage.getItem('solemn.draft.course.v1')!));
const screenshot = async (p: Page, name: string) => {
  if (evidence) await p.screenshot({path: join(evidence, name + '.png'), scale: 'css'});
};
type Point = { x: number; y: number };
async function canvasPoint(p: Page, label: string, across: number, down: number): Promise<Point> {
  const box = await p.getByLabel(label, { exact: true }).boundingBox();
  assert(box && box.width > 0 && box.height > 0, label + ' has drawing space');
  return {x: Math.round(box.x + box.width * across), y: Math.round(box.y + box.height * down)};
}
function between(a: Point, b: Point, fraction = 0.5): Point {
  return {x: Math.round(a.x + (b.x - a.x) * fraction), y: Math.round(a.y + (b.y - a.y) * fraction)};
}
async function drag(page: Page, from: Point, to: Point, release = to) {
  // Playwright exposes tap() publicly. Its bundled WebKit inspector also supports trusted touch moves.
  type TouchSession = { send(method: string, params: {type: string; touchPoints: (Point & {id: number})[]}): Promise<void> };
  const client = page as Page & { _connection: { toImpl(p: Page): { delegate: { _pageProxySession: TouchSession } } } };
  const session = client._connection.toImpl(page).delegate._pageProxySession;
  const touch = (type: string, point: Point) => session.send('Input.dispatchTouchEvent', {type, touchPoints: [{...point, id: 1}]});
  await touch('touchStart', from);
  for (let i = 1; i <= 4; i++) await touch('touchMove', between(from, to, i / 4));
  await touch('touchEnd', release);
}
async function fitsViewport(p: Page, action: string) {
  const bounds = await p.evaluate(() => ({
    width: innerWidth, height: innerHeight,
    documentWidth: document.documentElement.scrollWidth, documentHeight: document.documentElement.scrollHeight,
    sheetsFit: [...document.querySelectorAll('dialog[open] .studio-sheet-content')].every(el => el.scrollWidth <= el.clientWidth),
  }));
  assert.equal(bounds.documentWidth, bounds.width, action + ' caused horizontal overflow');
  assert.equal(bounds.documentHeight, bounds.height, action + ' caused vertical overflow');
  assert(bounds.sheetsFit, action + ' requires sideways scrolling in a sheet');
}
async function build(p: Page) {
  await tap(p, 'Draw a body');
  const label = 'Body editor';
  const a = await canvasPoint(p, label, .25, .58), b = await canvasPoint(p, label, .5, .38), c = await canvasPoint(p, label, .75, .58);
  for (const point of [a, b, c]) await p.touchscreen.tap(point.x, point.y);
  await tap(p, 'bone'); await fitsViewport(p, 'Tapping Bone');
  const boneTool = p.getByRole('group', {name: 'Bone tool', exact: true});
  const solid = boneTool.getByRole('checkbox', {name: 'Solid strut', exact: true});
  const ring = boneTool.getByRole('checkbox', {name: 'Guide ring', exact: true});
  await solid.check();
  await ring.check();
  assert.equal(await solid.isChecked(), false, 'Guide ring switches off Solid strut');
  await ring.uncheck();
  const origin = {x: 0, y: 0};
  await drag(p, a, b, {x: 35, y: 70});
  await drag(p, a, origin);
  assert.equal((await bodyDraft(p)).design.bones.length, 0, 'Releasing outside the editor does not join the bones');
  await drag(p, a, b, origin);
  assert.equal((await bodyDraft(p)).design.bones.length, 1, 'A coordinate-less release preserves the interior bone endpoint');
  await drag(p, b, c);
  await tap(p, 'muscle'); await drag(p, between(a, b), between(b, c));
  const complete = await bodyDraft(p);
  assert.deepEqual([complete.design.joints.length, complete.design.bones.length, complete.design.muscles.length], [3, 2, 1]);
  await tap(p, 'select'); await drag(p, b, {x: b.x + 24, y: b.y - 48});
  assert.notDeepEqual((await bodyDraft(p)).design.joints[1], complete.design.joints[1]);
  await tap(p, 'Undo'); assert.deepEqual(await bodyDraft(p), complete);
  await p.touchscreen.tap(a.x, a.y);
  const joint = p.getByRole('group', {name: /^Joint \d+$/});
  const foot = joint.getByRole('checkbox', {name: 'Mark as foot', exact: true});
  await foot.check(); assert.equal((await bodyDraft(p)).design.joints[0].isFoot, true);
  await fitsViewport(p, 'Joint controls');
  await screenshot(p, 'build-joint');
  await tap(p, 'Undo'); assert.deepEqual(await bodyDraft(p), complete);
  const midpoint = between(a, b);
  await p.touchscreen.tap(midpoint.x, midpoint.y);
  const bone = p.getByRole('group', {name: /^Bone \d+$/});
  await bone.getByRole('slider', {name: /^Aero/}).press('ArrowRight');
  await bone.getByRole('combobox', {name: 'Part', exact: true}).selectOption('wing');
  assert.equal((await bodyDraft(p)).design.bones[0].aeroType, 'wing');
  await fitsViewport(p, 'Bone controls');
  await screenshot(p, 'build-bone');
  await tap(p, 'Undo');
  await tap(p, 'Undo');
  assert.deepEqual(await bodyDraft(p), complete);
  await p.reload(); await p.getByLabel(label, {exact: true}).waitFor(); assert.deepEqual(await bodyDraft(p), complete);
  await screenshot(p, 'build');
  await tap(p, 'Inspector'); await fitsViewport(p, 'Build inspector'); await tap(p, 'Close');
}
async function train(p: Page) {
  await tab(p, 'Train').tap(); await fitsViewport(p, 'Tapping Train'); await tap(p, 'Try Pipit');
  await tap(p, 'Inspector'); await fitsViewport(p, 'Train inspector');
  await tap(p, 'Quick look'); await tap(p, 'Close');
  const controls = p.getByRole('group', {name: 'Training controls', exact: true});
  const watch = controls.getByRole('combobox', {name: 'Watch speed', exact: true});
  const speed = controls.getByRole('combobox', {name: 'Train speed', exact: true});
  await watch.selectOption('2');
  assert.equal(await watch.inputValue(), '2');
  await speed.selectOption('0');
  assert.equal(await speed.inputValue(), '0');
  await fitsViewport(p, 'Training controls');
  await tap(p, 'Evolve fresh'); await button(p, 'Stop').waitFor();
  await tap(p, 'Next creature →');
  await tap(p, '← Prev creature');
  await fitsViewport(p, 'Running training controls');
  await screenshot(p, 'train-running');
  await p.waitForFunction(() => /Gen [1-9]/.test(document.querySelector('.dock-summary-stats')?.textContent ?? ''), undefined, {timeout: 60000});
  await tap(p, 'Stop'); await button(p, 'Evolve fresh').waitFor();
  await tap(p, 'Inspector');
  const dialog = p.getByRole('dialog');
  await dialog.getByText('Stopped — use Play best', {exact: true}).waitFor();
  const round = await dialog.getByText(/^Round \d+$/).innerText();
  const best = await dialog.getByText(/^Best [-\d.]+$/).innerText();
  await tap(p, 'Close'); await tap(p, 'Play best');
  assert.equal(await controls.getByRole('button', {name: 'Brain', exact: true}).getAttribute('aria-pressed'), 'true');
  await tap(p, 'Inspector');
  await tap(p, 'Stats');
  const distance = dialog.getByText(/^Distance: -?\d+\.\d+$/).first();
  const initial = await distance.innerText();
  const changed = await p.waitForFunction(previous => {
    const text = [...document.querySelectorAll('dialog[open] .stats li')].find(el => el.textContent?.startsWith('Distance: '))?.textContent;
    return text && text !== previous ? text : false;
  }, initial);
  console.log(`Pipit · ${round}, ${best}, winner replay ${initial} → ${await changed.jsonValue()}`);
  await tap(p, 'Close'); await screenshot(p, 'train-replay');
}
async function course(p: Page) {
  await tab(p, 'Course').tap(); await fitsViewport(p, 'Tapping Course');
  const tool = async (name: string) => {
    await tap(p, 'Inspector'); await fitsViewport(p, 'Course inspector');
    await p.getByRole('dialog').getByRole('button', {name, exact: true}).first().tap(); await tap(p, 'Close');
  };
  await tool('+ box');
  const label = 'Course editor', a = await canvasPoint(p, label, .35, .58);
  await p.touchscreen.tap(a.x, a.y);
  const original = await courseDraft(p); assert.equal(original.environment.obstacles.length, 1);
  await tool('Select');
  const target = {x: a.x + 65, y: a.y - 28};
  await drag(p, a, target);
  const moved = await courseDraft(p);
  assert.notEqual(moved.environment.obstacles[0].x, original.environment.obstacles[0].x);
  await tap(p, 'Undo');
  await drag(p, a, target, {x: 0, y: 0});
  assert.deepEqual(await courseDraft(p), moved, 'The same interior trajectory moves the box to the same position');
  await tap(p, 'Undo'); assert.deepEqual(await courseDraft(p), original);
  await tool('+ checkpoint');
  const gate = await canvasPoint(p, label, .66, .72); await p.touchscreen.tap(gate.x, gate.y);
  const authored = await courseDraft(p); assert.equal(authored.environment.markers?.[0].kind, 'checkpoint');
  await p.reload(); await p.getByLabel(label, {exact: true}).waitFor(); assert.deepEqual(await courseDraft(p), authored);
  await screenshot(p, 'course');
  await tab(p, 'Course').focus(); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowRight');
  const courseTab = tab(p, 'Course'), tipId = await courseTab.getAttribute('aria-describedby');
  assert(tipId);
  const tip = await p.evaluate(id => {
    const tip = document.getElementById(id)!, rect = tip.getBoundingClientRect();
    return {visible: rect.width > 1, fits: rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight};
  }, tipId);
  assert(tip.visible && tip.fits, 'Keyboard users can read the entire Course tooltip');
  await fitsViewport(p, 'Keyboard focus on Course');
}

let browser: Awaited<ReturnType<typeof webkit.launch>> | undefined;
try {
  if (evidence) await mkdir(evidence, {recursive: true});
  await server.listen();
  browser = await webkit.launch();
  const device = devices['iPhone 13'];
  console.log(`Playwright WebKit ${browser.version()}, iPhone 13 emulation at ${device.viewport.width} × ${device.viewport.height}`);
  for (const play of [build, train, course]) {
    const p = await browser.newPage(device);
    p.setDefaultTimeout(10000);
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const collect = button(p, 'Collect Trophy');
    await p.addLocatorHandler(collect, () => collect.tap(), {noWaitAfter: true});
    await p.goto('http://127.0.0.1:' + (server.httpServer!.address() as AddressInfo).port);
    await button(p, 'Draw a body').waitFor();
    await play(p); await p.close(); console.log(play.name + ' passed');
  }
  assert.deepEqual(errors, [], 'Client errors');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, {recursive: true, force: true});
}
