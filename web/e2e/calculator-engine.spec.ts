import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import type { OddsRow, Request, Reply } from "../src/calculator/protocol";

test("the browser engine counts independent opening goals across edits", async ({
  page,
}) => {
  await page.goto("/");
  const replies = await page.evaluate(async () => {
    const worker = new Worker("/calculator-worker.js", { type: "module" });
    const responses: Reply[] = [];
    for (const copies of [3, 2]) {
      const request: Request = {
        revision: 4 - copies,
        action: "opening",
        payload: {
          handSize: 5,
          cards: [
            { id: "a", copies: 1 },
            { id: "a", copies: copies - 1 },
            { id: "b", copies: 40 - copies },
          ],
          goals: [
            { id: "some", cardId: "a", min: 1, max: 5 },
            { id: "certain", cardId: "b", min: 1, max: 5 },
            { id: "none", cardId: "a", min: 4, max: 5 },
            ...Array.from({ length: copies + 1 }, (_, n) => ({
              id: String(n),
              cardId: "a",
              min: n,
              max: n,
            })),
          ],
        },
      };
      responses.push(
        await new Promise<Reply>((resolve, reject) => {
          worker.onerror = (event) =>
            reject(new Error(event.message || "Worker failed to load"));
          worker.onmessage = (event) => resolve(event.data);
          worker.postMessage(request);
        }),
      );
    }
    worker.terminate();
    return responses;
  });
  for (const [index, reply] of replies.entries()) {
    expect(reply).toMatchObject({ revision: index + 1, status: "complete" });
    const rows = (reply.payload as { rows: OddsRow[] }).rows;
    expect(
      rows.every((row) => row.accuracy === "Exact" && row.kind === "opening"),
    ).toBe(true);
    const probability = (row: OddsRow) =>
      Number(row.numerator) / Number(row.denominator);
    expect((100 * probability(rows[0])).toFixed(3)).toBe(
      ["33.755", "23.718"][index],
    );
    expect(probability(rows[1])).toBe(1);
    expect(probability(rows[2])).toBe(0);
    let numerator = 0n,
      denominator = 1n;
    for (const row of rows.slice(3)) {
      numerator =
        numerator * BigInt(row.denominator) +
        denominator * BigInt(row.numerator);
      denominator *= BigInt(row.denominator);
    }
    expect(numerator).toBe(denominator);
  }
});

// ThreeCalculationModesTest.Counterexample("consumed") from the pinned reference.
const target = { Name: "Target" };
const boundedSession = {
  SchemaVersion: 15,
  HandSize: 1,
  CalculationModel: "Fast",
  FastExecutionStrategy: "Progressive",
  Categories: [target],
  Cards: [
    {
      Name: "Search",
      Id: "s",
      Categories: [],
      Copies: 1,
      Search: {
        Selector: { Kind: "Category", Categories: ["user:Target"] },
        ObjectiveMetadataOnly: false,
      },
    },
    {
      Name: "Draw",
      Id: "d",
      Categories: [target],
      Copies: 1,
      DrawCount: 1,
    },
    { Name: "Filler", Id: "f", Categories: [], Copies: 1 },
  ],
  Combos: [
    { Categories: [{ BaseCategory: target, MinCount: 1, MaxCount: 6 }] },
  ],
};

test("the worker migrates a reference session, prepares built-ins and counts overlapping goals", async ({
  page,
}) => {
  const example = readFileSync(
    "../extern/ygo-advanced-probability-calculator-web/YGOProbabilityCalculatorBlazor/wwwroot/sample-data/example_session_state.json",
    "utf8",
  );
  await page.goto("/");
  const fixtures = { example, boundedSession };
  const replies = await page.evaluate(async ({ example, boundedSession }) => {
    const worker = new Worker("/calculator-worker.js", { type: "module" });
    const send = (action: Request["action"], payload: unknown, revision = 1) =>
      new Promise<Reply>((resolve, reject) => {
        worker.onerror = (event) =>
          reject(new Error(event.message || "Worker load failure"));
        worker.onmessage = (event) => resolve(event.data);
        worker.postMessage({ action, payload, revision });
      });
    const migrated = await send("import", { json: example });
    const prepared = await send("prepare", {
      cards: [
        {
          id: "draw",
          copies: 1,
          info: { id: 55144522, name: "Pot of Greed", type: "Spell Card" },
        },
        {
          id: "a",
          copies: 1,
          info: {
            id: 89631139,
            name: "Blue-Eyes White Dragon",
            type: "Normal Monster",
          },
        },
        {
          id: "b",
          copies: 2,
          info: {
            id: 46986414,
            name: "Dark Magician",
            type: "Normal Monster",
          },
        },
      ],
    });
    const goal = {
      Categories: [],
      Cards: [{ CardId: "a", MinCount: 1, MaxCount: 3 }],
      GroupId: "g",
    };
    const session = {
      ...(prepared.payload as { session: object }).session,
      HandSize: 1,
      ComboGroups: [{ Id: "g", Name: "Shared" }],
      Combos: [goal, { ...goal, Active: false }, goal],
      DrawActivationPriority: { Mode: "CustomPriority", CardIds: ["draw"] },
    };
    const exported = await send("export", { session });
    const modes = [];
    for (const mode of ["OpeningHand", "Exact", "Fast", "Progressive"]) {
      const payload = {
        session: {
          ...session,
          CalculationModel: mode === "Progressive" ? "Fast" : mode,
          FastExecutionStrategy: mode === "Fast" ? "FastOnly" : "Progressive",
        },
        comboIds: ["first", "off", "second"],
        storageTier: "High",
      };
      const initial = await send("advanced", payload);
      modes.push(
        initial.status === "preliminary" ? await send("upgrade", {}) : initial,
      );
    }
    const first = await send(
      "advanced",
      { session: boundedSession, comboIds: ["target"] },
      2,
    );
    const upgraded = await send("upgrade", {}, 2);
    const limited = await send("advanced", {
      session: { ...boundedSession, FastExecutionStrategy: "FastOnly" },
      comboIds: ["target"],
      workUnits: 1,
    });
    const invalid = await send("import", { json: '{"SchemaVersion":999}' });
    const stale = await send("upgrade", {}, 3);
    worker.terminate();
    return {
      migrated,
      prepared,
      exported,
      modes,
      first,
      upgraded,
      limited,
      invalid,
      stale,
    };
  }, fixtures);
  expect(replies.migrated).toMatchObject({
    status: "ready",
    payload: { session: { SchemaVersion: 15 } },
  });
  expect(replies.prepared).toMatchObject({
    status: "ready",
    payload: {
      session: {
        Cards: expect.arrayContaining([
          expect.objectContaining({ Id: "draw", DrawCount: 2 }),
        ]),
      },
    },
  });
  expect(replies.exported).toMatchObject({
    status: "ready",
    payload: { session: { DrawActivationPriority: { CardIds: ["draw"] } } },
  });
  for (const [i, reply] of replies.modes.entries()) {
    expect(reply).toMatchObject({ status: "complete" });
    const rows = (reply.payload as { rows: OddsRow[] }).rows;
    expect(rows.map((row) => row.id)).toEqual(["any", "first", "second", "g"]);
    for (const row of rows) {
      expect(row.accuracy).toBe("Exact");
      expect(Number(row.numerator) / Number(row.denominator)).toBeCloseTo(
        i === 0 ? 1 / 4 : 5 / 12,
        12,
      );
    }
  }
  expect(replies.first).toMatchObject({
    status: "preliminary",
    payload: {
      rows: expect.arrayContaining([
        expect.objectContaining({
          id: "target",
          accuracy: "Bounded",
          numerator: "1",
          denominator: "2",
          lower: expect.anything(),
          upper: expect.anything(),
        }),
      ]),
    },
  });
  expect(replies.upgraded).toMatchObject({
    status: "complete",
    payload: {
      completion: "Success",
      automaticExact: "Completed",
      rows: expect.arrayContaining([
        expect.objectContaining({
          id: "target",
          accuracy: "Exact",
          numerator: "1",
          denominator: "3",
        }),
      ]),
    },
  });
  expect(replies.limited).toMatchObject({
    status: "error",
    payload: { completion: "WorkLimit", message: expect.any(String) },
  });
  expect(replies.invalid.status).toBe("error");
  expect(replies.stale).toMatchObject({
    revision: 3,
    status: "error",
    payload: { completion: "InvalidInput" },
  });
});

test("the combo strip distinguishes a completed Fast estimate from the exact answer", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/#calculator");
  await page.getByRole("button", { name: "Sessions" }).click();
  await page.getByLabel("Open session file").setInputFiles({
    name: "bounded.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ ...boundedSession, FastExecutionStrategy: "FastOnly" }),
    ),
  });
  const strip = page.locator(".calc-strip");
  await expect(strip).toContainText("Any combo 50.000%", { timeout: 25000 });
  await expect(strip).toContainText(/estimate/i);
  await expect(strip).toContainText(/\d+\.\d+%–\d+\.\d+%/);
  await page.getByRole("button", { name: "Results", exact: true }).click();
  await page.getByLabel("Calculation mode").selectOption("exact");
  await expect(strip).toContainText("Any combo 33.333%", { timeout: 15000 });
  await expect(strip).not.toContainText(/estimate/i);
});
