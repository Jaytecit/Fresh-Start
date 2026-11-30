import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';

const zip = resolve(process.argv[2] ?? 'solemn-sandbox-itch.zip');
const production = resolve(process.argv[3] ?? 'dist');
const unpacked = await mkdtemp(join(tmpdir(), 'solemn-static-check-'));
const servers: Awaited<ReturnType<typeof preview>>[] = [];
const browser = await chromium.launch({ channel: 'chrome' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const errors: string[] = [];
async function serve(directory: string) {
  const server = await preview({ configFile: false, build: { outDir: directory },
    preview: { host: '127.0.0.1', port: 0, open: false }, logLevel: 'silent' });
  servers.push(server);
  return 'http://127.0.0.1:' + (server.httpServer.address() as AddressInfo).port;
}
async function open(url: string) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', error => errors.push(error.message));
  const paths: string[] = [];
  page.on('request', request => paths.push(new URL(request.url()).pathname));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return { page, paths };
}
const measure = (page: Page) => page.evaluate(() => {
  const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  const scripts = entries.filter(entry => entry.name.endsWith('.js'));
  return {
    ms: Math.round(performance.now()),
    javascriptBytes: scripts.reduce((sum, entry) => sum + entry.decodedBodySize, 0),
    javascriptWireBytes: scripts.reduce((sum, entry) => sum + entry.encodedBodySize, 0),
  };
});

try {
  const site = await serve(production);
  const tutorial = await open(site + '/?view=tutorial');
  await button(tutorial.page, 'Next →').waitFor();
  const tutorialLoad = await measure(tutorial.page);
  assert(tutorialLoad.javascriptBytes > 0 && tutorialLoad.javascriptBytes < 500000);
  assert(!tutorial.paths.some(p => /rapier|\/disco\/|\/App-/.test(p)), 'light tutorial loads its own entry');
  await tutorial.page.getByRole('tab', {name:'Build', exact:true}).click();
  await button(tutorial.page, 'Draw a body').waitFor();
  await tutorial.page.close();

  const workshop = await open(site + '/?workshop=pipit');
  await workshop.page.locator('button[aria-label="Save trained"]:enabled').waitFor();
  const trainLoad = await measure(workshop.page);
  assert(workshop.paths.some(p => p.includes('rapier')) && !workshop.paths.some(p => p.includes('/disco/')));
  await workshop.page.close();
  const disco = await open(site);
  const session = await disco.page.context().newCDPSession(disco.page);
  await session.send('Network.enable');
  const audioRequests = new Set<string>();
  let audioBytes = 0;
  session.on('Network.requestWillBeSent', event => {
    if (event.request.url.endsWith('/disco/default-track.mp3')) audioRequests.add(event.requestId);
  });
  session.on('Network.dataReceived', event => {
    if (audioRequests.has(event.requestId)) audioBytes += event.dataLength;
  });
  await button(disco.page, 'Change setup').click();
  await button(disco.page, 'Disco').click();
  if (await disco.page.locator('dialog[open]').isVisible()) await disco.page.keyboard.press('Escape');
  await button(disco.page, 'Inspector').click();
  if (existsSync(join(production, 'disco', 'default-track.mp3'))) {
    await disco.page.locator('dialog[open] button:enabled').filter({ hasText: /^Play$/ }).waitFor();
    assert(disco.paths.some(p => p.endsWith('/disco/default-track.mp3')));
  }
  const discoLoad = await measure(disco.page);
  await disco.page.close();
  console.log('Cold entries', JSON.stringify({ tutorial: tutorialLoad, train: trainLoad, disco: { ...discoLoad, audioBytes } }));

  execFileSync('tar', ['-xf', zip, '-C', unpacked], { windowsHide: true });
  assert(!existsSync(join(unpacked, 'disco')));
  const localModel = JSON.parse(await readFile(join(unpacked, 'experiments', 'pipit.json'), 'utf8'));
  const offline = await serve(unpacked);
  const { page, paths } = await open(offline + '/?experiment=pipit');
  await button(page, 'Walk').click();
  await page.getByText('Finished', {exact:true}).waitFor({ timeout: 50000 });
  assert.match(await page.locator('.walker-controls').last().innerText(), /3 checkpoints[\s\S]+23 foot lifts/);
  const downloading = page.waitForEvent('download'); await page.getByRole('link',{name:'Download trained model'}).click();
  assert.deepEqual(JSON.parse(await readFile((await (await downloading).path())!, 'utf8')), localModel);
  await page.getByRole('link',{name:/Open Pipit in the sandbox/}).click();
  await page.locator('button[aria-label="Save trained"]:enabled').waitFor();
  await button(page, 'Inspector').click();
  assert.equal(await button(page,'Share trained').count(),0);
  await page.keyboard.press('Escape'); await button(page,'Change setup').click(); await button(page,'Disco').click();
  if (await page.locator('dialog[open]').isVisible()) await page.keyboard.press('Escape');
  await button(page, 'Inspector').click();
  assert.match(await page.locator('dialog[open]').innerText(), /Disco inspector/);
  assert(!paths.some(p => p.includes('/disco/')), 'archive uses local audio files');
  assert.deepEqual(errors, []);
  console.log('Extracted itch build played the full walker, downloaded its model, opened the workshop and exposed offline controls.');
} finally {
  await browser.close();
  await Promise.all(servers.map(server => new Promise<void>(done => server.httpServer.close(() => done()))));
  await rm(unpacked, { recursive: true, force: true });
}
