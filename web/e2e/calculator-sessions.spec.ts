import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("pins, all three sections, prior drafts and private share links survive a refresh", async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  const posted: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() !== "GET" ||
      request.url().includes("#calculator/share/")
    )
      posted.push(request.url());
  });
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/#calculator");
  await page
    .getByLabel("Paste YDK or YDKE")
    .fill(
      "#main\n" +
        "55144522\n".repeat(3) +
        "46986414\n".repeat(37) +
        "#extra\n99999999\n!side\n4294967295",
    );
  await page.getByRole("button", { name: "Import deck" }).click();
  await page.getByRole("button", { name: "Results", exact: true }).click();
  const pin = page.getByRole("button", { name: "Pin snapshot" });
  await pin.click({ timeout: 25000 });
  await page.getByRole("button", { name: "6 with draw" }).click();
  await page.reload();
  await page
    .getByRole("button", { name: "Results", exact: true })
    .click({ timeout: 20000 });
  await expect(page.getByLabel("Compare with")).toContainText("5 of 40", {
    timeout: 20000,
  });
  await expect(page.getByLabel("Custom hand size")).toHaveValue("6");
  await expect(
    page.locator('[data-section="extra"] [data-passcode="99999999"]'),
  ).toHaveCount(1);
  await expect(
    page.locator('[data-section="side"] [data-passcode="4294967295"]'),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "Sessions" }).click();
  await page.getByRole("button", { name: "Create share link" }).click();
  const share = await page
    .getByLabel("Share link", { exact: true })
    .inputValue();
  expect(share).toContain("#calculator/share/");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Open deck", exact: true }).click();
  await page.getByRole("button", { name: "New deck", exact: true }).click();
  await page.reload();
  await page
    .getByRole("button", { name: "Recover previous" })
    .click({ timeout: 25000 });
  await page
    .getByRole("button", { name: "Results", exact: true })
    .click({ timeout: 20000 });
  await expect(page.getByLabel("Compare with")).toContainText("5 of 40");
  await page.goto("/#calculator/share/%broken");
  await expect(page.getByRole("alert").first()).toContainText(/share/i);
  await expect(page.getByLabel("Custom hand size")).toHaveValue("6");
  await page.evaluate(() => localStorage.clear());
  const fresh = await context.newPage();
  fresh.on("dialog", (dialog) => dialog.accept());
  await fresh.goto(share);
  await fresh
    .getByRole("button", { name: "Results", exact: true })
    .click({ timeout: 20000 });
  await expect(fresh.getByLabel("Compare with")).toContainText("5 of 40", {
    timeout: 20000,
  });
  await expect(fresh).toHaveURL(/#calculator$/);
  expect(posted).toEqual([]);
});

test("migrates the reference example, exports Main, rejects bad plans and reopens saved files", async ({
  page,
}) => {
  test.setTimeout(90000);
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/#calculator");
  const open = page.getByRole("button", { name: "Sessions" });
  const file = page.getByLabel("Open session file");
  await open.click();
  await file.setInputFiles(
    "../extern/ygo-advanced-probability-calculator-web/YGOProbabilityCalculatorBlazor/wwwroot/sample-data/example_session_state.json",
  );
  const title = page.getByRole("heading", { name: "Reference session" });
  await expect(title).toBeVisible({ timeout: 20000 });
  await open.click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download workspace" }).click();
  const path = await (await downloading).path();
  const exporting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export reference JSON" }).click();
  const session = JSON.parse(
    readFileSync(await (await exporting).path(), "utf8"),
  );
  expect(session.SchemaVersion).toBe(15);
  expect(session.Cards.length).toBeGreaterThan(0);
  session.Cards[0].DrawCount = 9;
  await file.setInputFiles({
    name: "unsupported.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(session)),
  });
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible({
    timeout: 20000,
  });
  await expect(title).toBeAttached();
  await file.setInputFiles(path);
  await expect(page.getByRole("dialog")).not.toBeVisible({ timeout: 20000 });
  await expect(title).toBeVisible();
});

test("cancels worker startup without losing the saved deck, then retries", async ({
  page,
}) => {
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    "**/calculator-worker.js",
    async (route) => {
      await blocked;
      await route.continue();
    },
    { times: 1 },
  );
  await page.goto("/#calculator");
  const requested = page.waitForRequest("**/calculator-worker.js");
  await page.locator('[data-deck-id="alexander"]').click();
  await requested;
  const odds = page.getByLabel("Opening odds");
  await odds.getByRole("button", { name: "Cancel", exact: true }).click();
  release();
  await expect(odds).toContainText("cancelled");
  await expect(
    page.locator('[data-section="main"] [data-passcode]'),
  ).toHaveCount(40);
  await odds.getByRole("button", { name: "Retry" }).click();
  await expect(odds.getByText("33.755%").first()).toBeVisible({
    timeout: 20000,
  });
});

test("rejects oversized hands and recovers one damaged autosave with a warning", async ({
  page,
}) => {
  await page.goto("/#calculator");
  await page.getByRole("button", { name: "New deck", exact: true }).click();
  const input = page.getByLabel("Custom hand size");
  await input.fill("6");
  await input.fill("2147483648");
  await expect(input).toHaveValue("6");
  await expect(page.getByRole("alert")).toContainText(/hand size/i);
  await page.evaluate(() => {
    const key = "playbook.calculator.v1";
    const saved = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(
      key,
      JSON.stringify({ current: "{", previous: saved.current }),
    );
  });
  await page.reload();
  await expect(input).toHaveValue("6", { timeout: 20000 });
  await expect(page.getByRole("alert")).toContainText(/current.*previous/i);
});

test("delayed autosave restoration blocks deck replacement and keeps recovery available", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/#calculator");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("New deck");
  await click("6 with draw");
  await click("Open deck");
  page.once("dialog", (dialog) => dialog.accept());
  await click("New deck");
  const size = page.getByLabel("Custom hand size");
  await size.fill("4");
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/calculator-worker.js", async (route) => {
    await blocked;
    await route.continue();
  });
  await page.reload();
  await expect(page.getByText("Checking saved session…")).toBeVisible();
  try {
    await expect(page.getByRole("button", { name: "New deck" })).toBeDisabled({
      timeout: 1000,
    });
    await expect(page.locator("[data-deck-id]").first()).toBeDisabled();
    await page.getByLabel("Paste YDK or YDKE").fill("#main\n55144522");
    await expect(
      page.getByRole("button", { name: "Import deck" }),
    ).toBeDisabled();
  } finally {
    release();
  }
  await expect(size).toHaveValue("4", { timeout: 25000 });
  page.once("dialog", (dialog) => dialog.accept());
  await click("Recover previous");
  await expect(size).toHaveValue("6");
  await click("Open deck");
  page.once("dialog", (dialog) => dialog.dismiss());
  await click("New deck");
  await click("Return to deck");
  await expect(size).toHaveValue("6");
});
