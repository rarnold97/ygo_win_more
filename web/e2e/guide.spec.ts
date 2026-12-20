import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("post-banlist guide and deck import", async ({ page }) => {
  await page.goto("/#overview");
  await expect(
    page.getByRole("heading", { name: "Medius / Power Patron", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Post-banlist strategy", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: /Post-banlist strategy.*October 19/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Combo lab", exact: true }).click();
  await expect(
    page
      .getByRole("heading", {
        name: "Lucina alone → Theorealized Medius",
        exact: true,
      })
      .first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Historical study", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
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

test("mobile shows the dated guide without page overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#overview");
  await page.getByRole("link", { name: "Combo lab", exact: true }).click();
  await expect(
    page
      .getByRole("heading", {
        name: "Lucina alone → Theorealized Medius",
        exact: true,
      })
      .first(),
  ).toBeVisible();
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
  await page.goto("/#overview");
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
  await page.goto("/#guide/other/overview");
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

test("checks the sole reference list before any picker interaction", async ({ page }) => {
  const content = JSON.parse(await readFile("../tests/fixtures/other-guide.json", "utf8"));
  content.cards.push({ id: 2, name: "Synthetic Payoff" });
  content.decks = [{ id: "scholars", title: "Scholars", main: [1], extra: [], side: [] }];
  content.guides[0].deck_ids = ["scholars"];
  content.guides[0].combos[0].deck_requirements = { extra: [2] };
  await page.route("**/generated/content.json", route => route.fulfill({ json: content }));

  await page.goto("/#guide/other/combos");
  await expect(page.getByLabel("Reference list")).toHaveValue("scholars");
  await page.locator(".hand-helper summary").click();
  await page.getByRole("button", { name: "Synthetic Scholar +", exact: true }).click();
  await expect(page.locator("#combos")).toContainText("Missing extra prerequisite: Synthetic Payoff");
});

test("card details are keyboard-modal", async ({ page }) => {
  await page.goto("/#overview");
  await page
    .getByRole("button", { name: "View Elfnote Lucina", exact: true })
    .first()
    .click();
  await expect(page.locator("dialog:modal")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

// A guide without reviewed combos must not inherit the launch tutorial.
test("empty guide keeps its explicit empty state", async ({ page }) => {
  const content = JSON.parse(
    await readFile("public/generated/content.json", "utf8"),
  );
  content.guides.find((guide: { id: string }) => guide.id === "trif-medius").combos = [];
  await page.route("**/generated/content.json", (r) =>
    r.fulfill({
      contentType: "application/json",
      body: JSON.stringify(content),
    }),
  );
  await page.goto("/#overview");
  await page.getByRole("link", { name: "Combo lab", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "No verified post-banlist combo routes yet.",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Interactive combo replay" }),
  ).toHaveCount(0);
});
