import { test, expect } from "@playwright/test";

for (const width of [1440, 390]) {
  for (const route of ["/#guide/trif-medius/combos", "/#lessons"]) {
    test(`companion only ${route} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.route("**/api/duel/lessons", route => route.abort());
      await page.goto(route);
      await expect(page.getByRole("region", { name: "Interactive combo replay", includeHidden: true })).toHaveCount(0);
      await expect(page.getByText("Watch opening")).toHaveCount(0);
      await expect(page.getByText("Close Watch")).toHaveCount(0);
      await expect(page.getByText("Next action")).toHaveCount(0);
      await expect(page.getByText(/static opening watch/i)).toHaveCount(0);
      if (route.endsWith("lessons")) await expect(page.getByRole("link", { name: "Open guide" }).first()).toBeVisible();
      else await expect(page.locator(".route-index")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}

test("Open guide selects its route once and preserves subsequent edits after glossary Back", async ({ page }) => {
  await page.goto("/#guide/trif-medius/combos");
  const routes = page.locator(".route-index");
  await routes.getByRole("button", { name: /Lucina → S:P → Number 90/ }).click();
  await page.getByText("Opening-hand helper").click();
  await page.getByLabel("Find cards").fill("Lucina");
  await page.locator(".hand-search").getByRole("button", { name: /Elfnote Lucina/ }).click();
  await page.getByLabel("Search combo routes").fill("Number 90");
  await page.getByRole("link", { name: "Duel lessons", exact: true }).click();
  await page.getByRole("link", { name: "Open guide", exact: true }).first().click();
  await expect(page).toHaveURL(/#guide\/trif-medius\/combos$/);
  await expect(routes.getByRole("button", { name: /Lucina alone → Theorealized Medius/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Find cards")).toHaveValue("");
  await expect(page.getByLabel("Search combo routes")).toHaveValue("");
  await expect(page.locator(".hand-helper summary")).toContainText("0 selected");
  await routes.getByRole("button", { name: /Lucina → S:P → Number 90/ }).click();
  await page.getByLabel("Find cards").fill("Lucina");
  await page.locator(".hand-search").getByRole("button", { name: /Elfnote Lucina/ }).click();
  await page.getByLabel("Search combo routes").fill("Lucina");
  await page.getByRole("link", { name: "Card Glossary", exact: true }).click();
  await page.goBack();
  await expect(page.getByLabel("Find cards")).toHaveValue("Lucina");
  await expect(page.getByLabel("Search combo routes")).toHaveValue("Lucina");
  await expect(page.locator(".hand-helper summary")).toContainText("1 selected");
  await expect(routes.getByRole("button", { name: /Lucina → S:P → Number 90/ })).toHaveAttribute("aria-pressed", "true");
});

test("Open guide does not expose a route excluded from current recommendations", async ({ page }) => {
  await page.route("**/generated/content.json", async (route) => {
    const response = await route.fetch();
    const content = await response.json();
    const guide = content.guides.find((item: { id: string }) => item.id === "trif-medius");
    guide.combos.find((item: { id: string }) => item.id === "lucina-to-theorealized-medius").legality = "historical";
    await route.fulfill({ response, json: content });
  });
  await page.goto("/#lessons");
  await page.getByRole("link", { name: "Open guide", exact: true }).first().click();
  await expect(page).toHaveURL(/#guide\/trif-medius\/combos$/);
  await expect(page.locator(".route-index").getByRole("button", { name: /Lucina alone → Theorealized Medius/ })).toHaveCount(0);
});

for (const modifier of ["Meta", "Control"] as const) {
  test(`${modifier}-clicking Open guide leaves the original guide edits untouched`, async ({ page }) => {
    await page.goto("/#guide/trif-medius/combos");
    const routes = page.locator(".route-index");
    await routes.getByRole("button", { name: /Lucina → S:P → Number 90/ }).click();
    await page.getByLabel("Search combo routes").fill("Number 90");
    await page.getByRole("link", { name: "Duel lessons", exact: true }).click();
    const link = page.getByRole("link", { name: "Open guide", exact: true }).first();
    await expect(link).toHaveAttribute("href", /#guide\/trif-medius\/combos$/);
    const intercepted = await link.evaluate((element, key) => {
      let preventedByApp = true;
      document.addEventListener("click", event => { preventedByApp = event.defaultPrevented; event.preventDefault(); }, { once: true });
      element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: key === "Meta", ctrlKey: key === "Control" }));
      return preventedByApp;
    }, modifier);
    expect(intercepted).toBe(false);
    await expect(page).toHaveURL(/#lessons$/);
    await page.goBack();
    await expect(page.getByLabel("Search combo routes")).toHaveValue("Number 90");
    await expect(routes.getByRole("button", { name: /Lucina → S:P → Number 90/ })).toHaveAttribute("aria-pressed", "true");
  });
}

for (const width of [1440, 390]) {
  test(`companion availability and opening portrait at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const card = { id: 13597785, name: "Elfnote Lucina", text: "Live opening effect", position: 0 };
    const lesson = { id: "lucina", title: "Lucina lesson", objective: "Study the opening", scope: "Fixed setup", sources: [], hand: [card], training: "Training", guideId: "trif-medius", comboId: "lucina-to-theorealized-medius", availability: "ready", context: { format: "TCG Advanced", date: "2026-10-28", banlist: "October" } };
    let available = false;
    await page.route("**/api/duel/lessons", route => route.fulfill({ json: { version: 1, source: available ? "ready" : "busy", lessons: [{ ...lesson, hand: available ? [card] : [], availability: available ? "ready" : "source_unavailable" }] } }));
    await page.goto("/#lessons");
    const row = page.locator(".duel-lesson").filter({ hasText: "Lucina lesson" });
    await expect(row.getByRole("button", { name: "Watch", exact: true })).toBeDisabled();
    available = true;
    await page.getByRole("button", { name: "Retry" }).click();
    const watch = row.getByRole("button", { name: "Watch", exact: true });
    await expect(watch).toBeEnabled();
    await expect(row.getByText(/Current legality not verified/)).toBeVisible();
    const heading = page.locator(".duel-lessons > h2");
    expect(await heading.evaluate(el => parseFloat(getComputedStyle(el).borderBottomWidth))).toBeGreaterThan(0);
    const gap = await row.locator(".duel-actions").evaluate(el => parseFloat(getComputedStyle(el).gap));
    expect(gap).toBeGreaterThan(0);
    expect(await page.locator(".duel-lessons").evaluate(el => parseFloat(getComputedStyle(el).paddingLeft))).toBeGreaterThan(0);
    const tile = row.getByRole("button", { name: "Inspect Elfnote Lucina" });
    const tileWidth = (await tile.boundingBox())!.width;
    await tile.click();
    const dialog = page.getByRole("dialog", { name: "Elfnote Lucina" });
    await expect(dialog.getByText("Live opening effect").first()).toBeVisible();
    expect((await dialog.locator(".study-card--preview").boundingBox())!.width).toBeGreaterThan(tileWidth);
    await page.keyboard.press("Escape");
    await expect(tile).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("companion visible-card inspector survives broken artwork", async ({ page }) => {
  const card = { id: 13597785, name: "Elfnote Lucina", text: "Visible engine effect", position: 1 };
  const lesson = { id: "lucina", title: "Lucina lesson", objective: "Study the opening", scope: "Fixed setup", sources: [], hand: [card], training: "Training", guideId: null, comboId: null };
  await page.route("**/local-study/index.json", route => route.fulfill({ json: {} }));
  await page.route("**/local-study/faces/index.json", route => route.fulfill({ json: {} }));
  await page.route("**/generated/art/**", route => route.fulfill({ status: 404, body: "" }));
  await page.route("**/api/duel/lessons", route => route.fulfill({ json: { version: 1, lessons: [lesson] } }));
  await page.route("**/api/duel/sessions", route => route.fulfill({ json: { sessionId: "session", revision: 0, lessonId: "lucina", mode: "practice", state: "guided", step: 0, total: 1, board: { zones: [{ side: 0, location: 4, slot: 0, count: 1, cards: [card] }] }, chain: [], history: [], prompt: null, message: "" } }));
  const artFailure = page.waitForResponse(response => response.url().includes("/generated/art/13597785.") && response.status() === 404);
  await page.goto("/#lessons");
  await page.locator(".duel-lesson").filter({ hasText: "Lucina lesson" }).getByRole("button", { name: "Practice", exact: true }).click();
  const player = page.getByRole("region", { name: "Duel player" });
  await player.getByRole("button", { name: "Inspect Elfnote Lucina", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Elfnote Lucina" });
  await artFailure;
  await expect(dialog.locator(".study-card__placeholder")).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Elfnote Lucina", exact: true })).toBeVisible();
  await expect(dialog.locator("img")).toHaveCount(0);
  await expect(dialog.getByText("Visible engine effect")).toBeVisible();
});
