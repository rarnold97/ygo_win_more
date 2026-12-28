import { expect, test } from "@playwright/test";
import data from "../public/generated/content.json" with { type: "json" };

test("the library is lazy and all 13 lists open with ordered full faces", async ({
  page,
}) => {
  test.setTimeout(120000);
  const downloads: string[] = [];
  page.on("request", (request) => {
    if (/calculator[-/]|\.wasm/.test(request.url()))
      downloads.push(request.url());
  });
  await page.goto("/");
  const link = page.getByRole("link", { name: "Hypergeometric Calculator" });
  await expect(link).toBeVisible();
  expect(downloads).toEqual([]);
  await link.click();
  await expect(page.locator("[data-deck-id]")).toHaveCount(13);
  page.on("dialog", (dialog) => dialog.accept());
  for (const [i, deck] of data.decks.entries()) {
    if (i)
      await page
        .getByRole("button", { name: "Open deck", exact: true })
        .click();
    await page.locator('[data-deck-id="' + deck.id + '"]').click();
    await expect(
      page.getByRole("heading", { name: deck.title, exact: true }),
    ).toBeVisible();
    for (const section of ["main", "extra", "side"] as const) {
      const tiles = page.locator(
        '[data-section="' + section + '"] [data-passcode]',
      );
      expect(
        await tiles.evaluateAll((nodes) =>
          nodes.map((n) => Number(n.getAttribute("data-passcode"))),
        ),
      ).toEqual(deck[section]);
      await expect
        .poll(() =>
          tiles
            .locator("img")
            .evaluateAll(
              (images) =>
                images.filter(
                  (img) =>
                    img instanceof HTMLImageElement && img.naturalWidth > 0,
                ).length,
            ),
        )
        .toBe(deck[section].length);
    }
  }
  await expect(
    page
      .getByLabel("Opening odds")
      .getByText(/\d+\.\d{3}%/)
      .first(),
  ).toBeVisible({ timeout: 20000 });
  await page.getByRole("link", { name: "Back to library" }).click();
  await expect(link).toBeVisible();
});

test("paste non-guide cards, inspect odds, edit by keyboard, and keep unknown tiles", async ({
  page,
}) => {
  await page.goto("/#calculator");
  await page
    .getByLabel("Paste YDK or YDKE")
    .fill(
      "#main\n" +
        "55144522\n".repeat(3) +
        "46986414\n".repeat(37) +
        "!side\n4294967295",
    );
  await page.getByRole("button", { name: "Import deck" }).click();
  await expect(page.getByText("33.755%").first()).toBeVisible({
    timeout: 20000,
  });
  await expect(
    page.locator('[data-section="side"] [data-passcode]').first(),
  ).toContainText("4294967295");
  const tile = page.locator('[data-passcode="55144522"]').first();
  await tile.press("Enter");
  await expect(
    page.getByRole("columnheader", { name: "At most" }),
  ).toBeVisible();
  await tile.press("Delete");
  await page.locator(`[data-passcode="46986414"]`).first().press("+");
  await expect(page.getByText("23.718%").first()).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByText("33.755%").first()).toBeVisible();
  await page.getByRole("button", { name: "Open deck", exact: true }).click();
  await page.getByLabel("Paste YDK or YDKE").fill("broken");
  await page.getByRole("button", { name: "Import deck" }).click();
  await expect(page.getByRole("alert")).toContainText("Invalid");
  await page.getByRole("button", { name: "Return to deck" }).click();
  await expect(tile).toBeVisible();
});
test.describe("phone", () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 812 } });
  test("tap to add to Side, move to Main, undo, and inspect missing art", async ({
    page,
  }) => {
    await page.route("**/faces/55144522.*", (route) => route.abort());
    await page.goto("/#calculator");
    await page.getByRole("button", { name: "New deck", exact: true }).tap();
    await page.getByRole("button", { name: "Search", exact: true }).tap();
    await page.getByLabel("Search cards").fill("55144522");
    await page.getByRole("button", { name: "Add Pot of Greed to Side" }).tap();
    await page.getByRole("button", { name: /^Deck / }).tap();
    const tile = page.locator('[data-section="side"] [data-passcode]');
    await expect(tile).toContainText("Pot of Greed");
    await tile.tap();
    await page.getByRole("button", { name: "Move to Main" }).tap();
    await expect(
      page.locator('[data-section="main"] [data-passcode]'),
    ).toHaveCount(1);
    await page.getByRole("button", { name: "Undo", exact: true }).tap();
    await expect(tile).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375);
  });
});
