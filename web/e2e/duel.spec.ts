import { test, expect } from "@playwright/test";

test("real local companion exposes the native catalogue without starting playback", async ({ page }) => {
  const launches: string[] = [];
  page.on("request", request => { if (request.url().endsWith('/api/practice/launch')) launches.push(request.url()); });
  await page.goto('/#lessons');
  await expect(page.getByRole('heading', { name: 'Replay and lesson library' })).toBeVisible();
  await expect(page.getByLabel('Search catalogue')).toBeVisible();
  await page.goto('/#guide/trif-medius/combos');
  await expect(page.locator('.route-index')).toBeVisible();
  expect(launches).toEqual([]);
});
