import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("guide, historical boundaries, graph, deck import and exports", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Medius / Power Patron", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByText(/Tinia, Crystal Wing and Dawn Dragster are Forbidden/)
      .first(),
  ).toBeVisible();
  await page.screenshot({ path: "test-results/desktop.png" });
  await page.getByRole("link", { name: "Combo lab", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "Lucina alone · the full relay",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
  await page
    .getByRole("button", { name: "Current recommendations", exact: true })
    .click();
  await expect(
    page.getByText("No current-format routes certified."),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Historical study", exact: true })
    .click();
  await page.getByRole("button", { name: "Step list", exact: true }).click();
  const mark = page.getByRole("checkbox", {
    name: "Practised s1",
    exact: true,
  });
  await mark.check();
  await page.reload();
  await page.getByRole("button", { name: "Step list", exact: true }).click();
  await expect(mark).toBeChecked();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export SVG", exact: true }).click();
  const svg = await download;
  expect(svg.suggestedFilename()).toMatch(/\.svg$/);
  await svg.saveAs("test-results/combo.svg");
  expect(await readFile("test-results/combo.svg", "utf8")).toContain(
    "data:image/jpeg;base64,",
  );
  await page.getByRole("link", { name: "Decklists", exact: true }).click();
  await page.getByLabel("Paste YDK or YDKE").fill("ydke://AQAAAA==!!!");
  await page.getByRole("button", { name: "Import deck", exact: true }).click();
  await expect(
    page.getByText("Unknown card 1", { exact: true }).first(),
  ).toBeVisible();
  await page.getByLabel("Paste YDK or YDKE").fill("ydke://AA==!!!");
  await page.getByRole("button", { name: "Import deck", exact: true }).click();
  await expect(page.getByRole("alert").last()).toContainText("four bytes");
});

test("mobile defaults to readable steps and no page overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("link", { name: "Combo lab", exact: true }).click();
  await expect(page.locator(".step-list")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "test-results/mobile.png", fullPage: true });
});

test("denied storage still permits reading", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => {
      throw Error("denied");
    };
    Storage.prototype.setItem = () => {
      throw Error("denied");
    };
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Medius / Power Patron", exact: true }),
  ).toBeVisible();
});

test("another archetype uses the same renderer", async ({ page }) => {
  const fixture = await readFile("../tests/fixtures/other-guide.json", "utf8");
  await page.route("**/generated/content.json", (r) =>
    r.fulfill({ contentType: "application/json", body: fixture }),
  );
  await page.route("**/generated/findings.json", (r) =>
    r.fulfill({ contentType: "application/json", body: "[]" }),
  );
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Another archetype", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "A different strategy", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Trif’s sequencing", { exact: false }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Combo lab", exact: true }).click();
  await page.getByRole("button", { name: "Step list", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "Summon Synthetic Scholar",
      exact: true,
    }),
  ).toBeVisible();
});

test("card details are keyboard-modal", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "View Elfnote Lucina", exact: true })
    .first()
    .click();
  await expect(page.locator("dialog:modal")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("desktop graph starts with a readable phase", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Combo lab", exact: true }).click();
  await expect(page.getByLabel("Phase", { exact: true })).toHaveValue(
    "Opening",
  );
  await page
    .locator(".flow-frame")
    .screenshot({ path: "test-results/flow.png" });
});
