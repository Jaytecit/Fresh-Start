import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

function tone(name: string, frequency: number, seconds: number) {
  const hz = 16000, frames = hz * seconds;
  const data = Buffer.alloc(44 + frames * 2);
  data.write('RIFF'); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(hz, 24); data.writeUInt32LE(hz * 2, 28); data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) data.writeInt16LE(Math.round(10000 * Math.sin(2 * Math.PI * frequency * i / hz)), 44 + i * 2);
  return { name, mimeType: 'audio/wav', buffer: data };
}

const cache = await mkdtemp(join(tmpdir(), 'solemn-disco-browser-'));
const server = await createServer({ cacheDir: cache, server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(15000);
  const a = tone('Low A.wav', 100, 8), b = tone('High B.wav', 1800, 12);
  let deliverDefault: () => void = () => {};
  const waitDefault = new Promise<void>(resolve => { deliverDefault = resolve; });
  await page.route('**/disco/default-track.mp3', async route => {
    await waitDefault;
    await route.fulfill({ contentType: 'audio/wav', body: tone('Default.wav', 330, 2).buffer }).catch(() => undefined);
  });
  // Observe the browser's real decoder/transport at playback, independently of the app's display label.
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function() {
      (window as Window & { lastMedia?: HTMLMediaElement }).lastMedia = this;
      return play.call(this);
    };
  });
  const origin = 'http://127.0.0.1:' + (server.httpServer!.address() as AddressInfo).port;
  await page.goto(origin + '/?workshop=pipit');
  await page.getByRole('button', { name: 'Change setup' }).click();
  await page.getByRole('button', { name: 'Disco', exact: true }).click();
  if (await page.getByRole('dialog', { name: 'Workspace setup' }).isVisible()) await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Inspector', exact: true }).click();
  const panel = page.locator('.disco-curriculum-panel:visible');
  const label = page.locator('.disco-track-name:visible');
  const picker = panel.locator('input[type=file]');
  const row = (name: string) => panel.getByRole('button', { name: new RegExp('^' + name) });
  const recording = panel.getByRole('button', { name: 'Stop curriculum record' });
  const record = panel.getByRole('button', { name: 'Record track', exact: true });
  const samples = async () => Number((await panel.locator('.disco-learn-stats').innerText()).match(/(\d+) samples/)![1]);
  const expectSamples = async (minimum: number) => {
    await page.waitForFunction(min => Array.from(document.querySelectorAll('.disco-curriculum-panel .disco-learn-stats')).some(n =>
      Number(n.textContent?.match(/(\d+) samples/)?.[1]) >= min), minimum);
  };
  const playingDuration = () => page.evaluate(() => (window as Window & { lastMedia?: HTMLMediaElement }).lastMedia?.duration);

  await picker.setInputFiles([a, b]);
  await page.waitForFunction(name => Array.from(document.querySelectorAll('.disco-track-name')).some(el => el.textContent === name), a.name);
  deliverDefault();
  assert.equal(await row('Low A').getAttribute('aria-pressed'), 'true');
  await panel.getByRole('button', { name: 'Analyze all' }).click();
  await page.waitForFunction(() => document.querySelector('.disco-curriculum-panel .disco-learn-stats')?.textContent?.includes('2 analyzed'));
  await record.click(); await recording.waitFor(); await expectSamples(7);
  assert.equal(await playingDuration(), 8);
  await row('High B').click(); await record.waitFor();
  const aSamples = await samples();
  assert(aSamples >= 7);
  await label.filter({ hasText: b.name }).waitFor();
  assert.equal(await row('High B').getAttribute('aria-pressed'), 'true');
  // Dispatch two selections in one browser turn, before either metadata event.
  await panel.evaluate(el => {
    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.disco-playlist-row button:first-child'));
    buttons[0].click(); buttons[1].click();
  });
  await page.waitForFunction(() => document.querySelector('.disco-playlist-row:nth-child(2) button')?.getAttribute('aria-pressed') === 'true');
  await record.click(); await recording.waitFor(); await expectSamples(aSamples + 7);
  assert.equal(await playingDuration(), 12);
  await recording.click();
  const both = await samples();
  await panel.getByRole('button', { name: 'Remove Low A.wav', exact: true }).click();
  assert.equal(await samples(), both - aSamples, 'only B samples remain after removing A');
  const broken = { name: 'Broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('not an audio file') };
  await picker.setInputFiles(broken);
  await row('Broken').click();
  await page.getByText('Failed to load audio: Broken.wav', { exact: true }).first().waitFor();
  assert.equal(await row('High B').getAttribute('aria-pressed'), 'true');
  assert.equal(await label.textContent(), b.name);
  const loose = tone('Solo.wav', 420, 6);
  await page.locator('.disco-sidebar-track:visible input').setInputFiles(loose);
  await label.filter({ hasText: loose.name }).waitFor();
  assert.equal(await record.isDisabled(), true);
  assert.equal(await row('High B').getAttribute('aria-pressed'), 'false');
  console.log(`Disco browser: 8s A / 12s B playback verified; ${aSamples} A samples and ${both-aSamples} B samples survived the track switches as labelled. Slow default, rapid selection, bad decode and standalone track passed.`);
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { force: true, recursive: true });
}
