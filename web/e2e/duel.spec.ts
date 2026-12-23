import { expect, test, type Page } from "@playwright/test";

const externalRequests = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const external: string[] = [];
  externalRequests.set(page, external);
  page.on("request", request => { if (new URL(request.url()).origin !== "http://127.0.0.1:8765") external.push(request.url()); });
});

test.afterEach(async ({ page }) => {
  const close = page.getByRole("button", { name: "Close session", exact: true });
  if (await close.isVisible()) {
    await close.click();
    await expect(close).toHaveCount(0, { timeout: 30000 });
  }
  expect(externalRequests.get(page)).toEqual([]);
});

async function openLesson(page: Page, title: RegExp, mode: "Watch" | "Practice") {
  await page.goto("/#lessons");
  const heading = page.getByRole("heading", { name: title });
  await expect(heading).toBeVisible({ timeout: 30000 });
  const lesson = heading.locator("xpath=..");
  await lesson.getByRole("button", { name: mode, exact: true }).click({ timeout: 30000 });
}

for (const [title, outcome] of [
  [/Lucina to Theorealized Medius/i, /Purification.*added Theorealized Medius/i],
  [/Ash Blossom/i, /Ash Blossom resolved/i],
  [/Droll/i, /Droll & Lock Bird resolved/i],
] as const) {
  test(`real Watch reaches ${title}`, async ({ page }) => {
    const external: string[] = [];
    page.on("request", request => { if (new URL(request.url()).origin !== "http://127.0.0.1:8765") external.push(request.url()); });
    await openLesson(page, title, "Watch");
    const player = page.getByRole("region", { name: "Duel player" });
    await expect(player).toBeInViewport({ timeout: 30000 });
    await expect(player.getByRole("button", { name: "Play", exact: true })).toBeInViewport({ timeout: 30000 });
    await page.getByRole("button", { name: "Step", exact: true }).click();
    await page.getByRole("button", { name: "Restart", exact: true }).click();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    const seek = page.getByRole("region", { name: "Duel player" }).getByRole("slider", { name: "Seek" });
    await seek.fill(await seek.getAttribute("max") ?? "0");
    await expect(page.getByRole("status")).toContainText(outcome, { timeout: 30000 });
    expect(external).toEqual([]);
  });
}

test("practice alternate move pauses, continues, and accepts a real free-play move", async ({ page }) => {
  await openLesson(page, /Lucina to Theorealized Medius/i, "Practice");
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Pass", exact: true }).click();
    await page.getByRole("button", { name: "Confirm", exact: true }).click();
  }
  await page.getByRole("button", { name: /Summon: Effect Veiler/ }).first().click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await page.getByRole("button", { name: "Continue from here" }).click();
  await expect(page.getByRole("status")).toContainText(/free play/i);
  await expect(page.getByRole("button", { name: "Confirm" })).toBeVisible();
  const zone = page.getByRole("button", { name: /Zone \d/ }).first();
  const label = await zone.innerText();
  const number = label.match(/Zone (\d+)/)?.[1];
  expect(number).toBeTruthy();
  await zone.click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.locator(".duel-zone").filter({ hasText: `Monster zone ${number}` }).getByRole("button", { name: "Inspect Effect Veiler" })).toBeVisible();
});

test("restart discards a pending deviation", async ({ page }) => {
  await openLesson(page, /Lucina to Theorealized Medius/i, "Practice");
  await page.getByRole("button", { name: /activate/i }).first().click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("button", { name: "Continue from here" })).toBeVisible();
  await page.getByRole("button", { name: "Restart", exact: true }).click();
  await expect(page.getByRole("button", { name: "Continue from here" })).toHaveCount(0, { timeout: 30000 });
  await expect(page.getByRole("button", { name: "Pass", exact: true })).toBeVisible();
});

test("narrow keyboard route and inspection do not overflow", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await openLesson(page, /Lucina to Theorealized Medius/i, "Practice");
  const inspect = page.getByRole("region", { name: "Duel player" }).getByRole("region", { name: "Player field and hand" }).getByRole("button", { name: "Inspect Elfnote Lucina", exact: true });
  await inspect.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Elfnote Lucina" }).getByRole("heading", { name: "Elfnote Lucina" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(inspect).toBeFocused();
  await page.getByRole("button", { name: "Pass", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Confirm", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Duel player" }).getByRole("status")).toContainText("Step 1 of");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function choose(page: Page, label: string | RegExp) {
  await page.getByRole("button", { name: label, exact: true }).click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
}

const lucinaOpening = [
  "Pass", "Pass", "Special summon: Elfnote Lucina", "Zone 3 (side 0, location 4)",
  "Position: Elfnote Lucina — face-up attack", "Pass", "Pass", "Activate: Elfnote Lucina",
];
const mediusAfterSearch = [
  "Pass", "Summon: Elfnote Power Patron", "Zone 1 (side 0, location 4)", "Pass", "Pass",
  "Special summon: Elfnote Seraphim Strelitzia", "Select: Elfnote Power Patron", "Select: Elfnote Lucina",
  "Zone 2 (side 0, location 4)", "Position: Elfnote Seraphim Strelitzia — face-up attack", "Pass",
  "Yes: Elfnote Power Patron", "Pass", "Select: Elfnote Fortuna", "Pass",
  "Special summon: Elfnote Fortuna", "Zone 3 (side 0, location 4)",
  "Position: Elfnote Fortuna — face-up attack", "Pass", "Pass", "Activate: Elfnote Fortuna", "Pass",
  "Select: Elfnotes: Rhapsodia of Madness", "Zone 1 (side 0, location 8)", "Pass",
  "Special summon: Purification Power Patron",
  "Select: Elfnote Fortuna", "Unselect: Elfnote Fortuna", "Select: Elfnote Fortuna",
  "Select: Elfnote Seraphim Strelitzia", "Zone 6 (side 0, location 4)", "Pass",
  "Yes: Purification Power Patron", "Pass", /^Select: Theorealize(?:d)? Medius$/, "Pass",
];

test("guided Medius accepts reversed Link materials and undo before free play", async ({ page }) => {
  await openLesson(page, /Lucina to Theorealized Medius/i, "Practice");
  for (const label of [...lucinaOpening, "Pass", "Select: Elfnote Power Patron", ...mediusAfterSearch]) await choose(page, label);
  await expect(page.getByRole("status")).toContainText(/free play/i);
  await expect(page.getByRole("button", { name: "Confirm" })).toBeVisible();
  await choose(page, "End phase");
  await choose(page, "Pass");
  await expect(page.getByRole("region", { name: "Duel player" }).getByRole("status")).toContainText("The duel ended.");
});

test("alternate search target pauses before Continue and permits a real move", async ({ page }) => {
  await openLesson(page, /Lucina to Theorealized Medius/i, "Practice");
  for (const label of [...lucinaOpening, "Pass", "Select: Elfnote Fortuna"]) await choose(page, label);
  await expect(page.getByRole("button", { name: "Continue from here" })).toBeVisible();
  await page.getByRole("button", { name: "Continue from here" }).click();
  await expect(page.getByRole("status")).toContainText(/free play/i);
  await expect(page.getByRole("button", { name: "Confirm" })).toBeVisible();
  await choose(page, "Pass");
  await expect(page.getByRole("button", { name: "Summon: Elfnote Fortuna", exact: true })).toBeVisible();
});

for (const [title, suffix, outcome] of [
  [/Ash Blossom on Lucina/i, ["Pass", "Pass"], /Ash Blossom resolved/i],
  [/Droll after Peacock is added/i, ["Pass", "Select: Elfnote Power Patron", "Pass", "Pass", "Pass"], /Droll & Lock Bird resolved/i],
] as const) {
  test(`guided ${title} continues after interruption with a real move`, async ({ page }) => {
    await openLesson(page, title, "Practice");
    for (const label of [...lucinaOpening, ...suffix]) await choose(page, label);
    await expect(page.getByRole("status")).toContainText(/free play/i);
    await expect(page.getByText(outcome)).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm" })).toBeVisible();
    await choose(page, "End phase");
    await expect(page.getByRole("region", { name: "Duel player" }).getByRole("status")).toContainText("The duel ended.");
  });
}


test("leaving a lesson repeatedly releases companion sessions", async ({ page }) => {
  await page.goto("/#lessons");
  for (let i = 0; i < 5; i++) {
    const lesson = page.getByRole("heading", { name: /Lucina to Theorealized Medius/i }).locator("xpath=..");
    await lesson.getByRole("button", { name: "Practice", exact: true }).click({ timeout: 30000 });
    await expect(page.getByRole("region", { name: "Duel player" })).toBeVisible({ timeout: 30000 });
    await page.locator(".sidebar").getByRole("link", { name: "Playbook library", exact: true }).click();
    await expect(page.getByRole("region", { name: "Duel player" })).toHaveCount(0);
    await page.locator(".sidebar").getByRole("link", { name: "Duel lessons", exact: true }).click();
  }
});


test("full page navigation closes loaded sessions without explicit close", async ({ page }) => {
  for (let i = 0; i < 5; i++) {
    await openLesson(page, /Lucina to Theorealized Medius/i, "Practice");
    await expect(page.getByRole("region", { name: "Duel player" })).toBeVisible({ timeout: 30000 });
    await page.goto("/");
  }
});

test("Back and Forward restore a usable fresh lesson player", async ({ page }) => {
  await openLesson(page, /Lucina to Theorealized Medius/i, "Practice");
  await expect(page.getByRole("region", { name: "Duel player" })).toBeVisible();
  await page.goto("/generated/findings.json");
  await page.goBack();
  await expect(page.getByRole("region", { name: "Duel player" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /Lucina to Theorealized Medius/i })).toBeVisible({ timeout: 30000 });
  await page.goForward();
  await page.goBack();
  await expect(page.getByRole("region", { name: "Duel player" })).toHaveCount(0);
  const lesson = page.getByRole("heading", { name: /Lucina to Theorealized Medius/i }).locator("xpath=..");
  await lesson.getByRole("button", { name: "Practice", exact: true }).click({ timeout: 30000 });
  await expect(page.getByRole("button", { name: "Pass", exact: true })).toBeVisible({ timeout: 30000 });
});


for (const width of [1280, 375]) {
  test(`Watch opens paused in view at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openLesson(page, /Lucina to Theorealized Medius/i, "Watch");
    const player = page.getByRole("region", { name: "Duel player" });
    const play = player.getByRole("button", { name: "Play", exact: true });
    await expect(player).toBeInViewport({ timeout: 30000 });
    await expect(play).toBeInViewport({ timeout: 30000 });
    await expect(play).toBeFocused();
    await expect(player.getByRole("status")).toContainText("Step 0 of");
    await expect(player.getByRole("button", { name: "Pause", exact: true })).toHaveCount(0);
  });
}
