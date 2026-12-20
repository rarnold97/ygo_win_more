import { test, expect } from "@playwright/test";
for (const width of [1280, 390])
  test(`watch, practice deviation and exact return at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#overview");
    await page.getByRole("link", { name: "Combo lab", exact: true }).click();
    const replay = page.getByRole("region", {
      name: "Interactive combo replay",
    });
    await expect(
      replay.getByRole("heading", {
        name: "Lucina alone → Theorealized Medius",
      }),
    ).toBeVisible();
    await expect(replay.getByTestId("monster-zone")).toHaveCount(12);
    await replay
      .getByRole("button", { name: "Next action", exact: true })
      .click();
    await replay
      .getByRole("button", { name: "Inspect Elfnote Lucina", exact: true })
      .click();
    await expect(replay.getByRole("complementary")).toContainText(
      "center Main Monster Zone",
    );
    await replay.getByRole("button", { name: "Practice", exact: true }).click();
    for (let i = 0; i < 10; i++) {
      const pass = replay.getByRole("button", { name: "Pass", exact: true });
      if (await pass.count()) await pass.click();
      const passWindow = replay.getByRole("button", {
        name: "Pass",
        exact: true,
      });
      if (await passWindow.count()) await passWindow.click();
      const resolve = replay.getByRole("button", { name: /^Resolve/ });
      if (await resolve.count()) await resolve.click();
      else await replay.getByRole("button", { name: /^Try next:/ }).click();
    }
    await expect(replay.getByRole("status")).toContainText("s3");
    await replay
      .getByText("Experiment / manual board actions", { exact: true })
      .click();
    await replay.getByLabel("Practice card").selectOption("rhapsodia");
    await replay
      .getByLabel("Destination", { exact: true })
      .selectOption("player:s4");
    await replay.getByRole("button", { name: "Apply board edit" }).click();
    for (let i = 0; i < 3; i++) {
      const pass = replay.getByRole("button", { name: "Pass", exact: true });
      if (await pass.count()) await pass.click();
      const passWindow = replay.getByRole("button", {
        name: "Pass",
        exact: true,
      });
      if (await passWindow.count()) await passWindow.click();
      const resolve = replay.getByRole("button", { name: /^Resolve/ });
      if (await resolve.count()) await resolve.click();
      else await replay.getByRole("button", { name: /^Try next:/ }).click();
    }
    await expect(replay.getByRole("status")).toContainText("s5");
    await expect(replay.locator('[data-zone="player:s4"]')).toContainText(
      "Rhapsodia",
    );
    await replay.getByLabel("Practice card").selectOption("theo");
    await replay
      .getByLabel("Destination", { exact: true })
      .selectOption("player:gy");
    await replay.getByRole("button", { name: "Apply board edit" }).click();
    await replay
      .getByRole("button", { name: /Return to last matched step/ })
      .click();
    await expect(
      replay.getByRole("region", { name: "Player hand", exact: true }),
    ).toContainText("Theorealized Medius");
  });
test("practice goes off-line and rejoins at the next checkpoint without rewinding", async ({
  page,
}) => {
  await page.goto("/#overview");
  await page.getByRole("link", { name: "Combo lab", exact: true }).click();
  const replay = page.getByRole("region", { name: "Interactive combo replay" });
  await expect(
    replay.getByRole("heading", { name: "Lucina alone → Theorealized Medius" }),
  ).toBeVisible();
  await replay.getByRole("button", { name: "Practice", exact: true }).click();

  for (const actions of [
    ["Special Summon Lucina to center", "Lucina searches Peacock"],
    [
      "Normal Summon Peacock; do not change Levels",
      "Synchro Lucina + Peacock into Strelitzia",
      "Peacock searches Fortuna",
    ],
    ["Special Summon Fortuna to center", "Fortuna places Rhapsodia face-up"],
  ]) {
    for (const action of actions) {
      await replay
        .getByRole("button", { name: `Try next: ${action}`, exact: true })
        .click();
    }
    await replay.getByRole("button", { name: "Resolve", exact: true }).click();
  }

  const status = replay.getByRole("status");
  const anchor = replay.getByRole("button", {
    name: /^Return to last matched step/,
  });
  const link = "Link Strelitzia + Fortuna into Purification";
  const linkAction = replay.getByRole("button", {
    name: `Try next: ${link}`,
    exact: true,
  });
  await expect(linkAction).toBeVisible();
  const placementAnchor = await anchor.innerText();
  const center = replay.locator('[data-zone="player:m3"]');
  const otherMonsterZone = replay.locator('[data-zone="player:m4"]');
  await expect(center).toContainText("Fortuna");

  await replay
    .getByText("Experiment / manual board actions", { exact: true })
    .click();
  const card = replay.getByLabel("Practice card");
  const destination = replay.getByLabel("Destination", { exact: true });
  const position = replay.getByRole("combobox", {
    name: "Position",
    exact: true,
  });
  const apply = replay.getByRole("button", { name: "Apply board edit" });
  await card.selectOption("fortuna");
  await destination.selectOption("player:m4");
  await position.selectOption("attack");
  await apply.click();
  await expect(center).not.toContainText("Fortuna");
  await expect(otherMonsterZone).toContainText("Fortuna");
  await expect(status).toContainText("Tutorial checkpoint not matched");
  await expect(anchor).toHaveText(placementAnchor);

  // Keep an incidental board difference that would be lost by loading the Watch position.
  await card.selectOption("rhapsodia");
  await destination.selectOption("player:s4");
  await position.selectOption("faceup");
  await apply.click();
  const alternateSpellZone = replay.locator('[data-zone="player:s4"]');
  await expect(alternateSpellZone).toContainText("Rhapsodia");
  await expect(status).toContainText("Tutorial checkpoint not matched");

  await linkAction.click();
  await expect(status).toContainText("Back on line");
  await expect(anchor).not.toHaveText(placementAnchor);
  await expect(
    replay.getByRole("button", {
      name: "Try next: Purification searches Theorealized Medius",
      exact: true,
    }),
  ).toBeVisible();
  await expect(replay.locator('[data-zone="emz:1"]')).toContainText(
    "Purification",
  );
  await expect(otherMonsterZone).not.toContainText("Fortuna");
  await expect(alternateSpellZone).toContainText("Rhapsodia");
});

test("choose opponent hand, add Ash to chain and undo", async ({ page }) => {
  await page.goto("/#overview");
  await page.getByRole("link", { name: "Combo lab", exact: true }).click();
  const replay = page.getByRole("region", { name: "Interactive combo replay" });
  await replay
    .getByRole("button", { name: "Play through handtraps", exact: true })
    .click();
  await replay
    .getByText("Choose opponent opening hand (0/5)", { exact: true })
    .click();
  await replay.getByLabel("Search handtrap catalogue").fill("Ash Blossom");
  await replay.getByRole("button", { name: /^Ash Blossom.*limit/ }).click();
  await replay.getByRole("button", { name: "Start with chosen hand" }).click();
  await replay.getByRole("button", { name: /^Try next:/ }).click();
  await replay.getByRole("button", { name: /^Try next:/ }).click();
  await replay.getByRole("button", { name: "Opponent plays handtrap" }).click();
  await replay.getByLabel("Handtrap to play").selectOption("opponent-hand-0");
  await replay.getByRole("button", { name: "Add to chain" }).click();
  await replay.getByRole("button", { name: "Resolve", exact: true }).click();
  await replay.getByRole("button", { name: "Resolve next link" }).click();
  await expect(
    replay.getByRole("region", { name: "Player hand", exact: true }),
  ).not.toContainText("Elfnote Power Patron");
  await replay.getByRole("button", { name: "Undo move" }).click();
  await expect(replay.getByRole("complementary")).toContainText(
    "Lucina searches Peacock",
  );
});

test("mobile manual handtrap stages cost and outcome then preserves provenance", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#overview");
  await page.getByRole("link", { name: "Combo lab", exact: true }).click();
  const replay = page.getByRole("region", { name: "Interactive combo replay" });
  await replay
    .getByRole("button", { name: "Play through handtraps", exact: true })
    .click();
  await replay
    .getByText("Choose opponent opening hand (0/5)", { exact: true })
    .click();
  await replay.getByLabel("Search handtrap catalogue").fill("D.D. Crow");
  await replay.getByRole("button", { name: /^D\.D\. Crow.*limit/ }).click();
  await replay.getByRole("button", { name: "Start with chosen hand" }).click();
  for (let i = 0; i < 6; i++) {
    const passWindow = replay.getByRole("button", {
      name: "Pass",
      exact: true,
    });
    if (await passWindow.count()) await passWindow.click();
    const resolve = replay.getByRole("button", { name: /^Resolve/ });
    if (await resolve.count()) await resolve.click();
    else await replay.getByRole("button", { name: /^Try next:/ }).click();
  }
  await replay.getByRole("button", { name: "Opponent plays handtrap" }).click();
  await replay.getByLabel("Handtrap to play").selectOption("opponent-hand-0");
  await replay.getByLabel("Card to move").selectOption("opponent-hand-0");
  await replay.getByLabel("Move timing").selectOption("cost");
  await replay.getByRole("button", { name: "Add declared move" }).click();
  await replay.getByLabel("Card to move").selectOption("lucina");
  await replay.getByLabel("Move timing").selectOption("resolution");
  await replay
    .getByLabel("Move to", { exact: true })
    .selectOption("player:banished");
  await replay.getByRole("button", { name: "Add declared move" }).click();
  await replay
    .getByLabel("Costs, targets and outcome")
    .fill("Discard Crow; target Lucina in GY and banish it. User-declared.");
  await replay.getByRole("button", { name: "Confirm manual response" }).click();
  await replay.getByRole("button", { name: "Resolve", exact: true }).click();
  await replay.getByRole("button", { name: "Resolve next link" }).click();
  await replay.getByText("Move history", { exact: true }).click();
  await expect(
    replay.getByText("Manually resolved", { exact: true }),
  ).toBeVisible();
  await expect(replay.getByRole("status")).toContainText("s2");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
