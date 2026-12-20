import { expect, it } from "vitest";
import type { Dataset, Guide, Finding } from "./generated/content";
import { guideScope } from "./guideScope";

it("scopes evidence", () => {
  const guide: Guide = {
    id: "trif-medius",
    title: "Medius",
    deck_ids: ["a", "b", "c"],
    deck_variant_ids: { a: [], b: ["pure", "hybrid"] },
    sections: [
      { id: "intro", title: "Intro", body: "", citations: ["lesson"] },
    ],
    combos: [
      {
        id: "shared",
        title: "Route",
        variant: "",
        entry: "s1",
        steps: [{ id: "s1", action: "Play", citations: ["step"] }],
        outcomes: [],
        deck_requirements: { extra: [42] },
      },
    ],
  };
  const toon: Guide = { id: "toon", title: "Toon", deck_ids: [] };
  const data: Dataset = {
    guides: [guide, toon],
    decks: ["a", "b", "c", "foreign"].map((id) => ({
      id,
      variant_id: id === "b" ? "other" : "pure",
      sources: id === "foreign" ? ["foreign"] : ["event", "mirror"],
    })),
    cards: [{ id: 42, name: "Required", sources: ["text"] }],
    sources: ["event", "mirror", "lesson", "step", "text", "foreign"].map(
      (id) => ({
        id,
        title: id,
        kind: id === "event" || id === "mirror" ? "tournament" : "reference",
      }),
    ),
  };
  const findings: Finding[] = [
    {
      guide_id: "toon",
      record_id: "shared",
      code: "review",
      message: "foreign",
    },
    {
      guide_id: guide.id,
      record_id: "shared",
      code: "review",
      message: "ours",
    },
    { record_id: "a", code: "restriction", message: "deck" },
  ];
  const medius = guideScope(data, guide, findings);
  const other = guideScope(data, toon, findings);
  expect(medius.tournamentCount).toBe(3);
  expect(medius.sources.map((s) => s.id)).toEqual([
    "event",
    "mirror",
    "lesson",
    "step",
    "text",
  ]);
  expect(medius.findings.map((f) => f.message)).toEqual(["ours", "deck"]);
  expect(other.decks).toEqual([]);
  expect(other.sources).toEqual([]);
  expect(
    guideScope(data, guide, findings, "pure").decks.map((d) => d.id),
  ).toEqual(["b", "c"]);
  expect(guideScope(data, guide, findings, "other").decks).toEqual([]);
});
