import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/generated/content.json", async (route) => {
    const response = await route.fetch();
    const content = await response.json();
    content.guides = content.guides.filter((g: { id: string }) => g.id === "trif-medius");
    content.guides.push({
      ...content.guides[0],
      id: "toon",
      title: "Toon",
      aliases: ["Cartoon"],
      hero_cards: [],
      variants: [{ id: "brigade", title: "Brigade", aliases: ["Tri-Brigade"] }],
    });
    await route.fulfill({ response, json: content });
  });
});

test("searches deck and variant aliases", async ({ page }) => {
  await page.goto("/");
  const filter = page.getByRole("searchbox");
  for (const query of ["Cartoon", "  tRi-BrIgAdE "]) {
    await filter.fill(query);
    await expect(
      page
        .getByRole("link", { name: /Toon/, exact: false })
        .filter({ hasText: "Toon" })
        .and(page.locator('a[href^="#guide/"]')),
    ).toHaveCount(1);
    await expect(page.getByRole("link", { name: /Medius/ })).toHaveCount(0);
  }
  await filter.fill("   ");
  await expect(page.getByRole("link", { name: /Medius/ })).toBeVisible();
  await filter.fill("not-a-deck");
  await expect(page.getByText("No matching playbooks")).toBeVisible();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(filter).toHaveValue("");
});

test("invalid deep link", async ({ page }) => {
  for (const path of [
    "unknown/overview",
    "toon/not-real",
    "toon/overview/no-variant",
    "%ZZ/overview",
  ]) {
    await page.goto("/#guide/" + path);
    await expect(
      page.getByRole("link", { name: "Back to library" }),
    ).toBeVisible();
  }
});

for (const width of [390, 1280])
  test(`keyboard and history at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/#library");
    await page.locator('a[href="#guide/toon/overview"]').focus();
    await page.keyboard.press("Enter");
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Toon", exact: true }),
    ).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("searchbox")).toBeVisible();
    await page.goForward();
    await expect(
      page.getByRole("heading", { name: "Toon", exact: true }),
    ).toBeVisible();
  });

test("announces the filtered collection and restores it on Clear", async ({
  page,
}) => {
  await page.goto("/");
  const collection = page.getByRole("region", { name: "Published playbooks" });
  await page
    .getByRole("searchbox", { name: "Filter playbooks" })
    .fill("brigade");
  await expect(collection.getByRole("status")).toHaveText("1 of 2 playbooks");
  await expect(collection.getByRole("link", { name: /Toon/ })).toHaveCount(1);
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(collection.getByRole("link")).toHaveCount(2);
});

test('local citations remain identifiable without a filesystem path', async ({ page }) => {
  await page.goto('/#guide/trif-medius/sources');
  const source = page.locator('#source-trif-yt-ars-magna');
  await source.locator('summary').click();
  await expect(source.getByText('Source ID: trif-yt-ars-magna')).toBeVisible();
  await expect(source).not.toContainText('video_transcripts');
});

test("reselecting a stable section link scrolls back to its target", async ({
  page,
}) => {
  await page.goto("/#guide/toon/combos/brigade");
  const link = page.getByRole("link", { name: "Combo lab", exact: true });
  await expect(link).toHaveAttribute("href", "#guide/toon/combos/brigade");
  await page.locator("#sources").scrollIntoViewIfNeeded();
  await expect(page.locator("#combos h2").first()).not.toBeInViewport();
  await link.click();
  await expect(page.locator("#combos h2").first()).toBeInViewport();
});

test('Back restores the library position of a tile below the fold', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 460 });
  await page.goto('/#library');
  const tile = page.getByRole('region', { name: 'Published playbooks' }).getByRole('link', { name: /Toon/ });
  await expect(tile).toBeVisible();
  await expect(tile).not.toBeInViewport();
  await tile.scrollIntoViewIfNeeded();
  const departure = page.evaluate(() => new Promise<number>(resolve => {
    window.addEventListener('click', () => resolve(window.scrollY), { capture: true, once: true });
  }));
  await tile.click();
  expect(await departure).toBeGreaterThan(100);
  await expect(page.getByRole('heading', { name: 'Toon', exact: true })).toBeVisible();
  await page.goBack();
  await expect(tile).toBeVisible();

  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(await departure, -1);
});

test('Back restores the departure position after switching guides with the picker', async ({ page }) => {
  await page.goto('/#guide/trif-medius/combos');
  const combos = page.locator('#combos');
  await expect(combos).toBeInViewport();
  await combos.evaluate(section => window.scrollBy({ top: section.getBoundingClientRect().top + 500, behavior: 'instant' }));
  const departure = await page.evaluate(() => window.scrollY);
  await page.getByRole('combobox', { name: 'Select guide' }).selectOption('toon');
  await expect(page.getByRole('heading', { name: 'Toon', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#guide\/trif-medius\/combos$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(departure, -1);
});

test("isolates practice and preserves glossary return", async ({ page }) => {
  const oldProgress = '["s1"]';
  await page.addInitScript(
    (old) => localStorage.setItem("practice:1:shared", old),
    oldProgress,
  );
  await page.route("**/generated/content.json", async (route) => {
    const response = await route.fetch();
    const content = await response.json();
    content.guides = content.guides.filter((g: { id: string }) => g.id === "trif-medius");
    const guide = content.guides[0];
    guide.version = "1";
    guide.combos[0].id = "shared";
    content.guides.push({ ...guide, id: "toon", title: "Toon", deck_ids: [] });
    await route.fulfill({ response, json: content });
  });
  await page.route("**/generated/replays.json", async (route) => {
    const response = await route.fetch();
    const bundle = await response.json();
    bundle.replays[0].combo_id = "shared";
    await route.fulfill({ response, json: bundle });
  });
  await page.route("**/generated/findings.json", (route) =>
    route.fulfill({
      json: ["toon", "trif-medius"].map((id) => ({
        guide_id: id,
        record_id: "shared",
        code: "content-review",
        message: id + " review",
      })),
    }),
  );
  await page.goto("/#combos");
  await expect(page.locator("#overview")).toContainText("2026-10-28");
  await expect(page.locator("#combos")).toContainText("trif-medius review");
  await expect(page.locator("#combos")).not.toContainText("toon review");
  await page.getByRole("button", { name: "Step list", exact: true }).click();
  await expect(page.getByLabel("Practised s1", { exact: true })).toBeChecked();
  await page.getByLabel("Compare against").selectOption("hank");
  await page.locator(".hand-helper summary").click();
  await page.getByLabel("Find cards").fill("Lucina");
  await page.locator(".hand-search button").first().click();
  const search = page.getByLabel("Search combo routes");
  await search.fill("Lucina");
  await expect(search).toHaveValue("Lucina");
  const departure = page.evaluate(
    () =>
      new Promise<number>((resolve) =>
        window.addEventListener("click", () => resolve(scrollY), {
          once: true,
          capture: true,
        }),
      ),
  );
  await page.getByRole("link", { name: "Card Glossary" }).click();
  await expect(
    page.getByRole("heading", { name: "Card Glossary" }),
  ).toBeInViewport();
  await page.goBack();
  await expect(search).toHaveValue("Lucina");
  await expect(page.locator(".hand-helper summary")).toContainText(
    "1 selected",
  );
  await expect
    .poll(() => page.evaluate(() => scrollY))
    .toBeCloseTo(await departure, -1);
  await page.locator("#engines button").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.evaluate(() => (location.hash = "#guide/toon/combos"));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(search).toHaveValue("");
  await expect(page.locator(".hand-helper summary")).toContainText(
    "0 selected",
  );
  await expect(page.getByRole("region", { name: "Interactive combo replay", includeHidden: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download YDK" })).toHaveCount(
    0,
  );
  await expect(page.getByLabel("Paste YDK or YDKE")).toBeVisible();
  await page.getByRole("button", { name: "Step list", exact: true }).click();
  await expect(
    page.getByLabel("Practised s1", { exact: true }),
  ).not.toBeChecked();
  expect(
    await page.evaluate(() => localStorage.getItem("practice:toon:1:shared")),
  ).toBe("[]");
  expect(
    await page.evaluate(() => localStorage.getItem("practice:1:shared")),
  ).toBe(oldProgress);
  await page.goBack();
  await expect(page.getByLabel("Compare against")).toHaveValue("");
  await expect(search).toHaveValue("");
  await page.getByRole("button", { name: "Step list", exact: true }).click();
  await expect(page.getByLabel("Practised s1", { exact: true })).toBeChecked();
});

test('library art keeps its size while a portrait manifest loads', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 460 });
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/local-study/index.json', async route => { await ready; await route.fulfill({ json: { '97556336': { scan: '/local-study/scans/97556336.png' } } }); });
  await page.route('**/local-study/scans/97556336.png', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600"/></svg>' }));
  await page.goto('/#library');
  const art = page.getByRole('link', { name: /Medius/ }).locator('.ace-art');
  await expect(art.locator('.study-card__placeholder')).toBeVisible();
  const before = await art.boundingBox();
  release();
  const image = art.locator('img');
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
  const after = await art.boundingBox();
  expect(after!.height).toBeCloseTo(before!.height, 0);
  await expect(image).toHaveCSS('object-fit', 'cover');
  const filled = (await image.boundingBox())!;
  expect(filled.height).toBeCloseTo(after!.height, 0);
  expect(filled.width).toBeCloseTo(after!.width - 1, 0);
});
