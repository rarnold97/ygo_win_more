import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { MetaEdition } from "./generated/metaEdition";
import { CounterMatrix, comparable, differences } from "./CounterMatrix";

afterEach(cleanup);
const a = {
  effective: "2026-10-19",
  format: "TCG Advanced",
  region: "TCG",
  banlist_digest: "list",
  method_version: 1,
  report: {
    effective: "2026-10-19",
    collection_cutoff: "2026-11-01",
    method: "latest-100-top-eight-v1",
    version: 1,
    cohort: "TCG Advanced top-eight finishes, >8 players",
    rule_version: "1",
    rule_digest: "rules",
    sample_ids: ["x"],
    sample_size: 1,
    zone_usage: { main: { 1: [1, 1] } },
    rows: [
      { parent_id: "toon", name: "Toon" },
      { parent_id: "other", name: "Other" },
    ],
  },
  observations: [{ id: "x", event_at: "2026-11-01T00:00:00Z" }],
  cards: [{ id: 1, name: "Veiler" }],
  citations: [{ id: "lesson", title: "Lesson" }],
  matchups: ["Pure Toon", "Toon Tri-Brigade"].map((title) => ({
    id: title,
    title,
    parent_id: "toon",
    variant_id: title,
    advice_ids: [title],
  })),
  advice: ["Pure Toon", "Toon Tri-Brigade"].map((title, i) => ({
    id: title,
    opponent_id: "toon",
    opponent_variant_id: title,
    category: "hand-trap",
    cards: [1],
    direction: "second",
    window: "Before exit",
    status: "reviewed",
    citations: ["lesson"],
    rating: i ? "preferred" : "low impact",
    comparison: { answers: "one", target: "target", timing: "main" },
  })),
} as unknown as MetaEdition;
it("keeps unknown distinct from low impact", () => {
  render(<CounterMatrix edition={a} category="hand-trap" />);
  expect(screen.getByText("Unknown")).toBeVisible();
  expect(screen.getByRole("row", { name: /Other/ })).toHaveTextContent(
    "Unknown",
  );
  expect(screen.getByText("low impact")).toBeVisible();
});
it("separates variant answers", () => {
  render(<CounterMatrix edition={a} category="hand-trap" />);
  const row = within(screen.getByRole("row", { name: /Pure Toon/ }));
  expect(
    row.getByRole("button", { name: /Pure Toon.*low impact/i }),
  ).toBeVisible();
  expect(
    row.getByRole("button", { name: /Toon Tri-Brigade.*preferred/i }),
  ).toBeVisible();
  expect(row.queryByRole("button", { name: /^preferred$/i })).toBeNull();
});
it("keeps parent scope separate from variant windows even with shared advice", () => {
  const shared = {
    ...a.advice[0],
    id: "shared",
    opponent_variant_id: null,
    window: "After search",
  };
  render(
    <CounterMatrix
      category="hand-trap"
      edition={{
        ...a,
        advice: [...a.advice, shared],
        matchups: a.matchups.map((m) => ({
          ...m,
          advice_ids: [...m.advice_ids, "shared"],
        })),
      }}
    />,
  );
  expect(
    screen.getByRole("button", { name: /Parent.*After search/i }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: /Pure Toon.*Before exit/i }),
  ).toBeVisible();
});
it("suppresses invalid deltas", () => {
  const b = {
    ...a,
    observations: [
      { ...a.observations[0], id: "y", event_at: "2026-11-04T00:00:00Z" },
    ],
    report: {
      ...a.report!,
      sample_ids: ["y"],
      collection_cutoff: "2026-11-05",
    },
  };
  // Distinct IDs and sampled days, but both collections start on Oct 19.
  expect(comparable(a, b)).toBe(false);
  expect(differences(a, b)).toEqual(["Overlapping collection windows"]);
  const changedRules = { ...b, report: { ...b.report, rule_digest: "new" } };
  expect(comparable(a, changedRules)).toBe(false);
  for (const change of [
    { report: null },
    { report: { ...b.report, effective: "2026-10-21" } },
    { report: { ...b.report, collection_cutoff: "2026-11-01" } },
    { observations: [{ ...b.observations[0], event_at: "invalid" }] },
    { region: "OCG" },
    { format: "other" },
    { effective: "2026-10-20" },
    { banlist_digest: "new" },
    { method_version: 2 },
    { observations: a.observations },
    { observations: [{ ...a.observations[0], id: "y" }] },
    ...["method", "cohort", "rule_version"].map((key) => ({
      report: { ...b.report, [key]: "new" },
    })),
    {
      report: { ...b.report, sample_ids: ["x"] },
      observations: [{ ...b.observations[0], id: "x" }],
    },
  ]) {
    const other = { ...b, ...change } as MetaEdition;
    expect(comparable(a, other)).toBe(false);
    expect(
      differences(a, other).filter(
        (reason) => reason !== "Overlapping collection windows",
      ).length,
    ).toBeGreaterThan(0);
  }
});
