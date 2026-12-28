import { test, expect } from "@playwright/test";

for (const width of [1280, 390]) {
  test(`flow starts at its entry at readable zoom (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/#overview");
    await page.getByRole("link", { name: "Combo lab", exact: true }).click();
    if (width < 640) await page.getByRole("button", { name: "Card flow" }).click();
    const flow = page.locator(".react-flow").first();
    await flow.scrollIntoViewIfNeeded();
    await expect(flow.locator(".react-flow__node").first()).toBeInViewport();
    const zoom = await flow.locator(".react-flow__viewport").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
    expect(zoom).toBeCloseTo(1.1);
    await flow.getByRole("button", { name: /zoom in/i }).click();
    await expect.poll(() => flow.locator(".react-flow__viewport").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)).toBeGreaterThan(1.1);
    const viewport = flow.locator(".react-flow__viewport");
    const beforePan = await viewport.evaluate((el) => getComputedStyle(el).transform);
    const bounds = (await flow.boundingBox())!;
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width / 2 + 45, bounds.y + bounds.height / 2 + 35, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => viewport.evaluate((el) => getComputedStyle(el).transform)).not.toBe(beforePan);
    await flow.getByRole("button", { name: /fit view/i }).click();
    await expect.poll(() => viewport.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)).toBeLessThan(1.1);
    const framed = await flow.evaluate((el) => {
      const frame = el.getBoundingClientRect();
      return Array.from(el.querySelectorAll('.react-flow__node')).every((node) => {
        const box = node.getBoundingClientRect();
        return box.left >= frame.left - 1 && box.right <= frame.right + 1 && box.top >= frame.top - 1 && box.bottom <= frame.bottom + 1;
      });
    });
    expect(framed).toBe(true);
    await page.locator(".route-index").getByRole("button", { name: /Lucina → S:P/ }).click();
    if (width < 640) await page.getByRole("button", { name: "Card flow" }).click();
    await page.getByLabel("Phase").selectOption("All phases");
    const nextFlow = page.locator(".react-flow").first();
    await expect(nextFlow.locator(".react-flow__node")).toHaveCount(12);
    await nextFlow.scrollIntoViewIfNeeded();
    await expect(nextFlow.locator(".react-flow__node").first()).toBeInViewport();
    await expect.poll(() => nextFlow.locator(".react-flow__viewport").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)).toBeCloseTo(1.1);
  });
}

for (const width of [1280, 390]) {
  test(`home catalogue navigation (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await page.getByRole("link", { name: /Replays and lessons/ }).click();
    await expect(page.getByRole("heading", { name: "Replay and lesson library" })).toBeVisible();
    await expect(page.getByLabel("Search catalogue")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.goto("/#lessons");
    await expect(page.getByRole("heading", { name: "Replay and lesson library" })).toBeVisible();
  });
}
