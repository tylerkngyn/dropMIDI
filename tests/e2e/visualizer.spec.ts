import { expect, test } from '@playwright/test';
import midiPackage from '@tonejs/midi';
import { readFileSync } from 'node:fs';

const { Midi } = midiPackage;
const demo = readFileSync(new URL('../../public/demo.mid', import.meta.url));

test.beforeEach(async ({ page }) => {
  // This suite exercises the standalone player; fullstack/ uses the real API.
  await page.route('**/api/auth/me', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"Sign in to access your library."}' }));
});

test('keeps local playback available when the library backend is offline', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.abort());
  await page.goto('/');
  await expect(page.getByText('Library unavailable. You can still play local MIDI files.')).toBeVisible();
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page.getByText('Piano ready', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
});

test('loads the production app, demo and responsive Canvas without browser errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByText('Piano ready', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page.getByRole('heading', { name: 'First light · demo.mid' })).toBeVisible();
  await expect(page.getByText('2 tracks · 28 notes')).toBeVisible();
  const canvas = page.getByRole('img', { name: /^88-key piano roll/ });
  await expect(canvas).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  await page.screenshot({ path: 'test-results/desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/mobile.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('produces real audio and cancels voices on pause, seek, and stop', async ({ page }) => {
  await page.addInitScript(() => {
    const probe = { starts: 0, stops: 0, analysers: [] as AnalyserNode[] };
    (window as any).__audioProbe = probe;
    const start = AudioBufferSourceNode.prototype.start;
    const stop = AudioBufferSourceNode.prototype.stop;
    const connect = AudioNode.prototype.connect;
    AudioBufferSourceNode.prototype.start = function (...args: any[]) {
      if (this.buffer && this.buffer.duration > 0.2 && !this.loop) probe.starts++;
      return Reflect.apply(start, this, args);
    };
    AudioBufferSourceNode.prototype.stop = function (...args: any[]) {
      if (this.buffer && this.buffer.duration > 0.2 && !this.loop) probe.stops++;
      return Reflect.apply(stop, this, args);
    };
    AudioNode.prototype.connect = function (destination: any, ...args: any[]) {
      if (destination instanceof AudioDestinationNode) {
        const analyser = this.context.createAnalyser();
        analyser.fftSize = 2048;
        Reflect.apply(connect, this, [analyser]);
        probe.analysers.push(analyser);
      }
      return Reflect.apply(connect, this, [destination, ...args]);
    } as typeof connect;
  });
  await page.goto('/');
  await expect(page.getByText('Piano ready', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Try the demo' }).click();
  const slider = page.getByRole('slider', { name: 'Playback position' });
  await slider.focus();
  await slider.press('ArrowRight');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__audioProbe.starts)).toBeGreaterThan(0);
  const rms = () => page.evaluate(() => {
    const analysers = (window as any).__audioProbe.analysers as AnalyserNode[];
    return Math.max(0, ...analysers.map(analyser => {
      const data = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(data);
      return Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length);
    }));
  });
  await expect.poll(rms).toBeGreaterThan(0.0001);
  await page.screenshot({ path: 'test-results/playing.png', fullPage: true });
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const pausedAt = await slider.inputValue();
  await expect.poll(rms).toBeLessThan(0.00001);
  expect(await slider.inputValue()).toBe(pausedAt);
  await slider.focus();
  await slider.press('End');
  await expect(slider).toHaveValue('9.5');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(slider).toHaveValue('0');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect.poll(rms).toBeLessThan(0.00001);
  expect(await page.evaluate(() => (window as any).__audioProbe.stops)).toBeGreaterThan(0);
});

test('imports uppercase MIDI files, reports malformed files and permits same-file replacement', async ({ page }) => {
  await page.goto('/');
  const input = page.getByLabel('Choose a MIDI file');
  await input.setInputFiles({ name: 'example.MIDI', mimeType: 'audio/midi', buffer: demo });
  await expect(page.getByRole('heading', { name: 'example.MIDI' })).toBeVisible();
  await input.setInputFiles({ name: 'broken.mid', mimeType: 'audio/midi', buffer: Buffer.from('not midi') });
  await expect(page.getByRole('alert')).toContainText('not a valid MIDI');
  await expect(page.getByRole('heading', { name: 'example.MIDI' })).toBeVisible();
  await input.setInputFiles({ name: 'example.MIDI', mimeType: 'audio/midi', buffer: demo });
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'example.MIDI' })).toBeVisible();
  const transfer = await page.evaluateHandle(bytes => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], 'dropped.MID', { type: 'audio/midi' }));
    return data;
  }, [...demo]);
  await page.locator('.drop-zone').dispatchEvent('drop', { dataTransfer: transfer });
  await expect(page.getByRole('heading', { name: 'dropped.MID' })).toBeVisible();
});

test('finishes a short MIDI and can replay it without pressing Stop', async ({ page }) => {
  const midi = new Midi();
  midi.addTrack().addNote({ midi: 60, time: 0, duration: 0.25, velocity: 0.7 });
  await page.goto('/');
  await expect(page.getByText('Piano ready', { exact: true })).toBeVisible();
  await page.getByLabel('Choose a MIDI file').setInputFiles({ name: 'short.mid', mimeType: 'audio/midi', buffer: Buffer.from(midi.toArray()) });
  const slider = page.getByRole('slider', { name: 'Playback position' });
  await slider.focus();
  await slider.press('ArrowRight');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(slider).toHaveValue('0.25');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect(slider).toHaveValue('0.25', { timeout: 6000 });
});

test('replacing a MIDI during playback cancels the old song and resets the timeline', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByText('Piano ready', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Try the demo' }).click();
  const slider = page.getByRole('slider', { name: 'Playback position' });
  await slider.focus();
  await slider.press('ArrowRight');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.getByLabel('Choose a MIDI file').setInputFiles({ name: 'replacement.mid', mimeType: 'audio/midi', buffer: demo });
  await expect(page.getByRole('heading', { name: 'replacement.mid' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(slider).toHaveValue('0');
  expect(errors).toEqual([]);
});

test('shows an actionable loading error when samples cannot be fetched', async ({ page }) => {
  await page.route('**/samples/*.mp3', route => route.fulfill({ status: 503, body: 'Unavailable' }));
  await page.goto('/');
  await expect(page.getByText('Piano unavailable', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Piano samples could not be loaded');
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeDisabled();
  await expect(page.getByRole('alert')).toContainText('Piano samples could not be loaded');
});
