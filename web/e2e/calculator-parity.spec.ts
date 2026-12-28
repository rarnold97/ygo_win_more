import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Reply, OddsReply } from "../src/calculator/protocol";

test("saved combo and effect drafts use the real worker and compare edited odds", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto("/#calculator");
  await page
    .getByLabel("Paste YDK or YDKE")
    .fill("#main\n55144522\n" + "46986414\n".repeat(6) + "!side");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Import deck");
  await click("Rules");
  await click("Add combo");
  await page.getByLabel("Combo name").fill("Open Pot");
  await click("Save rules");
  await expect(page.getByText("Rules saved")).toBeVisible({ timeout: 20000 });
  await click("Results");
  await expect(page.getByLabel("Combo probabilities")).toContainText("0.000%");
  await click("Pin snapshot");
  await click("Effects");
  await page.getByLabel("Simulate effect").uncheck();
  await click("Save effects");
  await expect(page.getByText("Effects saved")).toBeVisible({ timeout: 20000 });
  await click("Results");
  await expect(page.getByLabel("Combo probabilities")).toContainText(
    "+71.429 pp",
    { timeout: 20000 },
  );
  await page.getByLabel("Calculation mode").selectOption("opening");
  await expect(page.getByLabel("Combo probabilities")).toContainText("71.429%");
});

test("pinned reference fractions survive draft preparation, worker execution and missing targets", async ({
  page,
}) => {
  test.setTimeout(180000);
  const example = readFileSync(
    "../extern/ygo-advanced-probability-calculator-web/YGOProbabilityCalculatorBlazor/wwwroot/sample-data/example_session_state.json",
    "utf8",
  );
  await page.goto("/");
  const cases = await page.evaluate(async (example) => {
    const worker = new Worker("/calculator-worker.js", { type: "module" });
    const ask = (action: string, payload: unknown) =>
      new Promise<Reply>((resolve, reject) => {
        worker.onmessage = (e) => resolve(e.data);
        worker.onerror = (e) => reject(new Error(e.message));
        worker.postMessage({ revision: 1, action, payload });
      });
    const direct = (CardId: string) => ({ CardId, MinCount: 1, MaxCount: 2 });
    const goal = (id: string) => ({ Categories: [], Cards: [direct(id)] });
    const card = (Id: string, options: object = {}) => ({
      Id,
      Name: Id,
      Copies: 1,
      Categories: [],
      ...options,
    });
    const base = {
      SchemaVersion: 15,
      FastExecutionStrategy: "Progressive",
      HandSize: 2,
      CalculationModel: "Exact",
      Categories: [],
      Cards: [],
      Combos: [goal("target")],
    };
    const run = async (model: object) => {
      const session = { ...base, ...model };
      const checked = await ask("prepare", { session });
      if (checked.status !== "ready")
        throw Error(JSON.stringify(checked.payload));
      const reply = await ask("advanced", {
        session,
        comboIds: session.Combos.map((_, i) => String(i)),
      });
      if (reply.status !== "complete")
        throw Error(JSON.stringify(reply.payload));
      return (reply.payload as OddsReply).rows.map(
        (r) => r.numerator + "/" + r.denominator,
      );
    };
    const a = { Name: "A" },
      b = { Name: "B" };
    const roles = {
      Categories: [a, b],
      ComboGroups: [{ Id: "g", Name: "Routes" }],
      Cards: [
        card("x", { Categories: [a, b] }),
        card("y", { Categories: [a] }),
        card("f"),
        card("z", { Categories: [b] }),
      ],
      Combos: [
        {
          GroupId: "g",
          Categories: [a, b].map((BaseCategory) => ({
            BaseCategory,
            MinCount: 1,
            MaxCount: 2,
          })),
        },
        {
          GroupId: "g",
          Categories: [],
          AlternativeGroups: [
            {
              Alternatives: ["x", "y"].map((id) => ({
                Kind: "Card",
                Card: direct(id),
              })),
            },
          ],
        },
        { Categories: [], Cards: [{ CardId: "x", MinCount: 0, MaxCount: 0 }] },
      ],
    };
    const priority = {
      Cards: [
        card("a", { DrawCount: 1 }),
        card("b", { DrawCount: 2 }),
        card("f", { Copies: 2 }),
      ],
      Combos: [goal("b")],
    };
    const danger = {
      DrawOperation: "DangerReveal",
      ExternalCardId: 43316238,
      DrawOncePerTurn: false,
    };
    const migrated = await ask("import", { json: example });
    const result = {
      roles: await run(roles),
      missing: await run({
        Cards: [
          card("x"),
          card("target", { Copies: 0, Active: false }),
          card("f"),
        ],
        Combos: [{ Categories: [], Cards: [direct("x"), direct("target")] }],
      }),
      priority: [] as string[],
      reveal: await run({
        Cards: [
          card("source", danger),
          card("disabled", { ...danger, SimulationEnabled: false }),
          card("target"),
        ],
      }),
      excavation: await run({
        HandSize: 1,
        Cards: [
          card("pot", { Excavation: { Count: 3 } }),
          card("target"),
          card("f", { Copies: 4 }),
        ],
      }),
      cost: await run({
        Categories: [a, b],
        Cards: [
          card("s", {
            Search: {
              Selector: { Kind: "Category", Categories: ["user:A"] },
              ObjectiveMetadataOnly: false,
            },
            PreDrawRemovalCount: 1,
            PreDrawSelector: { Kind: "Category", Categories: ["user:B"] },
            MinimumHandSize: 2,
          }),
          card("fuel", { Categories: [b] }),
          card("target", { Categories: [a] }),
          card("blank"),
        ],
      }),
      sample: await run({
        ...(migrated.payload as { session: object }).session,
        CalculationModel: "Exact",
      }),
    };
    for (const CardIds of [
      ["a", "b"],
      ["b", "a"],
    ])
      result.priority.push(
        (
          await run({
            ...priority,
            DrawActivationPriority: { Mode: "CustomPriority", CardIds },
          })
        )[0],
      );
    worker.terminate();
    return result;
  }, example);
  expect(cases.roles).toEqual(["1/1", "1/2", "5/6", "1/2", "5/6"]);
  expect(cases.missing[0]).toBe("0/1");
  expect(cases.priority).toEqual(["1/3", "1/6"]);
  expect(cases.reveal[0]).toBe("1/2");
  expect(cases.excavation[0]).toBe("4/15");
  expect(cases.cost[0]).toBe("2/3");
  expect(cases.sample[0]).toBe("565375/658008");
});

test("phone users can build a numeric same-card requirement on manual entries and undo the saved edit", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/#calculator");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("New deck");
  await click("Rules");
  await click("Add manual entry");
  await page.getByLabel("Entry name").fill("Manual starter");
  await page.getByLabel("Main copies").fill("5");
  await page
    .getByLabel("Assign category or property")
    .selectOption("metadata:kind:monster");
  await page
    .getByLabel("Assign category or property")
    .selectOption("metadata:level:4");
  await click("Add group");
  await click("Add combo");
  await page
    .getByRole("combobox", { name: "Group", exact: true })
    .selectOption({ index: 1 });
  await page.getByLabel("Target").selectOption("metadata:kind:monster");
  await click("Same-card AND");
  await page
    .getByRole("combobox", { name: "AND", exact: true })
    .selectOption("numeric");
  await page.getByLabel("Range minimum").fill("4");
  await page.getByLabel("Range maximum").fill("4");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBe(375);
  await click("Save rules");
  await expect(page.getByText("Rules saved")).toBeVisible();
  await click("Results");
  await expect(page.getByLabel("Combo probabilities")).toContainText(
    "100.000%",
    { timeout: 15000 },
  );
  await expect(page.getByLabel("Combo probabilities")).toContainText(
    "Group · Group 1",
  );
  await click("Undo");
  await expect(page.getByLabel("Combo probabilities")).not.toContainText(
    "100.000%",
  );
});
test("custom search costs survive a validated save and restoring a built-in preserves the entry", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/#calculator");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page
    .getByLabel("Paste YDK or YDKE")
    .fill("#main\n55144522\n" + "46986414\n".repeat(6) + "!side");
  await click("Import deck");
  await click("Effects");
  const enabled = page.getByLabel("Simulate effect");
  await enabled.uncheck();
  await page
    .getByLabel("Operation", { exact: false })
    .first()
    .selectOption("Search");
  await page.getByLabel("Hand cost").fill("1");
  await page.getByLabel("Minimum hand size").fill("2");
  await click("Add search mode");
  await page.getByLabel("Mode limit").first().fill("3");
  await page.getByLabel("Activation priority").selectOption("CustomPriority");
  await click("Save effects");
  await expect(page.getByText("Effects saved")).toBeVisible({ timeout: 15000 });
  await expect(enabled).not.toBeChecked();
  await expect(page.getByLabel("Mode limit").first()).toHaveValue("3");
  await expect(page.getByLabel("Hand cost")).toHaveValue("1");
  await expect(page.getByLabel("Activation priority")).toHaveValue(
    "CustomPriority",
  );
  await click("Restore built-in");
  await expect(page.getByLabel("Draw count")).toHaveValue("2");
  await click("Save effects");
  await expect(page.getByText("Effects saved")).toBeVisible();
  await expect(page.getByLabel("Draw count")).toHaveValue("2");
  await expect(enabled).not.toBeChecked();
});

test("dirty rules and effects survive cancelled panel, deck and hand changes", async ({
  page,
}) => {
  await page.goto("/#calculator");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page
    .getByLabel("Paste YDK or YDKE")
    .fill("#main\n55144522\n" + "46986414\n".repeat(6));
  await click("Import deck");
  await click("Rules");
  await click("Add combo");
  const name = page.getByLabel("Combo name");
  await name.fill("Unsaved rule");
  const warnings: string[] = [];
  page.on("dialog", async (dialog) => {
    warnings.push(dialog.message());
    await dialog.dismiss();
  });
  await click("5 cards");
  await click("Rules");
  expect(warnings).toHaveLength(0);
  await expect(name).toHaveValue("Unsaved rule");
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await click("Effects");
  await expect(name).toHaveValue("Unsaved rule");
  await click("6 with draw");
  await expect(page.getByLabel("Custom hand size")).toHaveValue("5");
  await expect(name).toHaveValue("Unsaved rule");
  await click("Open deck");
  await expect(name).toHaveValue("Unsaved rule");
  await click("Discard rules");
  await click("Effects");
  const simulate = page.getByLabel("Simulate effect");
  await simulate.uncheck();
  await page.getByLabel("Custom hand size").fill("3");
  await expect(page.getByLabel("Custom hand size")).toHaveValue("5");
  await click("Results");
  await expect(simulate).not.toBeChecked();
  await page.getByRole("link", { name: "Back to library" }).click();
  await expect(simulate).toBeVisible();
  await expect(simulate).not.toBeChecked();
  expect(warnings).toHaveLength(6);
  page.removeAllListeners("dialog");
  page.once("dialog", (dialog) => dialog.accept());
  await click("6 with draw");
  await expect(page.getByLabel("Custom hand size")).toHaveValue("6");
  await expect(simulate).toBeChecked();
});
