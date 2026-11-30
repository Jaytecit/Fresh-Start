import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { chromium } from 'playwright-core';
import { createServer as createViteServer } from 'vite';
import publish from '../api/share.ts';
import download from '../api/share/[id].ts';
import preview from '../api/share-page/[id].ts';
import { solemnShareApiPlugin } from './vite-share-api-plugin.mts';
import { importModelJson } from '../src/library/jsonIO.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const scratch = await mkdtemp(join(tmpdir(), 'solemn-share-contract-'));
const previous = process.cwd();
// The actual handlers use their local filesystem store in this test process.
delete process.env.BLOB_STORE_ID;
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.VERCEL;
process.chdir(scratch);
const api = createServer(async (request, response) => {
  try {
    const url = new URL(request.url!, 'http://localhost');
    if (['/share-preview.js', '/share-preview.css'].includes(url.pathname)) {
      response.setHeader('content-type', url.pathname.endsWith('.js') ? 'text/javascript' : 'text/css');
      response.end(await readFile(join(root, 'public', url.pathname.slice(1))));
      return;
    }
    const req = Object.assign(request, { query: { id: url.pathname.split('/').pop() } }) as VercelRequest;
    const res = Object.assign(response, {
      status(code: number) { response.statusCode = code; return this; },
      json(value: unknown) { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify(value)); },
      send(value: string) { response.end(value); },
    }) as VercelResponse;
    if (url.pathname === '/api/share') await publish(req, res);
    else if (url.pathname.startsWith('/api/share/')) await download(req, res);
    else if (url.pathname.startsWith('/share/')) await preview(req, res);
    else res.status(404).end();
  } catch (error) { response.statusCode = 500; response.end(String(error)); }
});
const vite = await createViteServer({
  root, configFile: false, plugins: [solemnShareApiPlugin(scratch)],
  server: { host: '127.0.0.1', port: 0 }, logLevel: 'error',
});
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  await vite.listen();
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  const model = JSON.parse(await readFile(join(root, 'public/experiments/pipit.json'), 'utf8'));
  model.name = model.design.name = 'Pipit & Co.';
  const expected = importModelJson(JSON.stringify(model));
  assert(expected.ok);
  for (const [label, address] of [['production', api.address()], ['Vite', vite.httpServer!.address()]] as const) {
    const origin = 'http://127.0.0.1:' + (address as AddressInfo).port;
    const result = await fetch(origin + '/api/share', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, listPublic: false }) });
    assert.equal(result.status, 201, label + ' accepts current models');
    const share = await result.json() as { id: string };
    const page = await browser.newPage();
    const loaded = page.waitForResponse(r => r.url() === origin + '/api/share/' + share.id && r.ok());
    const response = await page.goto(origin + '/share/' + share.id);
    assert.match(response!.headers()['content-security-policy'], /script-src 'self'/);
    await loaded;
    await page.waitForFunction(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('#preview');
      return canvas?.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data.some(value => value > 0);
    });
    assert.equal(await page.locator('script:not([src])').count(), 0);
    const file = page.waitForEvent('download');
    await page.locator('#download').click();
    const data = JSON.parse(await readFile((await (await file).path())!, 'utf8'));
    assert.equal(data.version, model.version);
    assert.equal(data.design.name, model.design.name);
    assert.equal(data.weightsB64, model.weightsB64);
    assert.deepEqual(data.controllerManifest, expected.value.controllerManifest);
    const reopened = importModelJson(JSON.stringify(data));
    assert(reopened.ok);
    assert.deepEqual(reopened.value.environment, expected.value.environment);
    assert.equal(data.phaseClockHz, model.phaseClockHz);
    await page.close();
    console.log(label + ' HTTP publish, browser preview under CSP and model download passed.');
  }
} finally {
  await browser?.close();
  await vite.close();
  api.closeAllConnections();
  await new Promise<void>(resolve => api.close(() => resolve()));
  process.chdir(previous);
  await rm(scratch, { recursive: true, force: true });
}
