import { test, expect } from '@playwright/test';

for (const width of [1440, 820, 355]) test(`searches native catalogue at ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.route('**/api/practice', route => route.fulfill({ json: { lessons: [
    { id: 'guided-example', revision: 1, title: 'Example route', objective: 'Study a line', kind: 'guided', guideId: 'trif-medius', ready: true, reason: 'Available', sha256: 'a'.repeat(64) },
    { id: 'guided-toon-example', revision: 1, title: 'Toon route', objective: 'Study Toon', kind: 'guided', guideId: 'toon', ready: true, reason: 'Available', sha256: 'b'.repeat(64) },
  ] } }));
  await page.goto('/#lesson-library');
  await expect(page.getByRole('heading', { name: 'Replay and lesson library' })).toBeVisible();
  await page.getByLabel('Search catalogue').fill('Example route');
  await expect(page.getByText('Example route', { exact: true })).toBeVisible();
  await expect(page.getByText('Toon route', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
