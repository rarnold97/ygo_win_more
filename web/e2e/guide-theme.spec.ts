import { test, expect } from "@playwright/test";

for (const [width, height] of [[1440, 900], [850, 900], [390, 844]]) {
  test(`hero keeps the folio palette and actions in view at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.goto("/#guide/trif-medius/overview");
    await expect(page.locator(".hero h1")).toBeVisible();
    await expect(page.locator("html")).toHaveCSS("background-color", "rgb(13, 14, 20)");
    const action = page.locator(".hero-actions .primary");
    await expect(action).toHaveCSS("background-color", "rgb(212, 175, 55)");
    await expect(action).toHaveCSS("color", "rgb(13, 14, 20)");
    for (const item of await page.locator(".hero h1, .hero-actions a").all()) {
      expect(await item.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= innerWidth && el.scrollWidth <= el.clientWidth;
      })).toBe(true);
    }
    await page.screenshot({ path: testInfo.outputPath(`hero-${width}.png`) });
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await expect(skip).toHaveCSS("outline-style", "solid");
    await expect(page.locator(".hero")).toHaveCSS("border-bottom-color", "rgba(212, 175, 55, 0.3)");
    if (width === 390) {
      expect(await page.locator(".hero").evaluate((el) => getComputedStyle(el, "::before").backgroundImage)).toContain("guide-sigil");
      const navLink = page.locator(".sidebar nav a").first();
      await navLink.focus();
      await expect(navLink).toHaveCSS("outline-offset", "-2px");
    }
    await action.hover();
    await expect(action).toHaveCSS("background-color", "rgb(106, 76, 147)");
  });
}

test("spell accent survives missing artwork", async ({ page }) => {
  await page.route("**/generated/art/**", (route) => route.abort());
  await page.goto("/#glossary");
  const spell = page.locator('.glossary .card-tile[data-card-type="Spell"]').first();
  await spell.scrollIntoViewIfNeeded();
  const fallback = spell.locator(".card-placeholder");
  await expect(fallback).toBeVisible();
  await expect(fallback).toHaveText(/\S/);
  await expect(spell).toHaveAccessibleName(/^View .+/);
  await expect(fallback).toHaveCSS("border-left-color", "rgb(29, 158, 116)");
  await expect(fallback).toHaveCSS("border-left-width", "3px");
});

test("combo controls retain selected and keyboard focus cues", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#overview");
  await page.getByRole("link", { name: "Combo lab", exact: true }).click();
  const route = page.locator('.route-index button[aria-pressed="true"]').first();
  await page.keyboard.press("Tab");
  await route.focus();
  await expect(route).toHaveCSS("outline-offset", "-2px");
  const replay = page.getByRole("region", { name: "Interactive combo replay" });
  const practice = replay.getByRole("button", { name: "Practice", exact: true });
  await practice.click();
  await page.keyboard.press("Tab");
  await practice.focus();
  await expect(practice).toHaveAttribute("aria-pressed", "true");
  await expect(practice).toHaveCSS("outline-color", "rgb(212, 175, 55)");
  await expect(practice).toHaveCSS("box-shadow", /inset/);
  await page.getByRole("button", { name: "Card flow", exact: true }).click();
  const control = page.locator(".react-flow__controls-button").first();
  await expect(control).toHaveCSS("background-color", "rgb(24, 26, 38)");
});

test("library tiles inherit the Shadow Realm palette", async ({ page }) => {
  await page.goto("/");
  const tile = page.locator(".playbook-tile").first();
  await expect(tile).toHaveCSS("background-color", "rgb(24, 26, 38)");
  await expect(tile.locator(".tile-action")).toHaveCSS("color", "rgb(212, 175, 55)");
  await expect(tile.locator(".ace-art")).toHaveCSS("background-image", /rgb\(106, 76, 147\)/);
});
