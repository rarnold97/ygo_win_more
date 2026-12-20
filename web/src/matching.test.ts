import { expect, it, test } from "vitest";
import type { Card, Combo, Guide } from "./generated/content";
import { matchCombos } from "./matching";
const cards: Card[] = [
  { id: 1, name: "Starter", card_type: "Monster" },
  { id: 2, name: "Spare spell", card_type: "Spell" },
  { id: 3, name: "Second", card_type: "Monster" },
];
const combo: Combo = {
  id: "c",
  title: "Test",
  variant: "test",
  entry: "a",
  starters: [1, 1],
  requirements: [{ kind: "spell-trap", count: 1, exclude: [9] }],
  deck_requirements: { extra: [4] },
  steps: [{ id: "a", action: "Summon" }],
  outcomes: [{ id: "o", step: "a", usage: "Use", follow_up: "Recover" }],
  review: "source-checked",
  legality: "current",
  branches: [
    {
      id: "branch",
      source: "a",
      target: "a",
      condition: "Extra card",
      requirements: [{ cards: [3], count: 1 }],
    },
  ],
};
const guide: Guide = { id: "test", title: "Test", combos: [combo] };
test("copies and constrained spare use distinct cards", () => {
  expect(matchCombos([1, 2], null, guide, "current", cards)[0].eligible).toBe(
    false,
  );
  expect(
    matchCombos([1, 1, 1], null, guide, "current", cards)[0].eligible,
  ).toBe(false);
  expect(
    matchCombos([1, 1, 9], null, guide, "current", cards)[0].eligible,
  ).toBe(false);
  expect(
    matchCombos(
      [1, 1, 2],
      { main: [1, 1, 2], extra: [4] },
      guide,
      "current",
      cards,
    )[0].eligible,
  ).toBe(true);
});
test("unknown deck is provisional and extra prerequisites checked", () => {
  const result = matchCombos([1, 1, 2], null, guide, "current", cards)[0];
  expect(result.missingDeckVerification).toBe(true);
  expect(
    matchCombos(
      [1, 1, 2],
      { main: [1, 1, 2], extra: [] },
      guide,
      "current",
      cards,
    )[0].eligible,
  ).toBe(false);
  expect(result.conditionalBranchIds).toEqual(["branch"]);
  expect(
    matchCombos(
      [1, 1, 2, 3],
      { main: [1, 1, 2, 3], extra: [4] },
      guide,
      "current",
      cards,
    )[0].conditionalBranchIds,
  ).toEqual([]);
});
test("historical and disputed cannot leak into current recommendations", () => {
  for (const change of [
    { legality: "historical" as const },
    { review: "disputed" as const },
    { review: "draft" as const },
  ]) {
    const g = { ...guide, combos: [{ ...combo, ...change }] };
    expect(
      matchCombos(
        [1, 1, 2],
        { main: [1, 1, 2], extra: [4] },
        g,
        "current",
        cards,
      ),
    ).toEqual([]);
  }
});
test("backtracking saves restricted spares", () => {
  const g = {
    ...guide,
    combos: [
      {
        ...combo,
        starters: [1],
        requirements: [
          { kind: "any" as const, count: 1 },
          { cards: [2], count: 1 },
        ],
      },
    ],
  };
  expect(
    matchCombos(
      [1, 2, 3],
      { main: [1, 2, 3], extra: [4] },
      g,
      "current",
      cards,
    )[0].eligible,
  ).toBe(true);
});

test("hard-drawn one-of Deck targets are not still in the Deck", () => {
  const g = { ...guide, combos: [{ ...combo, deck_targets: [3] }] };
  expect(
    matchCombos(
      [1, 1, 2, 3],
      { main: [1, 1, 2, 3], extra: [4] },
      g,
      "current",
      cards,
    )[0].eligible,
  ).toBe(false);
  expect(
    matchCombos(
      [1, 1, 2],
      { main: [1, 1, 2, 3], extra: [4] },
      g,
      "current",
      cards,
    )[0].eligible,
  ).toBe(true);
});

it("does not guarantee conditional Kitt", () => {
  const g = {
    ...guide,
    combos: [
      {
        ...combo,
        id: "kitt",
        variant_ids: ["tri"],
        starters: [1],
        requirements: [{ kind: "any" as const, count: 2 }],
        deck_requirements: { main: [1, 3, 3], extra: [4, 4] },
        deck_targets: [3, 3],
      },
    ],
  };
  const hand = [1, 2, 2];
  const list = { main: [...hand, 3, 3], extra: [4, 4] };
  const [noDeck] = matchCombos(hand, null, g, "current", cards, "tri");
  const [validDeck] = matchCombos(hand, list, g, "current", cards, "tri");
  expect(noDeck.eligible).toBe(false);
  expect(noDeck.missingDeckVerification).toBe(true);
  expect(validDeck.eligible).toBe(true);
  expect(matchCombos(hand, list, g, "current", cards, "pure")).toEqual([]);
  expect(
    matchCombos(hand, { ...list, extra: [4] }, g, "current", cards, "tri")[0]
      .eligible,
  ).toBe(false);
  expect(
    matchCombos([1, 2, 3], list, g, "current", cards, "tri")[0].eligible,
  ).toBe(false);
});

it("checks the whole Main multiset even for a targetless route", () => {
  const hand = [1, 1, 2, 3];
  for (const main of [undefined, [], [1, 2, 3], [1, 1, 2]]) {
    const [result] = matchCombos(
      hand,
      { main, extra: [4] },
      guide,
      "current",
      cards,
    );
    expect(result.eligible).toBe(false);
    expect(result.deckWarnings.join(" ")).toContain("not in Main Deck");
  }
  expect(
    matchCombos(hand, { main: hand, extra: [4] }, guide, "current", cards)[0]
      .eligible,
  ).toBe(true);
});

test("all routes remain browsable but a recognized list cannot match another variant", () => {
  const g = {
    ...guide,
    variants: [
      { id: "pure", title: "Pure" },
      { id: "tri", title: "Tri" },
    ],
    combos: [
      { ...combo, variant_ids: ["tri"] },
      { ...combo, id: "shared" },
    ],
  };
  const results = matchCombos(
    [1, 1, 2],
    { id: "reference", main: [1, 1, 2], extra: [4], variant_id: "pure" },
    g,
    "current",
    cards,
  );
  expect(results.map((m) => m.comboId)).toEqual(["c", "shared"]);
  expect(results.map((m) => m.eligible)).toEqual([false, true]);
  expect(results[0].deckWarnings.join(" ")).toContain("Pure");
});
