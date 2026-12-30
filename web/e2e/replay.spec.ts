import { test, expect } from "@playwright/test";

for (const width of [1440, 390]) {
  test(`legacy lesson navigation opens the native catalogue at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/api/practice', route => route.fulfill({ json: { lessons: [] } }));
    await page.goto('/#lessons');
    await expect(page.getByRole('heading', { name: 'Replay and lesson library' })).toBeVisible();
    await expect(page.getByLabel('Search catalogue')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Duel player' })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.goto('/#guide/trif-medius/combos');
    await expect(page.locator('.route-index')).toBeVisible();
  });
}
