import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import type { HeadToHeadOptions, Simulation } from '../src/sim/simulation.ts';

type RaceStart = { x: number[]; obstacles: number };
const cache = await mkdtemp(join(tmpdir(), 'solemn-combat-browser-'));
const server = await createServer({ cacheDir: cache, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, logLevel: 'error' });
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(18000);
  const model = JSON.parse(await readFile(new URL('../public/experiments/pipit.json', import.meta.url), 'utf8'));
  model.environment.spawn = { x: 100, y: 1.5 };
  await page.route('**/experiments/pipit.json', route => route.fulfill({ json: model }));
  const origin = 'http://127.0.0.1:' + (server.httpServer!.address() as AddressInfo).port;
  await page.goto(origin + '/?workshop=pipit');
  await page.getByRole('button', { name: 'Change setup' }).waitFor();
  // Observe the actual normal match entry, including the world chosen by the checkbox.
  await page.evaluate(async () => {
    const path = '/src/sim/simulation.ts';
    const module = await import(path) as { Simulation: { prototype: Simulation } };
    const original = module.Simulation.prototype.startHeadToHead;
    const starts: RaceStart[] = [];
    (window as Window & { starts: RaceStart[] }).starts = starts;
    module.Simulation.prototype.startHeadToHead = function(options: HeadToHeadOptions) {
      original.call(this, options);
      const snap = this.snapshot();
      starts.push({ x: snap.agents.map((a, i) => a.joints[0].x - options.entries[i].design.joints[0].x),
        obstacles: snap.obstacles.length });
    };
  });
  await page.getByRole('tab', { name: 'Combat', exact: true }).first().click();
  await page.getByRole('button', { name: 'Inspector', exact: true }).click();
  const panel = page.getByRole('dialog');
  await panel.getByRole('button', { name: 'Race', exact: true }).click();
  await panel.getByLabel('Corner A').selectOption('workspace');
  await panel.getByLabel('Corner B').selectOption('workspace');
  await panel.getByLabel('Division').selectOption('open-frame');
  await panel.getByLabel('Heat length').selectOption('10');
  const useCurrent = panel.getByRole('checkbox', { name: /use current/i });
  const start = panel.getByRole('button', { name: 'Start match' });
  await useCurrent.check();
  await start.click();
  const stop = panel.getByRole('button', { name: 'Stop', exact: true });
  await stop.waitFor();
  await stop.click();
  await useCurrent.uncheck();
  await start.click();
  await stop.waitFor();
  await start.waitFor({ timeout: 29000 });
  const outcome = panel.getByText(/^A [-\d.]+ · B [-\d.]+ · (Draw|Corner [AB] wins)$/);
  await outcome.waitFor();
  const line = await outcome.innerText();
  const starts = await page.evaluate(() => (window as Window & { starts: RaceStart[] }).starts);
  assert.equal(starts.length, 2);
  assert.deepEqual(starts.map(s => s.x.map(x => +x.toFixed(1))), [[96.5, 103.5], [-3.5, 3.5]]);
  assert(starts[0].obstacles > 0); assert.equal(starts[1].obstacles, 0);
  await panel.getByRole('heading', { name: 'Last race' }).waitFor();
  const expected = line.endsWith('Draw') ? 'Draw' : line.split(' · ').at(-1)!;
  await panel.getByText(expected, { exact: true }).waitFor();
  console.log(`Combat browser: Pipit versus Pipit. Authored course then Flat Ground, lane positions and obstacles verified; both result displays agree: ${line}`);
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { force: true, recursive: true });
}
