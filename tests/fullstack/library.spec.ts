import { expect, test, type Page } from '@playwright/test';

const password = 'E2e-piano-password-2026!';

async function createAccount(page: Page, username: string) {
  const library = page.getByRole('region', { name: 'My library', exact: true });
  await library.getByRole('button', { name: 'Create account', exact: true }).click();
  const form = library.getByRole('form', { name: 'Account', exact: true });
  await form.getByLabel('Username', { exact: true }).fill(username);
  await form.getByLabel('Password', { exact: true }).fill(password);
  await form.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(library.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  return library;
}

test('persists a private song, title, playback position and preferences across sign-ins', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const username = `piano_a_${suffix}`;
  const otherUsername = `piano_b_${suffix}`;
  const title = `Persistence study ${suffix}`;

  await page.goto('/');
  const library = await createAccount(page, username);
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await library.getByRole('button', { name: 'Save to library', exact: true }).click();
  await expect(library.getByRole('button', { name: 'Saved to library', exact: true })).toBeVisible();

  const response = await page.request.get('/api/songs');
  expect(response.ok()).toBe(true);
  const songs = await response.json();
  expect(songs).toHaveLength(1);
  const saved = songs[0] as { id: string; title: string; duration: number; trackCount: number; noteCount: number };
  expect(saved.trackCount).toBe(2);
  expect(saved.noteCount).toBe(28);
  await library.getByRole('button', { name: `Rename ${saved.title}`, exact: true }).click();
  await library.getByLabel(`New title for ${saved.title}`, { exact: true }).fill(title);
  await library.getByRole('button', { name: 'Save title', exact: true }).click();
  await expect(library.getByRole('heading', { name: title, exact: true })).toBeVisible();

  const position = page.getByRole('slider', { name: 'Playback position', exact: true });
  await expect(position).toBeEnabled();
  await position.focus();
  await position.press('PageUp');
  await position.press('PageUp');
  const rememberedPosition = Number(await position.inputValue());
  expect(rememberedPosition).toBeGreaterThan(0);
  expect(rememberedPosition).toBeLessThan(saved.duration);
  await expect.poll(async () => {
    const result = await page.request.get(`/api/songs/${saved.id}`);
    return (await result.json()).position;
  }).toBeCloseTo(rememberedPosition, 2);

  const volume = page.getByRole('slider', { name: 'Volume', exact: true });
  await volume.focus();
  await volume.press('Home');
  await volume.press('ArrowRight');
  await volume.press('ArrowRight');
  const rememberedVolume = Number(await volume.inputValue());
  await page.getByRole('checkbox', { name: 'Show key labels', exact: true }).uncheck();
  await expect.poll(async () => {
    const result = await page.request.get('/api/preferences');
    return result.json();
  }).toMatchObject({ volume: rememberedVolume, showKeyLabels: false });

  await page.reload();
  await expect(library.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await library.getByRole('button', { name: `Open ${title}`, exact: true }).click();
  await expect(page.getByRole('heading', { name: title, exact: true }).first()).toBeVisible();
  await expect(position).toHaveValue(String(rememberedPosition));
  await expect(volume).toHaveValue(String(rememberedVolume));
  await expect(page.getByRole('checkbox', { name: 'Show key labels', exact: true })).not.toBeChecked();
  await page.screenshot({ path: 'test-results/library-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/library-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  // Signing out immediately must flush the latest debounced preference change.
  await volume.focus();
  await volume.press('ArrowRight');
  const finalVolume = Number(await volume.inputValue());
  await library.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(library.getByRole('heading', { name: title, exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: title, exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeDisabled();

  // A new browser session has no access to the first account's private songs.
  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();
  await otherPage.goto('http://127.0.0.1:4174/');
  const otherLibrary = await createAccount(otherPage, otherUsername);
  await expect(otherLibrary.getByRole('heading', { name: title, exact: true })).toHaveCount(0);
  const forbidden = await otherPage.request.get(`/api/songs/${saved.id}`);
  expect(forbidden.status()).toBe(404);
  await otherLibrary.getByRole('button', { name: 'Sign out', exact: true }).click();

  await otherLibrary.getByRole('button', { name: 'Sign in', exact: true }).click();
  const signIn = otherLibrary.getByRole('form', { name: 'Account', exact: true });
  await signIn.getByLabel('Username', { exact: true }).fill(username);
  await signIn.getByLabel('Password', { exact: true }).fill(password);
  await signIn.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(otherLibrary.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await otherLibrary.getByRole('button', { name: `Open ${title}`, exact: true }).click();
  await expect(otherPage.getByRole('slider', { name: 'Playback position', exact: true })).toHaveValue(String(rememberedPosition));
  await expect(otherPage.getByRole('slider', { name: 'Volume', exact: true })).toHaveValue(String(finalVolume));
  await expect(otherPage.getByRole('checkbox', { name: 'Show key labels', exact: true })).not.toBeChecked();
  await otherLibrary.getByRole('button', { name: `Delete ${title}`, exact: true }).click();
  await expect(otherLibrary.getByRole('heading', { name: title, exact: true })).toHaveCount(0);
  expect((await otherPage.request.get(`/api/songs/${saved.id}`)).status()).toBe(404);
  await otherContext.close();
});
