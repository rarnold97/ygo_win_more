import { expect, test } from "vitest";
import type { Combo } from "./generated/content";
import { branchAvailabilityText } from "./ComboView";
import { comboSvg, layoutCombo, wrappedActionLines } from "./diagram";
const combo: Combo = {
  id: "other",
  title: "Another archetype",
  variant: "synthetic",
  entry: "a",
  steps: [
    { id: "a", action: "First" },
    { id: "b", action: "Next" },
    { id: "c", action: "Fallback" },
  ],
  branches: [
    { id: "ab", source: "a", target: "b", condition: "Continue" },
    {
      id: "ac",
      source: "a",
      target: "c",
      condition: "If stopped",
      category: "interruption",
    },
  ],
  outcomes: [
    { id: "end", step: "b", usage: "Use", follow_up: "Follow" },
    { id: "fallback", step: "c", usage: "Stop", follow_up: "Recover" },
  ],
};
test("branch availability distinguishes material, response, and unknown state", () => {
  const branch = combo.branches![1];
  branch.requirements = [{ count: 1, kind: "monster", description: "One spare monster" }];
  expect(branchAvailabilityText(branch, undefined)).toContain("unknown");
  expect(branchAvailabilityText(branch, [branch.id])).toContain("Missing material: One spare monster");
  expect(branchAvailabilityText(branch, [])).toContain("Opponent response");
});

test("diagram wraps every action line and grows nodes rather than truncating", async () => {
  const action = "If an appropriate Normal Summonable monster remains, use it with Non-Finito to make Purification; Nervedo in GY keeps the search live. The spare monster is an extra requirement.";
  const lines = wrappedActionLines(action);
  expect(lines.join(" ")).toBe(action);
  const longCombo: Combo = {
    ...combo,
    steps: [{ id: "a", action }],
    branches: [],
    outcomes: [{ id: "end", step: "a", usage: "Use", follow_up: "Follow" }],
  };
  const graph = await layoutCombo(longCombo);
  expect(graph.nodes[0].height).toBeGreaterThan(230);
  expect(await comboSvg(longCombo, [])).toContain(action);
});

test("diagram preserves canonical step IDs and branch labels", async () => {
  const graph = await layoutCombo(combo);
  expect(graph.nodes.map((n) => n.id)).toEqual(["a", "b", "c"]);
  expect(graph.edges.map((e) => [e.id, e.source, e.target, e.label])).toEqual([
    ["ab", "a", "b", "Continue"],
    ["ac", "a", "c", "If stopped"],
  ]);
  expect(
    graph.nodes.every(
      (n) => Number.isFinite(n.position.x) && Number.isFinite(n.position.y),
    ),
  ).toBe(true);
});
