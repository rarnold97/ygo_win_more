import { test, expect } from "@playwright/test";

test("opens the selected replay and steps through a local match", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("duelingbook.com")) requests.push(r.url());
  });
  await page.goto("/");
  await page.getByRole("link", { name: "Toon replays" }).click();
  await expect(
    page.getByRole("heading", { name: "Toon replay study" }),
  ).toBeVisible();
  await page.getByLabel("Recording").selectOption({ index: 1 });
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: /Open Duelingbook/ }),
  ).toHaveAttribute(
    "href",
    "https://www.duelingbook.com/replay?id=1106521-87129184&match=2",
  );
  await page.getByLabel("Response for").setInputFiles({
    name: "duel.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        plays: [
          { play: "First match" },
          { play: "Back to RPS" },
          { play: "Start turn" },
          { play: "Normal Summon", username: "A", card: { name: "Rabbit" } },
          { play: "Activate ST", username: "B", card: { name: "Response" } },
          { play: "Declare", username: "A", card: { name: "Rabbit" } },
        ],
      }),
    ),
  });
  await page.getByRole("button", { name: /^Declare · Rabbit/ }).click();
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(page.getByText("B · Activate ST Response")).toBeVisible();
  await page.reload();
  await page.getByLabel("Recording").selectOption({ index: 2 });
  await expect(page.getByText(/First match/)).toBeVisible();
  expect(requests).toEqual([]);
});

test("plays both demo openings without an import", async ({ page }) => {
  await page.goto("/?demo=toon#duelingbook");
  await page.getByRole("button", { name: "Play moves" }).click();
  await expect(page.getByText(/Move 2 of 9/)).toBeVisible();
  await page.getByRole("button", { name: "Pause" }).click();
  await page.getByRole("button", { name: /^Activate ST · Called/ }).click();
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(page.getByText(/Opponent · Declare Ash Blossom/)).toBeVisible();
  await page.getByRole("button", { name: /Match 2/ }).click();
  await expect(page.getByText(/Move 1 of 9/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Activate ST · Toon Table/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Toon replays" }).click();
  await expect(
    page.getByRole("heading", { name: "Toon replay study" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/#duelingbook$/);
  await page.getByRole("link", { name: "Try the simulated demo" }).click();
  await expect(
    page.getByRole("heading", { name: "Toon vs. Ash Blossom" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Replay library" }).click();
  await expect(
    page.getByRole("heading", { name: "Toon replay study" }),
  ).toBeVisible();
});

test("stacks card frames vertically and preserves color when selected", async ({
  page,
}) => {
  await page.goto("/?demo=toon#duelingbook");
  const steps = page.locator(".db-sequence-tile");
  await expect(steps).toHaveCount(4);
  await expect(steps.first()).toHaveCSS(
    "background-color",
    "rgb(82, 188, 168)",
  );
  const label = steps.first().locator("small");
  await expect(label).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(label).toHaveCSS("background-color", "rgb(16, 24, 24)");
  await steps.last().getByRole("button").click();
  await expect(steps.last()).toHaveCSS("background-color", "rgb(228, 154, 96)");
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 850 });
    const boxes = await steps.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect()),
    );
    for (const [i, box] of boxes.entries()) {
      expect(box.x).toBe(boxes[0].x);
      expect(box.right).toBeLessThanOrEqual(width);
      if (i) expect(box.top).toBeGreaterThan(boxes[i - 1].bottom);
    }
  }
});

test("opens the full effect from a tile without seeking", async ({ page }) => {
  await page.route("**/replay-frames.json", route => route.fulfill({
    json: { "Toon Bookmark": { id: 91500017, type: 2, art: "/replay-art/91500017.jpg" } },
  }));
  await page.route("**/replay-art/91500017.jpg", route => route.fulfill({
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="58"><rect width="40" height="58"/></svg>',
  }));
  await page.goto("/?demo=toon#duelingbook");
  const tile = page.locator(".db-sequence-tile").first();
  await expect
    .poll(() =>
      tile.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await tile
    .getByRole("link", { name: "Read full effect for Toon Bookmark" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Toon Bookmark" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".card-effect")).toContainText("Toon World");
  await page.keyboard.press("Escape");
  await expect(page.getByText(/Move 1 of 9/)).toBeVisible();
});

test("exports a selected game as a native replay without visiting DuelingBook", async ({
  page,
}) => {
  await page.goto("/#duelingbook");
  await page
    .getByLabel("Response for")
    .setInputFiles("../db_replays/simulated.json");
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download game 1 .ygolesson" })
    .click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe(
    "db-1106521-87129533-m1-g1.ygolesson",
  );
  const stream = await download.createReadStream();
  let body = "";
  for await (const bytes of stream) body += bytes.toString();
  const lesson = JSON.parse(body);
  expect(lesson.setup.rules).toBe("duelingbook-replay-v1");
  expect(lesson.graph.nodes[2].presentation).toMatchObject({
    piece: 0,
    to: "spell",
  });
  expect(lesson.graph.nodes).toHaveLength(20);
});
