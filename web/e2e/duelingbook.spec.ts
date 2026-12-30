import { test, expect } from "@playwright/test";

test("selects the exact prepared game for native playback", async ({ page }) => {
  const digest = 'a'.repeat(64);
  const posts: unknown[] = [];
  await page.route('**/api/practice', route => route.fulfill({ json: { lessons: [1, 2].map(game => ({ id: `db-1106521-87129533-m1-g${game}`, revision: 1, title: `Game ${game}`, kind: 'replay', ready: true, reason: 'Available', sha256: digest })) } }));
  await page.route('**/api/practice/launch', async route => { posts.push(route.request().postDataJSON()); await route.fulfill({ json: { ok: true } }); });
  await page.goto('/#duelingbook');
  await expect(page.getByRole('heading', { name: 'Toon replay study' })).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.getByLabel('Game', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Open in MDPro3' }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toEqual({ lessonId: 'db-1106521-87129533-m1-g2', revision: 1, sha256: digest });
  await page.getByLabel('Game', { exact: true }).fill('3');
  await expect(page.getByText('This game has not been prepared yet.')).toBeVisible();
  await expect(page.locator('code')).toContainText('game=3');
  expect(posts).toHaveLength(1);
});
