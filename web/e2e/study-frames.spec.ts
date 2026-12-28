import { expect, test } from '@playwright/test';

const short = { id: 42, name: 'Ash Blossom & Joyous Spring', text: 'A short effect.', position: 0 };
const long = { id: 43, name: 'Dark Rebellion Xyz Dragon, Four Heavenly Dragons', text: `${'This card can activate its effect during either player’s turn. '.repeat(24)}LAST EFFECT LINE`, position: 0 };
const scan = { id: 44, name: 'Effect Veiler', text: 'A scanned card.', position: 0 };
const lesson = { id: 'fixture', title: 'Offline fixture', objective: 'Inspect cards', scope: 'Fixed training setup', sources: [], hand: [short, long, scan], training: 'Fixed training openings', guideId: null, comboId: null };
const pixel = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="813" height="1185"><rect width="813" height="1185" fill="red"/><text x="20" y="80" font-size="40">COMPLETE TEST IMAGE</text></svg>');

for (const width of [1440, 375]) {
  for (const faces of [true, false]) {
    test(`equal opening tiles and readable inspection ${width}px faces=${faces}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(test.info().project.use.baseURL as string).origin) return route.abort();
        if (url.pathname === '/api/duel/lessons') return route.fulfill({ json: { version: 1, lessons: [lesson] } });
        if (url.pathname === '/local-study/index.json') return route.fulfill({ json: { '42': { illustration: '/local-study/illustrations/42.png' }, '43': { illustration: '/local-study/illustrations/43.png' }, '44': { scan: '/local-study/scans/44.png' } } });
        if (url.pathname === '/local-study/faces/index.json') return faces ? route.fulfill({ json: { '42': '/local-study/faces/42.0123456789abcdef.webp', '43': '/local-study/faces/43.0123456789abcdef.webp' } }) : route.fulfill({ status: 404 });
        if (url.pathname.startsWith('/local-study/frames/')) throw new Error('Unexpected frame request');
        if (url.pathname.startsWith('/local-study/')) return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: pixel });
        return route.continue();
      });
      await page.goto('/#lessons');
      const buttons = page.locator('.duel-opening button');
      await expect(buttons).toHaveCount(3);
      await page.evaluate(async () => { await document.fonts.ready; await Promise.all(Array.from(document.querySelectorAll<HTMLImageElement>('.duel-opening img'), image => image.decode())); });
      const rects = await buttons.evaluateAll(nodes => nodes.map(node => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }));
      console.log('opening rectangles', JSON.stringify(rects));
      await page.screenshot({ path: test.info().outputPath('opening.png'), fullPage: true });
      expect(Math.max(...rects.map(r => r.width)) - Math.min(...rects.map(r => r.width))).toBeLessThanOrEqual(1);
      expect(Math.max(...rects.map(r => r.height)) - Math.min(...rects.map(r => r.height))).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      for (const button of await buttons.all()) {
        const bounds = await button.locator('.study-card__name').evaluate(node => { const range = document.createRange(); range.selectNodeContents(node); const text = range.getBoundingClientRect(); const slot = node.getBoundingClientRect(); return { text: { left: text.left, right: text.right, top: text.top, bottom: text.bottom }, slot: { left: slot.left, right: slot.right, top: slot.top, bottom: slot.bottom } }; });
        expect(bounds.text.left).toBeGreaterThanOrEqual(bounds.slot.left - 1);
        expect(bounds.text.right).toBeLessThanOrEqual(bounds.slot.right + 1);
        expect(bounds.text.top).toBeGreaterThanOrEqual(bounds.slot.top - 1);
        expect(bounds.text.bottom).toBeLessThanOrEqual(bounds.slot.bottom + 1);
      }
      const slots = await buttons.locator('.study-card__name').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));
      expect(Math.max(...slots) - Math.min(...slots)).toBeLessThanOrEqual(1);
      for (const [index, button] of (await buttons.all()).entries()) {
        const face = button.locator('.study-card__face');
        await expect(face.locator('img')).toHaveCount(1);
        await expect(face).toHaveText('');
        const geometry = await face.evaluate(node => {
          const r = node.getBoundingClientRect();
          const img = node.querySelector('img')!;
          return { ratio: r.width / r.height, fit: getComputedStyle(img).objectFit,
            before: getComputedStyle(node, '::before').content, after: getComputedStyle(node, '::after').content };
        });
        expect(Math.abs(geometry.ratio - 813 / 1185)).toBeLessThan(0.01);
        expect(geometry.fit).toBe(faces || index === 2 ? 'contain' : 'cover');
        expect(['none', 'normal']).toContain(geometry.before);
        expect(['none', 'normal']).toContain(geometry.after);
      }
      await expect(buttons.nth(0).locator('img')).toHaveAttribute('src', faces ? '/local-study/faces/42.0123456789abcdef.webp' : '/local-study/illustrations/42.png');
      await expect(buttons.nth(2).locator('img')).toHaveAttribute('src', '/local-study/scans/44.png');
      await expect(buttons.nth(2).locator('.study-card--scan')).toHaveCount(1);
      const trigger = buttons.nth(1);
      await trigger.focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: long.name });
      await expect(dialog.getByRole('heading', { name: long.name, exact: true })).toHaveCount(1);
      await expect(dialog.getByText(long.text, { exact: true })).toHaveCount(1);
      const layout = await dialog.evaluate(node => {
        const portrait = node.querySelector('.study-card__face')!.getBoundingClientRect();
        const title = node.querySelector('.study-card__name')!.getBoundingClientRect();
        const effect = node.querySelector('.duel-card-text')!;
        return { portraitBottom: portrait.bottom, titleTop: title.top, titleBottom: title.bottom, effectTop: effect.getBoundingClientRect().top, selectable: getComputedStyle(effect).userSelect };
      });
      expect(layout.titleTop).toBeGreaterThanOrEqual(layout.portraitBottom - 1);
      expect(layout.effectTop).toBeGreaterThanOrEqual(layout.titleBottom - 1);
      expect(layout.selectable).not.toBe('none');
      await expect(dialog.getByRole('button', { name: 'Close card details' })).toBeFocused();
      const previewTitle = await dialog.locator('.study-card__name').evaluate(node => { const range = document.createRange(); range.selectNodeContents(node); const text = range.getBoundingClientRect(); const slot = node.getBoundingClientRect(); return { left: text.left - slot.left, right: slot.right - text.right, top: text.top - slot.top, bottom: slot.bottom - text.bottom }; });
      expect(previewTitle.left).toBeGreaterThanOrEqual(-1);
      expect(previewTitle.right).toBeGreaterThanOrEqual(-1);
      expect(previewTitle.top).toBeGreaterThanOrEqual(-1);
      expect(previewTitle.bottom).toBeGreaterThanOrEqual(-1);
      await dialog.evaluate(node => { node.scrollTop = node.scrollHeight; });
      const last = await dialog.getByText(long.text, { exact: true }).evaluate(node => { const range = document.createRange(); range.setStart(node.firstChild!, node.textContent!.length - 'LAST EFFECT LINE'.length); range.setEnd(node.firstChild!, node.textContent!.length); const r = range.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
      expect(last.top).toBeGreaterThanOrEqual(0);
      expect(last.bottom).toBeLessThanOrEqual(width === 375 ? 812 : 900);
      await page.screenshot({ path: test.info().outputPath('inspection.png'), fullPage: false });
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await buttons.nth(2).click();
      const scanDialog = page.getByRole('dialog', { name: scan.name });
      await expect(scanDialog.getByRole('heading', { name: scan.name, exact: true })).toHaveCount(1);
      await expect(scanDialog.getByText(scan.text, { exact: true })).toHaveCount(1);
      await page.screenshot({ path: test.info().outputPath('scan-inspection.png') });
      await page.keyboard.press('Escape');
    });
  }
}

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
