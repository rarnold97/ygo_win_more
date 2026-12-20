import { test, expect } from "@playwright/test";
const entries = ["01", "02"].map((day, i) => ({
  id: `2026-01-01--2026-01-${day}--r1`,
  effective: "2026-01-01",
  cutoff: `2026-01-${day}`,
  published_at: `2026-01-${day}T12:00:00Z`,
  revision: 1,
  changes: "Reviewed",
  kind: "release",
  previous_id: null,
  digest: String(i).repeat(64),
}));
const [a, b] = entries;
function snapshot(entry: typeof a) {
  return {
    ...entry,
    format: "TCG Advanced",
    matchups: [
      {
        id: "unchained",
        title: entry === a ? "A only" : "B only",
        parent_id: "unchained",
        variant_id: null,
        advice_ids: ["pressure"],
      },
    ],
    advice: [
      {
        id: "pressure",
        direction: "second",
        category: "endboard",
        status: "reviewed",
        rating: "preferred",
        cards: [],
        window: "Main Phase",
        trigger: "Opponent controls the reviewed board",
        action: "Hold the answer",
        rationale: "Wait for the payoff",
        caveat: "Requires an open window",
        citations: ["review"],
      },
    ],
    cards: [],
    citations: [
      {
        id: "review",
        title: "Reviewed evidence",
        retrieved: "2026-01-02",
        url: null,
      },
    ],
    gaps: ["Limited sample"],
  };
}
test.beforeEach(async ({ page }) => {
  await page.route("**/generated/meta/index.json", (r) =>
    r.fulfill({ json: { current_id: b.id, editions: entries, stale: true } }),
  );
  for (const entry of entries)
    await page.route(`**/editions/${entry.id}.json`, (r) =>
      r.fulfill({
        json: snapshot(entry),
      }),
    );
});
test("history is independent of the active deck", async ({ page }) => {
  await page.route("**/generated/content.json", (r) => r.abort());
  await page.goto("/");
  await page.getByRole("link", { name: "Meta", exact: true }).click();
  await page.getByRole("link", { name: "B only" }).click();
  await expect(
    page.getByRole("heading", { name: "Hold the answer" }),
  ).toBeVisible();
  await expect(page.getByText("Wait for the payoff")).toBeVisible();
  await expect(page.getByText("Stale", { exact: true })).toBeVisible();
  await page.locator(`a[href="#meta/${a.id}"]`).click();
  await page.reload();
  await expect(page.getByText("Historical edition")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "B only" })).toBeVisible();
  await page.goForward();
  await expect(page.getByText("Historical edition")).toBeVisible();
});
test("opens evidence with keyboard on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const data = snapshot(b);
  await page.route(`**/${b.id}.json`, (r) =>
    r.fulfill({
      json: {
        ...data,
        cards: [{ id: 1, name: "Veiler" }],
        advice: [
          {
            ...data.advice[0],
            category: "hand-trap",
            cards: [1],
            opponent_id: "unchained",
            comparison: { answers: "one", target: "starter", timing: "main" },
          },
        ],
      },
    }),
  );
  await page.goto("/#meta/current");
  const button = page.getByRole("button", { name: /preferred/i });
  await expect(button).toBeVisible();
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText(/Main Phase/)).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("Reviewed evidence");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByText(/preferred/i).first()).toBeVisible();
  await expect(page.getByText(/Reviewed evidence/).first()).toBeVisible();
  await expect(page.getByText(/Window: Main Phase/)).toBeVisible();
});
test("suppresses cumulative collection trends even with disjoint sample days and IDs", async ({
  page,
}) => {
  for (const entry of entries)
    await page.route(`**/${entry.id}.json`, (r) =>
      r.fulfill({
        json: {
          ...snapshot(entry),
          region: "TCG",
          method_version: 1,
          banlist_digest: "list",
          observations: [
            { id: entry.id, event_at: entry.cutoff + "T00:00:00Z" },
          ],
          report: {
            effective: entry.effective,
            collection_cutoff: entry.cutoff,
            method: "latest",
            version: 1,
            rule_version: "r1",
            rule_digest: "rules",
            cohort: "Top eight",
            sample_ids: [entry.id],
            sample_size: 1,
            event_count: 1,
            missing_side: 1,
            unranked: 0,
            below_top_ten: 0,
            outside_cap: 0,
            exclusions: {},
            zone_usage: {},
            rows: [
              {
                parent_id: "other",
                name: "Other",
                share: 1,
                finishes: 1,
                wins: 1,
                events: 1,
              },
            ],
          },
        },
      }),
    );
  await page.goto("/#meta/current");
  await expect(
    page.getByRole("row", { name: /Other.*100%/ }).first(),
  ).toBeVisible();
  await page.getByLabel("Compare with").selectOption(a.id);
  await expect(page.getByText(/Overlapping collection windows/)).toBeVisible();
  await expect(page.getByText(/percentage points/i)).toHaveCount(0);
  await expect(page.getByText(/Missing Side: 1/).first()).toBeVisible();
});
test("ignores delayed editions", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route(`**/${a.id}.json`, async (r) => {
    await gate;
    await r.fallback();
  });
  const settled = Promise.race([
    page.waitForEvent("requestfinished", (r) =>
      r.url().endsWith(a.id + ".json"),
    ),
    page.waitForEvent("requestfailed", (r) => r.url().endsWith(a.id + ".json")),
  ]);
  const request = page.waitForRequest((r) => r.url().endsWith(a.id + ".json"));
  await page.goto("/#meta/" + a.id);
  await request;
  await page.locator(`a[href="#meta/${b.id}"]`).click();
  await expect(page.getByText("B only")).toBeVisible();
  release();
  await settled;
  await expect(page.getByText("B only")).toBeVisible();
  await expect(page.getByText("A only")).toHaveCount(0);
});
for (const fault of ["empty", "missing", "malformed", "unknown", "identity"])
  test("recovers from " + fault, async ({ page }) => {
    if (fault === "empty")
      await page.route("**/meta/index.json", (r) =>
        r.fulfill({ json: { editions: [], current_id: null } }),
      );
    if (fault === "missing" || fault === "identity")
      await page.route(`**/${b.id}.json`, (r) =>
        r.fulfill({
          status: fault === "missing" ? 404 : 200,
          json: { id: a.id },
        }),
      );
    await page.goto(
      "/#meta/" +
        (fault === "malformed"
          ? "%2F"
          : fault === "unknown"
            ? "current/unknown"
            : "current"),
    );
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Back to library", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("B only")).toHaveCount(0);
  });

test("keyboard lands on loaded Meta content and recovery without deck data", async ({
  page,
}) => {
  await page.route("**/generated/content.json", (r) => r.abort());
  await page.goto("/");
  const meta = page.getByRole("link", { name: "Meta", exact: true });
  await meta.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Meta counter guide" }),
  ).toBeFocused();
  const link = page.getByRole("link", { name: "B only" });
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "B only" })).toBeFocused();
  await expect(page.getByRole("heading", { name: "B only" })).toBeInViewport();
  await page.goto("/#meta/current/missing");
  await expect(page.getByRole("alert")).toBeFocused();
});
test("reviewed threats remain readable on narrow screens and in print", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/#meta/current/unchained");
  const threats = page.getByRole("region", { name: "Known endboard threats" });
  await expect(
    threats.getByText("Opponent controls the reviewed board"),
  ).toBeVisible();
  await expect(threats).toContainText("review");
  await expect(threats).toContainText("Main Phase");
  await expect(threats).toContainText("Scope: Parent");
  await expect(threats).not.toContainText("unavailable");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await page.emulateMedia({ media: "print" });
  await expect(
    page.getByRole("navigation", { name: "Edition history" }),
  ).toBeHidden();
  await expect(threats).toBeVisible();
  await expect(threats).toHaveCSS("color", "rgb(0, 0, 0)");
});
test("does not promote unreviewed triggers to endboard threats", async ({
  page,
}) => {
  const data = snapshot(b);
  data.advice[0].status = "draft";
  await page.route(`**/${b.id}.json`, (r) => r.fulfill({ json: data }));
  await page.goto("/#meta/current/unchained");
  const region = page.getByRole("region", { name: "Known endboard threats" });
  await expect(region).toContainText("No reviewed endboard threats available");
  await expect(region).not.toContainText("Opponent controls");
});
for (const fault of [
  "matchups",
  "advice",
  "cards",
  "citations",
  "gaps",
  "index",
])
  test("unreadable " + fault + " gets focused recovery", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    if (fault === "index")
      await page.route("**/meta/index.json", (r) =>
        r.fulfill({
          json: { current_id: b.id, editions: [{ ...b, changes: {} }] },
        }),
      );
    else
      await page.route(`**/${b.id}.json`, (r) =>
        r.fulfill({ json: { ...snapshot(b), [fault]: [null] } }),
      );
    await page.goto("/#meta/current/unchained");
    await expect(page.getByRole("alert")).toBeFocused();
    await expect(
      page.getByRole("link", { name: "Back to library" }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });

for (const category of ["matchup", "board-breaker"])
  test(`reviewed ${category} is not a board configuration`, async ({
    page,
  }) => {
    const data = snapshot(b);
    data.advice[0].category = category;
    data.advice[0].trigger = "Exciton has a removal window";
    await page.route(`**/${b.id}.json`, (r) => r.fulfill({ json: data }));
    await page.goto("/#meta/current/unchained");
    const threats = page.getByRole("region", {
      name: "Known endboard threats",
    });
    await expect(threats).toContainText(
      "No reviewed endboard threats available",
    );
    await expect(threats).not.toContainText("Exciton");
    await expect(
      page.getByText(/Window: Main Phase · Trigger: Exciton/),
    ).toBeVisible();
  });

test("outdated pointer keeps stable links without claiming currency", async ({
  page,
}) => {
  await page.goto("/");
  const tile = page.getByRole("region", { name: "Meta counter guide" });
  await expect(tile).toContainText("Outdated");
  await tile.getByRole("link").click();
  await expect(page.getByText("Outdated edition")).toBeVisible();
  await expect(page.getByText("Current edition")).toHaveCount(0);
  await expect(page.getByText("Permanent link")).toHaveAttribute(
    "href",
    "#meta/" + b.id,
  );
});
for (const fault of [
  "uncapped",
  "line",
  "zone_usage",
  "card_names",
  "citations",
  "changes",
  "basis",
  "parents",
  "sample_size",
])
  test("nested recovery " + fault, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const broken = {
      ...snapshot(a),
      region: "TCG",
      method_version: 1,
      zone_usage: { side: { 1: fault === "uncapped" ? [1] : [1, 1] } },
      citations: [
        {
          ...snapshot(a).citations[0],
          start_line: fault === "line" ? {} : 1,
          end_line: 2,
        },
      ],
      changes: fault === "changes" ? {} : "Reviewed",
      advice: [
        {
          ...snapshot(a).advice[0],
          basis: fault === "basis" ? {} : "mechanic",
        },
      ],
      observations: [
        {
          id: "x",
          event: "Regional",
          event_at: a.published_at,
          placement: 1,
          citations: fault === "citations" ? {} : ["review"],
        },
      ],
      report: {
        effective: a.effective,
        collection_cutoff: a.cutoff,
        method: "sample",
        version: 1,
        rule_version: "r1",
        rule_digest: "rules",
        cohort: "Top eight",
        sample_ids: ["x"],
        sample_size: fault === "sample_size" ? {} : 1,
        event_count: 1,
        missing_side: 0,
        unranked: 1,
        below_top_ten: 0,
        outside_cap: 0,
        exclusions: {},
        rows: [],
        parents: { x: fault === "parents" ? {} : null },
        zone_usage: {
          main: { 1: fault === "zone_usage" ? 1 : [1, 1] },
          side: {},
          extra: {},
        },
        card_names: { 1: fault === "card_names" ? {} : "Card" },
      },
    };
    await page.route(`**/${a.id}.json`, (r) => r.fulfill({ json: broken }));
    await page.goto("/#meta/current");
    await page.getByLabel("Compare with").selectOption(a.id);
    await expect(page.getByText("Comparison unavailable")).toBeVisible({
      timeout: 1500,
    });
    await expect(page.getByText("B only")).toBeVisible();
    await page.goto("/#meta/" + a.id);
    await expect(page.getByRole("alert")).toBeFocused();
    await page.getByText("Return to latest").click();
    await expect(page.getByText("B only")).toBeVisible();
    expect(errors).toEqual([]);
  });
