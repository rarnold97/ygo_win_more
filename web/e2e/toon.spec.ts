import { test, expect } from "@playwright/test";

test("changes variant without leaking evidence", async ({ page }) => {
  await page.goto("/#guide/toon/variants/tri-brigade");
  await expect(page.getByRole("heading", { name: "Variants" })).toBeVisible();
  const picker = page.getByLabel("Reference list");
  const compare = page.getByLabel("Compare against");
  await expect(picker.locator("option")).toHaveCount(3);
  await expect(compare.locator('option[value="hank"]')).toHaveCount(0);
  const rates = page.locator("#variants .usage-report").first();
  await expect(rates).toContainText("22 / 22");
  await expect(page.locator("#sample")).toContainText("22 Tri-Brigade");
  await expect(page.locator("#sample")).toContainText(
    "excluded the Lunalight hybrid",
  );
  const before = await rates.textContent();
  await compare.selectOption("trif-toon-51");
  await expect(page.locator(".copy-diff").first()).toBeVisible();
  expect(await rates.textContent()).toBe(before);
  await page.getByRole("link", { name: "Pure Toon", exact: true }).click();
  await expect(picker).toHaveValue("trif-toon-51");
  await expect(compare).toHaveValue("");
  await expect(page.locator("#variants")).toContainText(
    "Inclusion unavailable",
  );
  await expect(page.locator(".route-index")).not.toContainText("Kitt");
  await expect(
    page.getByRole("link", { name: "Combo lab", exact: true }),
  ).toHaveAttribute("href", "#guide/toon/combos/pure");
  await page.goBack();
  await expect(page).toHaveURL(/variants\/tri-brigade$/);
  await expect(rates).toContainText("22 / 22");
  await expect(page.locator(".route-index")).toContainText("Kitt");
});

for (const width of [390, 1280])
  test("library fallback and Toon exports at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const failedScans = new Set<string>();
    await page.route("**/local-study/index.json", route => route.fulfill({ json: {
      "45536531": { scan: "/local-study/scans/45536531.png" },
      "97556336": { scan: "/local-study/scans/97556336.png" },
    } }));
    await page.route("**/local-study/scans/*.png", async route => {
      const path = new URL(route.request().url()).pathname;
      await route.abort();
      failedScans.add(path);
    });
    await page.route("**/generated/art/**", (route) => route.abort());
    await page.goto("/");
    const tiles = page.locator(".playbook-tile");
    await expect(tiles).toHaveCount(2);
    for (const tile of await tiles.all()) {
      const art = tile.locator(".ace-art");
      await art.scrollIntoViewIfNeeded();
      await expect(art).toBeVisible();
      const id = (await tile.locator("strong").textContent())?.trim() === "Toon" ? "45536531" : "97556336";
      await expect.poll(() => failedScans.has(`/local-study/scans/${id}.png`)).toBe(true);
      await expect(art).toContainText(/\S/);
      await expect(art.locator("img")).toHaveCount(0);
      await expect(tile.locator("strong")).toBeVisible();
    }
    await page.locator('a[href="#guide/toon/overview"]').click();
    await page.getByRole("link", { name: "Pure Toon", exact: true }).click();
    await expect(page.getByLabel("Reference list")).toHaveValue("trif-toon-51");
    await page.getByRole("button", { name: "Show YDKE" }).click();
    await expect(page.getByLabel("Paste YDK or YDKE")).toHaveValue(
      /^ydke:\/\/.+!.+!.+!$/,
    );
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download YDK" }).click();
    expect((await download).suggestedFilename()).toBe("trif-toon-51.ydk");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

test("Kitt stays readable but flags the New Haven package before hand entry", async ({
  page,
}) => {
  await page.goto("/#guide/toon/combos/tri-brigade");
  await page
    .locator(".route-index")
    .getByRole("button", { name: /Kitt plus/ })
    .click();
  await expect(page.locator("#combos")).toContainText(
    "Missing extra prerequisite: Crowned Siclavee",
  );
  await page
    .getByLabel("Reference list")
    .selectOption("ygm-6b08fc8ea535b5f69688f289");
  await expect(page.locator("#combos")).not.toContainText(
    "Missing extra prerequisite",
  );
  await expect(
    page.locator('.route-index [aria-pressed="true"]'),
  ).toContainText("Kitt plus");
});

test("distinguishes known empty Side from unavailable inclusion", async ({
  page,
}) => {
  await page.route("**/generated/study.json", (route) =>
    route.fulfill({
      json: {
        samples: [
          {
            guide_id: "toon",
            variant_id: "tri-brigade",
            zone: "side",
            denominator: 1,
            cutoff: "2026-12-19",
          },
          {
            guide_id: "toon",
            variant_id: "pure",
            zone: "side",
            denominator: 0,
            cutoff: "2026-12-19",
          },
        ],
        usage: [],
      },
    }),
  );
  await page.goto("/#guide/toon/variants/tri-brigade");
  const side = page
    .locator("#variants .usage-report")
    .filter({ hasText: "SIDE" });
  await expect(side).toContainText("1 finish through 2026-12-19");
  await side.locator("summary").click();
  await expect(side).toContainText("No cards observed");
  await page.getByRole("link", { name: "Pure Toon", exact: true }).click();
  await expect(side).toContainText("Inclusion unavailable");
});

test("unsafe guide citations do not become links", async ({ page }) => {
  await page.route("**/generated/content.json", async (route) => {
    const data = await (await route.fetch()).json();
    for (const s of data.sources) s.url = "http://127.1/private";
    await route.fulfill({ json: data });
  });
  await page.goto("/#guide/toon/sources");
  await expect(page.locator(".source-list details").first()).toBeVisible();
  await expect(page.locator('.source-list a[href*="private"]')).toHaveCount(0);
});
