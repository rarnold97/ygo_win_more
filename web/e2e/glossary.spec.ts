import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";

test("opens the glossary directly", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/#glossary');
  await expect(page.getByRole('heading', { name: 'Card Glossary' })).toBeVisible();
  const row = page.locator('.glossary-row').filter({ has: page.getByRole('heading', { name: 'Ars Magna the Corruption and the Purification', exact: true }) });
  const original = await row.locator('.glossary-original').boundingBox();
  const notes = await row.locator('.glossary-notes').boundingBox();
  expect(original && notes && notes.x > original.x + original.width - 2).toBeTruthy();
  const headings = row.locator('.glossary-category h4');
  expect(await headings.count()).toBeGreaterThan(1);
  expect((await headings.nth(1).boundingBox())!.y).toBeGreaterThan((await headings.first().boundingBox())!.y);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect((await row.locator('.glossary-notes').boundingBox())!.y).toBeGreaterThan((await row.locator('.glossary-original').boundingBox())!.y);
});

test('returns to combo controls and sidebar sections', async ({ page }) => {
  await page.goto('/#combos');
  const search = page.getByLabel('Search combo routes');
  await search.fill('Lucina');
  await search.scrollIntoViewIfNeeded();
  await page.getByRole('link', { name: 'Card Glossary', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Card Glossary' })).toBeInViewport();
  await expect(page.getByLabel('Search cards')).toBeInViewport();
  await page.goBack();
  await expect(search).toHaveValue('Lucina');
  await expect(search).toBeInViewport();
  await page.getByRole('link', { name: 'Card Glossary', exact: true }).click();
  await page.getByRole('link', { name: 'Decklists', exact: true }).click();
  await expect(page.locator('#decklists')).toBeInViewport();
});

test('inspection dialog labels monster stats accurately', async ({ page }) => {
  await page.goto('/#glossary');
  const search = page.getByLabel('Search cards');
  for (const [name, stat] of [['Link Spider', 'Link-1'], ['Elfnote Lucina', 'Level 6'], ['Number 90: Galaxy-Eyes Photon Lord', 'Rank 8']]) {
    await search.fill(name);
    await page.getByRole('button', { name: `View ${name}`, exact: true }).click();
    const dialog = page.getByRole('dialog', { name });
    await expect(dialog.locator('.muted')).toContainText(stat);
    if (name === 'Link Spider') await expect(dialog.locator('.muted')).not.toContainText('Level');
    await page.keyboard.press('Escape');
  }
});

test('skip link stays in the current view', async ({ page }) => {
  await page.goto('/#glossary');
  await expect(page.getByRole('heading', { name: 'Card Glossary' })).toBeVisible();
  await page.getByRole('link', { name: 'Skip to content' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Card Glossary' })).toBeVisible();
  await expect(page).toHaveURL(/#glossary$/);
  await expect(page.locator('#main-content')).toBeFocused();
});

test('legacy monster stats remain visible in deck inspection', async ({ page }) => {
  await page.goto('/#decklists');
  await page.locator('#decklists').getByRole('button', { name: 'View Ash Blossom & Joyous Spring', exact: true }).first().click();
  await expect(page.getByRole('dialog', { name: 'Ash Blossom & Joyous Spring' }).locator('.muted')).toContainText('Level/Rank 3');
});

test('restores each guide entry after repeated glossary visits', async ({ page }) => {
  await page.goto('/#overview');
  await page.evaluate(() => history.replaceState({ existing: 'preserved' }, '', location.href));
  await page.locator('#combos').scrollIntoViewIfNeeded();
  // Capture the departure position, after lazy content has had a chance to shift the viewport.
  const departure = page.evaluate(() => new Promise<number>(resolve => {
    window.addEventListener('click', () => resolve(window.scrollY), { capture: true, once: true });
  }));
  await page.getByRole('link', { name: 'Card Glossary', exact: true }).click();
  await page.getByRole('link', { name: 'Decklists', exact: true }).click();
  await expect(page.locator('#decklists')).toBeInViewport();
  await page.getByRole('link', { name: 'Card Glossary', exact: true }).click();
  await page.goBack();
  await expect(page.locator('#decklists')).toBeInViewport();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Card Glossary' })).toBeInViewport();
  await page.goBack();
  await expect(page).toHaveURL(/#overview$/);
  const originalScroll = await departure;
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(originalScroll, -1);
  expect(await page.evaluate(() => history.state.existing)).toBe('preserved');
});

test('active glossary link returns to the glossary heading', async ({ page }) => {
  await page.goto('/#glossary');
  await expect(page.getByRole('heading', { name: 'Card Glossary' })).toBeInViewport();
  await page.locator('.glossary-row').last().scrollIntoViewIfNeeded();
  await expect(page.getByRole('heading', { name: 'Card Glossary' })).not.toBeInViewport();
  await page.getByRole('link', { name: 'Card Glossary', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Card Glossary' })).toBeInViewport();
});


test('ordinary guide history restores the position deep inside combos', async ({ page }) => {
  await page.goto('/#combos');
  const sectionTop = await page.locator('#combos').evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
  await page.evaluate((top) => window.scrollTo(0, top + 500), sectionTop);
  const originalScroll = await page.evaluate(() => window.scrollY);
  expect(originalScroll).toBeGreaterThan(sectionTop + 100);
  await page.getByRole('link', { name: 'Decklists', exact: true }).click();
  await expect(page.locator('#decklists')).toBeInViewport();
  await page.goBack();
  await expect(page).toHaveURL(/#combos$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(originalScroll, -1);
});

for (const width of [1280, 390]) {
  test(`glossary artwork expands without cropping at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/local-study/index.json', route => route.fulfill({ json: {} }));
    await page.route('**/local-study/faces/index.json', route => route.fulfill({ json: {} }));
    await page.route('**/generated/art/**', route => route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="580"><rect width="400" height="580" fill="navy"/></svg>',
    }));
    await page.goto('/#glossary');
    await page.getByLabel('Search cards').fill('Elfnote Lucina');
    const thumbnail = page.getByRole('button', { name: 'View Elfnote Lucina', exact: true });
    const thumbnailWidth = (await thumbnail.boundingBox())!.width;
    await thumbnail.click();
    const dialog = page.getByRole('dialog', { name: 'Elfnote Lucina' });
    await expect(dialog.getByRole('heading', { name: 'Elfnote Lucina', exact: true })).toBeVisible();
    const image = dialog.locator('.dialog-art img.study-card__art');
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute('alt', '');
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
    const metrics = await image.evaluate((element: HTMLImageElement) => ({
      width: element.getBoundingClientRect().width,
      height: element.getBoundingClientRect().height,
      fit: getComputedStyle(element).objectFit,
    }));
    expect(metrics.width).toBeGreaterThan(thumbnailWidth * 2);
    expect(metrics.width).toBeGreaterThanOrEqual(width > 600 ? 350 : width - 100);
    expect(metrics.height).toBeGreaterThan(0);
    expect(['contain', 'fill', 'scale-down']).toContain(metrics.fit);
    await expect(dialog.locator('.card-effect')).not.toBeEmpty();
    await expect(dialog.getByRole('button', { name: 'View Elfnote Lucina' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(thumbnail).toBeFocused();
  });
}

test('mobile dialog close remains visible while scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.route('**/local-study/index.json', route => route.fulfill({ json: {} }));
  await page.route('**/local-study/faces/index.json', route => route.fulfill({ json: {} }));
  await page.route('**/generated/art/**', route => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="580"><rect width="400" height="580"/></svg>' }));
  await page.goto('/#glossary');
  await page.getByLabel('Search cards').fill('Elfnote Lucina');
  await page.getByRole('button', { name: 'View Elfnote Lucina', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Elfnote Lucina' });
  const close = dialog.getByRole('button', { name: 'Close card details' });
  const before = await close.boundingBox();
  const scroller = dialog.locator('.dialog-content');
  expect(await scroller.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  await scroller.evaluate(element => { element.scrollTop = element.scrollHeight; });
  expect(await scroller.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  const after = await close.boundingBox();
  expect(after!.y).toBeCloseTo(before!.y, 0);
  await expect(close).toBeInViewport();
  await close.click();
  await expect(dialog).toHaveCount(0);
});

for (const mode of ['absent', 'failed'] as const) {
  test(`glossary ${mode} artwork shows named placeholders without a zoom cue`, async ({ page }) => {
    await page.route('**/local-study/index.json', route => route.fulfill({ json: {} }));
    await page.route('**/local-study/faces/index.json', route => route.fulfill({ json: {} }));
    if (mode === 'absent') {
      await page.route('**/generated/art/index.json', route => route.fulfill({ json: {} }));
      await page.route('**/generated/content.json', async route => {
        const response = await route.fetch();
        const content = await response.json();
        const card = content.cards.find((item: { name: string }) => item.name === 'Elfnote Lucina');
        delete card.art;
        await route.fulfill({ response, json: content });
      });
    } else {
      await page.route('**/generated/art/**', route => route.fulfill({ status: 404, body: '' }));
    }
    await page.goto('/#glossary');
    await page.getByLabel('Search cards').fill('Elfnote Lucina');
    const thumbnail = page.getByRole('button', { name: 'View Elfnote Lucina', exact: true });
    await expect(thumbnail.locator('.study-card__placeholder')).toBeVisible();
    await expect(thumbnail.locator('.study-card__name')).toHaveText('Elfnote Lucina');
    await expect(thumbnail.locator('img')).toHaveCount(0);
    await expect.poll(() => thumbnail.evaluate(element => getComputedStyle(element, '::after').content)).not.toContain('Expand artwork');
    await thumbnail.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Elfnote Lucina' });
    await expect(dialog.locator('.dialog-art .study-card__placeholder')).toBeVisible();
    await expect(dialog.locator('.dialog-art .study-card__name')).toHaveText('Elfnote Lucina');
    await expect(dialog.locator('.card-effect')).not.toBeEmpty();
    await page.keyboard.press('Escape');
    await expect(thumbnail).toBeFocused();
  });
}


test('local artwork decodes in the expanded dialog when available', async ({ page }) => {
  test.skip(!existsSync('public/generated/art/13597785.jpg'), 'Local Omega artwork is not available');
  await page.route('**/local-study/index.json', route => route.fulfill({ json: {} }));
  await page.route('**/local-study/faces/index.json', route => route.fulfill({ json: {} }));
  await page.goto('/#glossary');
  await page.getByLabel('Search cards').fill('Elfnote Lucina');
  const thumbnail = page.getByRole('button', { name: 'View Elfnote Lucina', exact: true });
  await thumbnail.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Elfnote Lucina' });
  await expect(dialog.getByRole('heading', { name: 'Elfnote Lucina', exact: true })).toBeVisible();
  const image = dialog.locator('.dialog-art img.study-card__art');
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('alt', '');
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
  await expect(image).toHaveAttribute('src', '/generated/art/13597785.jpg');
});

test('frequency appears first and is available as a category filter', async ({ page }) => {
  await page.goto('/#glossary');
  await page.getByLabel('Search cards').fill('Elfnote Lucina');
  await page.getByLabel('Category').selectOption('frequency');
  const row = page.getByRole('article', { name: 'Elfnote Lucina' });
  await expect(row.locator('.glossary-category h4').first()).toHaveText('Frequency');
  await expect(row.locator('.glossary-category-frequency li')).toHaveCount(3);
  await expect(page.locator('.glossary-legend')).toContainText('across copies');
});
