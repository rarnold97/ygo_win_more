import { expect, test } from '@playwright/test';

test('graph card tiles and wrapped captions fit inside their transformed nodes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#guide/trif-medius/combos');
  const tiles = page.locator('.graph-art .card-tile:visible');
  await tiles.first().waitFor({ state: 'visible' });
  await page.evaluate(() => document.fonts.ready);
  const measurements = await tiles.evaluateAll(nodes => nodes.map(tile => {
    const step = tile.closest('.graph-step')!;
    const title = tile.querySelector('.study-card__name')!;
    const range = document.createRange();
    range.selectNodeContents(title);
    const nodeRect = step.getBoundingClientRect();
    const tileRect = tile.getBoundingClientRect();
    const textRect = range.getBoundingClientRect();
    return {
      name: title.textContent,
      lines: range.getClientRects().length,
      tile: { left: tileRect.left - nodeRect.left, right: nodeRect.right - tileRect.right, top: tileRect.top - nodeRect.top, bottom: nodeRect.bottom - tileRect.bottom },
      text: { left: textRect.left - nodeRect.left, right: nodeRect.right - textRect.right, top: textRect.top - nodeRect.top, bottom: nodeRect.bottom - textRect.bottom },
    };
  }));
  console.log('graph node containment', JSON.stringify(measurements));
  expect(measurements.length).toBeGreaterThan(0);
  expect(measurements.some(measurement => measurement.lines > 1)).toBe(true);
  for (const measurement of measurements) {
    for (const margin of Object.values(measurement.tile)) expect(margin, `${measurement.name} tile`).toBeGreaterThanOrEqual(-1);
    for (const margin of Object.values(measurement.text)) expect(margin, `${measurement.name} text`).toBeGreaterThanOrEqual(-1);
  }
});

test('printed step card captions are dark', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ media: 'print' });
  await page.goto('/#guide/trif-medius/combos');
  const captions = page.locator('.step .study-card__name:visible');
  await captions.first().waitFor({ state: 'visible' });
  const colors = await captions.evaluateAll(nodes => nodes.map(node => ({ name: node.textContent, color: getComputedStyle(node).color })));
  console.log('print caption colors', JSON.stringify(colors));
  expect(colors.length).toBeGreaterThan(0);
  for (const { name, color } of colors) {
    const channels = color.match(/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/);
    expect(channels, `${name}: ${color}`).not.toBeNull();
    const luminance = 0.2126 * Number(channels![1]) + 0.7152 * Number(channels![2]) + 0.0722 * Number(channels![3]);
    expect(luminance, `${name}: ${color}`).toBeLessThan(128);
  }
});

for (const width of [1440, 375]) {
  test(`shared deck card inspection stacks effect below portrait at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.goto('/#guide/trif-medius/decklists');
    const trigger = page.locator('.deck-card .card-tile:visible').first();
    await trigger.waitFor({ state: 'visible' });
    const name = (await trigger.getAttribute('aria-label'))!.replace(/^View /, '');
    await trigger.click();
    const dialog = page.getByRole('dialog', { name });
    await expect(dialog.getByRole('heading', { name, exact: true })).toHaveCount(1);
    await expect(dialog.locator('.card-effect')).toHaveCount(1);
    const geometry = await dialog.evaluate(node => {
      const portrait = node.querySelector('.dialog-art')!.getBoundingClientRect();
      const effect = node.querySelector('.card-effect')!.getBoundingClientRect();
      return { portraitBottom: portrait.bottom, effectTop: effect.top, portraitWidth: portrait.width };
    });
    console.log('shared dialog geometry', JSON.stringify(geometry));
    expect(geometry.portraitWidth).toBeGreaterThan(150);
    expect(geometry.effectTop).toBeGreaterThanOrEqual(geometry.portraitBottom - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await dialog.locator('.card-effect').scrollIntoViewIfNeeded();
    await expect(dialog.locator('.card-effect')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  });
}
