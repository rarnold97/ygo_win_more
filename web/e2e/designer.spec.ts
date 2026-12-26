import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  test.use({
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    },
  });

for (const width of [355, 820, 1440]) {
  test(`designer controls are usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 355 ? 680 : 900 });
    await page.goto("/#lesson-designer");
    for (const name of ["Lesson setup", "Export draft"]) {
      const button = page.getByRole("button", { name, exact: true });
      await button.scrollIntoViewIfNeeded();
      expect(
        await button.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(
            r.left + r.width / 2,
            r.top + r.height / 2,
          );
          return hit === el || el.contains(hit);
        }),
      ).toBe(true);
    }
    await page.getByRole("button", { name: "Lesson setup" }).click();
    await expect(
      page.getByRole("dialog", { name: "Lesson setup" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Lesson setup" }),
    ).toBeFocused();
    await expect(page.getByText("Lesson tree")).toBeVisible();
    await expect(page.getByText("Step inspector")).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export draft" }).click();
    const download = await downloadPromise;
    const path = await download.path();
    await page
      .locator('input[accept=".ygolesson,application/json"]')
      .setInputFiles({
        name: "draft.ygolesson",
        mimeType: "application/json",
        buffer: await readFile(path!),
      });
    await expect(page.locator(".react-flow__node")).toHaveCount(1);
    await page.getByRole("button", { name: "Add branch" }).click();
    await expect(page.locator(".react-flow__node")).toHaveCount(2);
    await page.getByLabel("Actor").selectOption("opponent");
    await expect(page.getByLabel("Actor")).toHaveValue("opponent");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test("keyboard branch, palette drag, export and reimport", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#lesson-designer");
  const card = page.locator(".studio-cards button").first();
  await card.click();
  await page.getByRole("button", { name: /^Add .* deck & step$/ }).click();
  const firstName = await page.locator(".studio-card-text").first().innerText();
  const branch = page.getByRole("button", { name: "Add branch" });
  await branch.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  const data = await page.evaluateHandle(() => new DataTransfer());
  await card.dispatchEvent("dragstart", { dataTransfer: data });
  await page
    .locator(".react-flow__node")
    .last()
    .dispatchEvent("drop", { dataTransfer: data });
  await expect(page.locator(".react-flow__node").last()).toContainText(
    firstName.split("\n")[0],
  );
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export draft" }).click();
  const download = await downloadPromise;
  const path = await download.path();
  expect(path).not.toBeNull();
  const contents = await readFile(path!);
  await page
    .locator('input[accept=".ygolesson,application/json"]')
    .setInputFiles({
      name: "draft.ygolesson",
      mimeType: "application/json",
      buffer: contents,
    });
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expect(page.locator(".react-flow__node").last()).toContainText(
    firstName.split("\n")[0],
  );
});

test("lesson library navigation returns to designer", async ({ page }) => {
  await page.goto("/#lesson-designer");
  await page.getByRole("link", { name: "Lesson library", exact: true }).click();
  await expect(page).toHaveURL(/#lesson-library$/);
  await page.getByRole("link", { name: /Open lesson designer/ }).click();
  await expect(page).toHaveURL(/#lesson-designer$/);
});

test("navigation retains the draft and undo history", async ({ page }) => {
  await page.goto("/#lesson-designer");
  await page.getByRole("button", { name: "Add branch" }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await page.getByRole("link", { name: "Lesson library", exact: true }).click();
  await page.getByRole("link", { name: /Open lesson designer/ }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(1);
});

for (const label of [
  "Local catalog",
  "Open lesson",
  "Load local catalog",
  "Import player YDK",
  "Import opponent YDK",
]) {
  test(`${label} file picker is reachable and activated by keyboard`, async ({
    page,
  }) => {
    await page.goto("/#lesson-designer");
    await expect(page.getByText("Lesson tree")).toBeVisible();
    if (label.startsWith("Import ")) {
      await page.getByRole("button", { name: "Lesson setup" }).click();
      const dialog = page.getByRole("dialog", { name: "Lesson setup" });
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: "Done" }),
      ).toBeFocused();
    }
    const picker = page.getByLabel(label, { exact: true });
    await expect(picker).toBeAttached();
    const chooser = page.waitForEvent("filechooser");
    let focused = false;
    for (let i = 0; i < 200; i++) {
      await page.keyboard.press("Tab");
      if (await picker.evaluate((el) => el === document.activeElement)) {
        focused = true;
        break;
      }
    }
    expect(focused, label).toBe(true);
    await expect(picker).toBeFocused();
    await page.keyboard.press("Enter");
    const opened = await chooser;
    expect(opened).toBeTruthy();
    expect(
      await picker.evaluate((el, chosen) => el === chosen, opened.element()),
    ).toBe(true);
    await opened.setFiles([]);
  });
}
