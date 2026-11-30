import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, type Page } from 'playwright-core';
import { frameCourse } from '../src/env/frameCourse.ts';
import { worldToScreen } from '../src/sim/Camera.ts';
import { flatGroundEnv } from '../src/env/types.ts';
import { placeObstacleAt } from '../src/env/envEditOps.ts';

const origin = process.env.EDITOR_TEST_URL ?? 'http://127.0.0.1:3001';
const browser = await chromium.launch({ channel: 'chrome' });
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const tab = (p: Page, name: string) => p.getByRole('tab', { name, exact: true });
const courseKey = 'solemn.draft.course.v1';
const filesKey = 'freshstart_saved_models_v1';
const course = { ...flatGroundEnv('Drag course'), obstacles: [placeObstacleAt('box', 100, 11.4)] };
const errors: string[] = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin);
  await page.evaluate(({ key, course }) => {
    localStorage.setItem(key, JSON.stringify({ environment: course, activeId: null, sourceId: null }));
    localStorage.setItem('solemn.draft.room.v1', 'world');
  }, { key: courseKey, course });
  await page.reload();
  const canvas = page.getByLabel('Course editor', { exact: true });
  await canvas.waitFor();
  const box = await canvas.boundingBox(); assert(box);
  const camera = frameCourse(course, box.width, box.height);
  const centre = worldToScreen(camera, box.width, box.height, course.obstacles[0].x, course.obstacles[0].y);
  const start = { x: box.x + centre.x, y: box.y + centre.y };
  await page.getByLabel('Course tool').selectOption('select');
  const position = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)!).environment.obstacles[0].x, courseKey);
  for (const steps of [1, 40]) {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down(); await page.mouse.move(start.x + 10 * camera.zoom, start.y, { steps }); await page.mouse.up();
    assert.equal(await position(), 110, 'drag displacement at ' + steps + ' events');
    assert.equal(await page.evaluate(k => JSON.parse(localStorage.getItem(k)!).environment.obstacles[0].y, courseKey), 11.4, 'horizontal drag preserves off-grid height');
    await button(page, 'Undo').click();
    assert.equal(await position(), 100, 'original position restored');
  }
  await page.mouse.move(start.x, start.y); await page.mouse.down();
  await page.mouse.move(start.x + 10 * camera.zoom, start.y, {steps: 12});
  await page.mouse.move(start.x, start.y, {steps: 12}); await page.mouse.up();
  assert.equal(await position(), 100, 'reversing a drag returns to the original pose');
  await button(page, 'Inspector').click();
  await button(page, 'Save course').click();
  await page.getByRole('dialog').locator('select').first().selectOption('mint');
  await button(page, 'Save course').click();
  await button(page, 'Save a copy').click();
  const packages = await page.evaluate(() => JSON.parse(localStorage.freshstart_environment_packages_v2));
  assert.deepEqual(packages.map((p: { revision: number }) => p.revision), [2, 1]);
  assert.notEqual(packages[0].id, packages[1].id);
  const removeCourse = button(page, 'Delete course Drag course copy');
  page.once('dialog', d => d.dismiss()); await removeCourse.click(); assert.equal(await removeCourse.count(), 1);
  page.once('dialog', d => d.accept()); await removeCourse.click(); assert.equal(await removeCourse.count(), 0);

  await page.goto(origin + '/?workshop=pipit');
  await button(page, 'Play best').waitFor();
  await button(page, 'Save trained').click();
  await page.evaluate(key => {
    const saved = JSON.parse(localStorage.getItem(key)!)[0];
    localStorage.setItem(key, JSON.stringify(Array.from({ length: 15 }, (_, i) =>
      ({ ...saved, id: 'check-' + i, name: 'Specimen ' + (i + 1), updatedAt: 1700000000000 - i }))));
  }, filesKey);
  await page.goto(origin); await tab(page, 'Library').click();
  assert.equal(await page.getByRole('button', { name: /^Use trained/ }).count(), 15);
  await page.getByRole('searchbox').fill('Specimen 15');
  const removeModel = button(page, 'Delete trained creature Specimen 15');
  page.once('dialog', d => d.dismiss()); await removeModel.click(); assert.equal(await removeModel.count(), 1);
  await page.getByRole('button', { name: /^Use trained/ }).click();
  await button(page, 'Change setup').click();
  assert.match(await page.getByLabel('Workspace files').innerText(), /Specimen 15/);
  await page.keyboard.press('Escape');
  await tab(page, 'Library').click();
  await page.getByRole('searchbox').fill('Specimen 15');
  page.once('dialog', d => d.accept()); await removeModel.click(); assert.equal(await removeModel.count(), 0);
  await tab(page, 'Train').click(); await button(page, 'Inspector').click();
  await button(page, 'Share trained').click();
  const modal = page.locator('dialog[open].sandbox-modal');
  for (const key of ['Shift+Tab', 'Tab', 'Tab', 'Tab', 'Tab']) {
    await page.keyboard.press(key);
    assert(await modal.evaluate(d => d.contains(document.activeElement)), 'focus inside Share');
  }
  await page.keyboard.press('Escape');
  assert(await button(page, 'Share trained').evaluate(btn => document.activeElement === btn), 'restore opener');
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); }; });
  const downloading = page.waitForEvent('download'); await button(page, 'Export trained').click();
  const data = JSON.parse(await readFile((await (await downloading).path())!, 'utf8'));
  assert.equal(data.version, 3); assert.equal(data.design.name, 'Pipit'); assert.equal(data.shape.inputCount, 12);
  assert.deepEqual(errors, []);
  console.log('Course drag density, edit/undo, revision/copy, shelf access, confirmed deletion, focus and quota export passed.');
} finally { await browser.close(); }
