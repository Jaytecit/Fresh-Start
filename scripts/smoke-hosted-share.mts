import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import { validateSharePayload } from '../src/library/shareValidate.ts';
import { isValidShareId } from '../src/library/shareIds.ts';

// An explicit origin is required because the first run creates a live, unlisted share.
const [target, existingId] = process.argv.slice(2);
assert(target, 'Pass a service origin and optionally an existing Pipit share ID to retest.');
const { origin } = new URL(target);
if (existingId) assert(isValidShareId(existingId), 'Invalid existing share ID');
const accessFile = process.env.VERCEL_PREVIEW_ACCESS_FILE;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const errors: string[] = [];

async function freshPage() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  if (accessFile) await authorizePreview(context, accessFile);
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  const trophy = button(page, 'Collect Trophy');
  await page.addLocatorHandler(trophy, async () => {
    while (await trophy.isVisible()) await trophy.click();
  });
  return page;
}

async function authorizePreview(context: BrowserContext, file: string) {
  const link = new URL((await readFile(file, 'utf8')).trim());
  assert(link.protocol === 'https:' && link.origin === origin && link.searchParams.has('_vercel_share'),
    'Preview access must be scoped to the target deployment');
  // Keep the access link out of browser history and Playwright's error messages.
  const result = await context.request.get(link.href).catch(() => undefined);
  assert(result?.ok(), 'Could not establish the preview access cookie');
}

async function modelDownload(page: Page, act: () => Promise<unknown>) {
  const [download] = await Promise.all([page.waitForEvent('download'), act()]);
  const filename = await download.path();
  assert(filename);
  const result = validateSharePayload(await readFile(filename, 'utf8'));
  assert(result.ok, 'The downloaded model must pass the application codec');
  return result.model;
}

try {
  let id = existingId;
  let creatorExport: Awaited<ReturnType<typeof modelDownload>> | undefined;
  if (!id) {
    const creator = await freshPage();
    await creator.goto(origin + '/?workshop=pipit');
    await creator.locator('button[aria-label="Save trained"]:enabled').waitFor();
    await button(creator, 'Inspector').click();
    const seed = await modelDownload(creator, () => button(creator, 'Export trained').click());
    await button(creator, 'Quick look').click();
    await button(creator, 'Close').click();
    await creator.getByRole('combobox', { name: 'Train speed', exact: true }).selectOption('0');
    await button(creator, 'Evolve fresh').click();
    const running = creator.locator('button[aria-label="Stop"]');
    await running.waitFor();
    await running.waitFor({ state: 'detached', timeout: 180_000 });
    await button(creator, 'Play best').waitFor();
    await button(creator, 'Inspector').click();
    creatorExport = await modelDownload(creator, () => button(creator, 'Export trained').click());
    assert.equal(creatorExport.design.name, 'Pipit');
    assert.equal(creatorExport.version, 3);
    assert.notEqual(creatorExport.weightsB64, seed.weightsB64, 'Fresh training must produce a new controller');
    console.log('Trained a new winner with fitness', creatorExport.fitness);
    await button(creator, 'Share trained').click();
    assert.equal(await creator.getByRole('checkbox', { name: /Also list/ }).isChecked(), false);
    const [post] = await Promise.all([
      creator.waitForResponse(r => r.url() === origin + '/api/share' && r.request().method() === 'POST'),
      button(creator, 'Create link').click(),
    ]);
    assert.equal(post.status(), 201, 'Hosted storage must accept the trained model');
    const saved = await post.json();
    assert(isValidShareId(saved.id));
    assert.equal(saved.listed, false);
    id = saved.id;
    const link = creator.getByLabel('Share link');
    await link.waitFor();
    assert.equal(await link.inputValue(), origin + '/share/' + id);
    console.log('Created unlisted share', id);
    await creator.context().close();
  }

  const visitor = await freshPage();
  const response = await visitor.goto(origin + '/share/' + id);
  assert.equal(response?.status(), 200);
  assert.match(response.headers()['content-security-policy'], /script-src 'self'/);
  await visitor.waitForFunction(() => {
    const element = document.querySelector<HTMLCanvasElement>('#preview');
    return element?.getContext('2d')?.getImageData(0, 0, element.width, element.height).data.some(x => x > 0);
  });
  const stored = await modelDownload(visitor, () => visitor.getByRole('link', { name: 'Download JSON' }).click());
  assert.equal(stored.design.name, 'Pipit');
  assert.equal(stored.version, 3);
  if (creatorExport) assert.deepEqual(stored, creatorExport, 'The hosted model must match the creator export');

  let confirmed = false;
  visitor.once('dialog', async dialog => {
    confirmed = dialog.type() === 'confirm' && dialog.message().includes('Open Shared Creature');
    if (confirmed) await dialog.accept(); else await dialog.dismiss();
  });
  await visitor.getByRole('link', { name: 'Open in Solemn Sandbox' }).click();
  await visitor.getByText('Opened shared creature', { exact: false }).first().waitFor();
  assert(confirmed);
  assert.match(await visitor.getByLabel('Workspace files').innerText(), /Pipit[\s\S]+Compatible with playback body/);
  assert.deepEqual(await visitor.evaluate(() => JSON.parse(localStorage.getItem('freshstart_saved_models_v1') ?? '[]')), []);
  await visitor.getByRole('tab', { name: 'Train', exact: true }).click();
  await button(visitor, 'Inspector').click();
  const reopened = await modelDownload(visitor, () => button(visitor, 'Export trained').click());
  assert.deepEqual(reopened, stored, 'The visitor must be able to re-export the same body, controller and course');
  await visitor.keyboard.press('Escape');
  await button(visitor, 'Play best').click();
  await button(visitor, 'Inspector').click();
  await button(visitor, 'Stats').click();
  await visitor.waitForFunction(() =>
    Array.from(document.querySelectorAll('dialog[open] .stats li')).some(li => {
      const match = li.textContent?.match(/^Distance: ([\d.]+)/);
      return match && Number(match[1]) > 1;
    }));
  assert.deepEqual(errors, []);
  console.log(origin + '/share/' + id, 'preview, download, clean-profile reopen, matching', reopened.shape.weightCount,
    'weights, recorded course and moving replay passed.');
} finally {
  await browser.close();
}
