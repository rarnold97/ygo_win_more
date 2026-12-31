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
  const link = page.getByRole("link", { name: "Hypergeometric Calculator App", exact: true });
  await expect(link).toBeVisible();
  await expect(link.locator('svg[data-icon="calculator"]')).toBeVisible();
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
  await expect(link.locator('svg[data-icon="calculator"]')).toBeVisible();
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
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).tap();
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

test("resize between named editing panels, correct a passcode and reject invalid section drops", async ({
  page,
}) => {
  await page.goto("/#calculator");
  await page
    .getByLabel("Paste YDK or YDKE")
    .fill("#main\n4294967295\n46986414\n46986414\n#extra\n!side");
  await page.getByRole("button", { name: "Import deck" }).click();
  await page.setViewportSize({ width: 375, height: 812 });
  for (const name of ["Rules", "Effects", "Results"]) {
    const tab = page.getByRole("button", { name, exact: true });
    await expect(tab).toBeInViewport({ ratio: 1, timeout: 1000 });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-pressed", "true");
  }
  await page.getByRole("button", { name: /^Deck / }).click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('[data-passcode="4294967295"]').click();
  page.once("dialog", (dialog) => dialog.accept("55144522"));
  await page.getByRole("button", { name: "Correct ID" }).click();
  const pot = page.locator('[data-passcode="55144522"]');
  await pot.dragTo(page.locator('[data-section="extra"]'));
  await expect(page.getByRole("alert")).toContainText(
    "belongs in the main section",
  );
  await page.getByLabel("Custom hand size").fill("1");
  await expect(page.getByText("33.333%", { exact: true }).first()).toBeVisible({
    timeout: 15000,
  });
  await pot.dragTo(page.locator('[data-section="side"]'));
  await expect(
    page.locator('[data-section="side"] [data-passcode="55144522"]'),
  ).toBeVisible();
  await expect(page.getByText("33.333%", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByText("33.333%", { exact: true }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.getByText("33.333%", { exact: true })).toHaveCount(0);
});

test("a file preview preserves alternate passcodes through YDK and pasted YDKE", async ({
  page,
}) => {
  await page.goto("/#calculator");
  const source =
    "#main\n102380\n102381\n102382\n46986414\n46986414\n#extra\n54757758\n!side\n55144522\n";
  await page.locator(".calc-import .calc-drop input").setInputFiles({
    name: "alternate.ydk",
    mimeType: "text/plain",
    buffer: Buffer.from(source),
  });
  await expect(page.getByLabel("Paste YDK or YDKE")).toHaveValue(source);
  await page.getByRole("button", { name: "Import deck" }).click();
  await expect(
    page
      .getByLabel("Opening odds")
      .getByRole("button", { name: /Lava Golem.*×3.*100.000%/ }),
  ).toBeVisible({ timeout: 15000 });
  for (const format of ["YDK", "YDKE"]) {
    const download = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Export " + format, exact: true })
      .click();
    const chunks: Buffer[] = [];
    for await (const chunk of await (await download).createReadStream())
      chunks.push(chunk);
    const exported = Buffer.concat(chunks).toString();
    if (format === "YDK") {
      expect(exported).toContain(source);
      continue;
    }
    expect(exported).toMatch(/^ydke:\/\//);
    await page.getByRole("button", { name: "Open deck", exact: true }).click();
    await page.getByLabel("Paste YDK or YDKE").fill(exported);
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Import deck" }).click();
    await expect(
      page.getByRole("button", { name: "Recover previous" }),
    ).toBeVisible();
    expect(
      await page
        .locator("[data-passcode]")
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute("data-passcode")),
        ),
    ).toEqual([
      "102380",
      "102381",
      "102382",
      "46986414",
      "46986414",
      "54757758",
      "55144522",
    ]);
  }
});

test("a failed worker startup keeps the live deck available for retry", async ({
  page,
}) => {
  await page.route("**/calculator-worker.js", (route) => route.abort(), {
    times: 1,
  });
  await page.goto("/#calculator");
  await page.locator('[data-deck-id="alexander"]').click();
  const odds = page.getByLabel("Opening odds");
  await expect(odds.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(
    page.locator('[data-section="main"] [data-passcode]'),
  ).toHaveCount(40);
  await odds.getByRole("button", { name: "Retry" }).click();
  await expect(odds.getByText("33.755%").first()).toBeVisible({
    timeout: 20000,
  });
  await expect(odds.getByRole("button", { name: "Retry" })).toHaveCount(0);
});

test("manual copies require confirmation before a lossy YDK or YDKE download", async ({
  page,
}) => {
  await page.goto("/#calculator");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("New deck");
  await click("Rules");
  await click("Add manual entry");
  await click("Save rules");
  await expect(page.getByText("Rules saved")).toBeVisible({ timeout: 20000 });
  const warnings: string[] = [];
  const downloads: string[] = [];
  page.on("download", (download) =>
    downloads.push(download.suggestedFilename()),
  );
  page.on("dialog", async (dialog) => {
    warnings.push(dialog.message());
    if (warnings.length < 3) await dialog.dismiss();
    else await dialog.accept();
  });
  for (const format of ["YDK", "YDKE"]) {
    await click("Export " + format);
    expect(warnings.at(-1)).toContain(format);
    expect(warnings.at(-1)).toMatch(/1 manual copy.*passcode/i);
  }
  expect(downloads).toEqual([]);
  await click("Export YDKE");
  await expect.poll(() => downloads).toEqual(["deck.ydke"]);
  await expect(page.getByRole("button", { name: "Deck 1/0/0" })).toBeVisible();
});

test("monster type combines with search and includes hybrid monsters", async ({
  page,
}) => {
  await page.goto("/#calculator");
  await page.getByRole("button", { name: "New deck" }).click();
  const type = page.getByRole("combobox", { name: "Monster type" });
  await expect(type).toBeVisible({ timeout: 2000 });
  await page.getByLabel("Search cards").fill("Odd-Eyes Raging Dragon");
  const card = page.getByLabel("Preview Odd-Eyes Raging Dragon", {
    exact: true,
  });
  for (const label of ["Xyz", "Pendulum"]) {
    await type.selectOption({ label });
    await expect(card).toBeVisible();
  }
  for (const label of ["Synchro", "Fusion", "Link", "Ritual"]) {
    await type.selectOption({ label });
    await expect(card).toHaveCount(0);
  }
  await type.selectOption("");
  await expect(card).toBeVisible();
});

test("card zoom toggles by middle click without changing deck copies", async ({
  page,
}) => {
  await page.goto("/#calculator");
  await page.locator('[data-deck-id="lou"]').click();
  const ash = page.locator('[data-passcode="14558127"]').first();
  const modal = page.getByRole("dialog", {
    name: "Ash Blossom & Joyous Spring",
  });
  await ash.click();
  await expect(modal).toBeVisible({ timeout: 2500 });
  await expect(modal).toContainText("negate that effect");
  await expect(modal).toContainText("Zombie");
  await expect(modal).toContainText("1800");
  const image = modal.getByRole("img");
  const bounds = await image.boundingBox();
  expect(
    (await modal
      .getByRole("heading", { name: "Ash Blossom & Joyous Spring" })
      .boundingBox())!.x,
  ).toBeGreaterThan(bounds!.x + bounds!.width);
  await image.click({ button: "middle" });
  await expect(modal).toBeHidden();
  await ash.click();
  await expect(modal).toBeHidden();
  await expect(ash).toHaveAttribute("aria-pressed", "true");
  await ash.click({ button: "middle" });
  await expect(modal).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.locator('[data-section="main"] [data-passcode]'),
  ).toHaveCount(43);
  await page.getByRole("button", { name: "Card zoom" }).click();
  await ash.click();
  await expect(modal).toBeHidden();
});

test("Modify labels applies overlapping roles, preserves deck counts and ends on Done or Escape", async ({
  page,
}) => {
  await page.goto("/#calculator");
  await page.locator('[data-deck-id="lou"]').click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const card = page.locator('[data-passcode="14558127"]').first();
  const label = (name: string) =>
    page.locator(".tagrow button").filter({ hasText: name });
  await expect(button("Modify labels")).toBeVisible({ timeout: 3000 });
  await button("Modify labels").click();
  await expect(label("Bricks").locator("i")).toHaveCSS(
    "background-color",
    "rgb(255, 78, 32)",
  );
  await label("Bricks").click();
  await card.click();
  await expect(
    page.locator(".tagstats details").filter({ hasText: "Bricks" }),
  ).toContainText("31.642%");
  await label("Hand-Traps").click();
  await card.click();
  await card.click();
  await expect(label("Hand-Traps")).toContainText("3");
  await expect(
    page.locator(".tagstats details").filter({ hasText: "Hand-Traps" }),
  ).toContainText("31.642%");
  await label("Non-Engine").click();
  await card.click();
  await expect(label("Non-Engine")).toContainText("3");
  await expect(label("Hand-Traps")).toContainText("3");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button("Done labeling").click();
  await card.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await button("Modify labels").click();
  await button("Remove").click();
  await card.click();
  await expect(label("Non-Engine")).toContainText("0");
  await expect(label("Hand-Traps")).toContainText("3");
  await page.keyboard.press("Escape");
  await expect(button("Modify labels")).toBeVisible();
  await expect(page.locator('[data-section="main"] .calc-tile')).toHaveCount(
    43,
  );
  await page.reload();
  await expect(label("Bricks")).toContainText("3");
  await expect(label("Hand-Traps")).toContainText("3");
  await card.click();
  await expect(page.getByRole("dialog")).toBeVisible();
});
