import { expect, test } from "vitest";
import generated from "../../public/generated/content.json";
import { parseDeck, serializeDeck } from "../decks";
import type { Dataset, Deck, Guide } from "../generated/content";
import type { CatalogCard } from "./catalog";
import {
  AmbiguousEntryError,
  edit,
  fromDeck,
  fromReferenceSession,
  groupGuideDecks,
  missingRequirements,
  openingCards,
  toDeck,
  toReferenceSession,
  workspaceWarnings,
} from "./workspace";

const { decks = [], guides = [] } = generated as Dataset;

test("the grouped library opens all 13 generated guide decks and preserves all three sections in both deck formats", () => {
  const library = groupGuideDecks(decks, guides);
  expect(library.map((group) => [group.id, group.decks.length])).toEqual([
    ["toon", 9],
    ["trif-medius", 4],
  ]);
  const listed = library.flatMap((group) =>
    group.decks.map(({ deck }) => deck),
  );
  expect(listed.map(({ id }) => id).sort()).toEqual(
    decks.map(({ id }) => id).sort(),
  );

  for (const deck of listed) {
    const saved = toDeck(fromDeck(deck, new Map()));
    expect(saved).toEqual(deck);
    for (const format of ["ydk", "ydke"] as const) {
      const decoded = parseDeck(serializeDeck(saved, format));
      expect(decoded.main).toEqual(deck.main);
      expect(decoded.extra).toEqual(deck.extra);
      expect(decoded.side).toEqual(deck.side);
    }
  }
});

test("overlapping guides list each deck once and put ungrouped decks in their own group", () => {
  const shared: Deck = { id: "shared", variant: "Deck variant" };
  const ungrouped: Deck = { id: "ungrouped" };
  const guides: Guide[] = [
    {
      id: "first",
      title: "First",
      deck_ids: ["shared", "missing"],
      deck_variant_ids: { shared: ["variant"] },
      variants: [{ id: "variant", title: "Guide variant" }],
    },
    { id: "later", title: "Later", deck_ids: ["shared"] },
  ];
  expect(groupGuideDecks([shared, shared, ungrouped], guides)).toEqual([
    {
      id: "first",
      title: "First",
      decks: [{ deck: shared, variantTitles: ["Guide variant"] }],
    },
    {
      id: null,
      title: "Ungrouped decks",
      decks: [{ deck: ungrouped, variantTitles: [] }],
    },
  ]);
});

const primary: CatalogCard = {
  passcode: 10,
  canonicalId: 10,
  name: "Starter",
  type: "Effect Monster",
  attribute: "DARK",
  race: "Fiend",
  level: 4,
  naturalSection: "main",
  referenceKey: 10,
  faceUrl: null,
  faceStatus: "missing",
  text: null,
};
const alias: CatalogCard = { ...primary, passcode: 11 };
const extra: CatalogCard = {
  ...primary,
  passcode: 20,
  canonicalId: 20,
  name: "Fusion",
  type: "Fusion Monster",
  naturalSection: "extra",
  referenceKey: null,
};
const catalog = new Map(
  [primary, alias, extra].map((card) => [card.passcode, card]),
);

test("alternate art starts grouped, splits into independent targets, and still shares dealt odds", () => {
  const original = fromDeck({ main: [10, 11], side: [10] }, catalog);
  const [first, second] = original.copies;
  expect(first.entryId).toBe(second.entryId);
  const split = edit(original, { type: "split", copyIds: [second.id] });
  const splitId = split.copies[1].entryId;
  expect(splitId).not.toBe(first.entryId);
  expect(toDeck(split).main).toEqual([10, 11]);
  expect(openingCards(split)).toEqual([{ id: "10", copies: 2 }]);
  expect(
    toReferenceSession(split).Cards.map(({ Id, Copies }) => [Id, Copies]),
  ).toEqual([
    [first.entryId, 1],
    [splitId, 1],
  ]);
  expect(() =>
    edit(split, { type: "add", passcode: 10, card: primary }),
  ).toThrow(AmbiguousEntryError);
  const added = edit(split, {
    type: "add",
    passcode: 10,
    card: primary,
    entryId: splitId,
  });
  expect(
    added.copies.filter(({ entryId }) => entryId === splitId),
  ).toHaveLength(2);
});

test("unknown passcodes count, can be corrected, and experimental copies warn across aliases", () => {
  const original = fromDeck(
    { main: [4294967295, 10, 11, 10], side: [11] },
    catalog,
  );
  expect(openingCards(original)).toEqual([
    { id: "4294967295", copies: 1 },
    { id: "10", copies: 3 },
  ]);
  expect(workspaceWarnings(original)).toEqual(
    expect.arrayContaining([
      "Main Deck has 4 cards; expected 40–60.",
      "Unknown card ID: 4294967295.",
      "Card 10 has 4 copies across all sections; general limit is 3.",
    ]),
  );
  const corrected = edit(original, {
    type: "correct",
    copyId: original.copies[0].id,
    passcode: alias.passcode,
    card: alias,
  });
  expect(corrected.copies[0].id).toBe(original.copies[0].id);
  expect(toDeck(corrected).main).toEqual([11, 10, 11, 10]);
  expect(openingCards(corrected)).toEqual([{ id: "10", copies: 4 }]);
  expect(toDeck(original).main).toEqual([4294967295, 10, 11, 10]);
});

test("illegal section moves fail and undo/redo restore position and order", () => {
  const original = fromDeck(
    { main: [10, 11], extra: [20], side: [999] },
    catalog,
  );
  const [first, second, fusion, unknown] = original.copies;
  for (const action of [
    { type: "move", copyId: fusion.id, section: "main" },
    { type: "move", copyId: first.id, section: "extra" },
    { type: "move", copyId: unknown.id, section: "main" },
    { type: "correct", copyId: first.id, passcode: 20, card: extra },
  ] as const)
    expect(() => edit(original, action)).toThrow(/section/i);

  const reordered = edit(original, {
    type: "reorder",
    copyId: first.id,
    index: 1,
  });
  expect(toDeck(reordered).main).toEqual([11, 10]);
  const moved = edit(reordered, {
    type: "move",
    copyId: second.id,
    section: "side",
    index: 0,
  });
  expect(toDeck(moved)).toMatchObject({
    main: [10],
    extra: [20],
    side: [11, 999],
  });
  const undone = edit(moved, { type: "undo" });
  expect(undone.revision).toBeGreaterThan(moved.revision);
  expect(toDeck(undone)).toEqual(toDeck(reordered));
  expect(toDeck(edit(undone, { type: "undo" }))).toEqual(toDeck(original));
  expect(toDeck(edit(undone, { type: "redo" }))).toEqual(toDeck(moved));
});

test("removing the last copy keeps its requirement and re-adding restores the authored row", () => {
  const original = fromDeck({ main: [10] }, catalog);
  const [{ id, entryId }] = original.copies;
  const category = { Name: "Starter" };
  const authored = edit(original, {
    type: "setEntry",
    entryId,
    card: {
      ...original.entries[entryId].card,
      Categories: [category],
      SimulationEnabled: false,
    },
  });
  const combo = {
    Name: "Starter line",
    Cards: [{ CardId: entryId, MinCount: 1, MaxCount: 1 }],
    Categories: [],
  };
  const configured = edit(authored, {
    type: "setReference",
    reference: {
      ...authored.reference,
      Categories: [category],
      Combos: [combo],
    },
    comboIds: ["starter-line"],
  });
  const removed = edit(configured, { type: "remove", copyId: id });
  expect(removed.reference.Combos[0]).toEqual(combo);
  expect(toReferenceSession(removed).Cards[0]).toMatchObject({
    Id: entryId,
    Active: false,
    Copies: 0,
  });
  expect(missingRequirements(removed)).toEqual([
    { comboId: "starter-line", entryId, minimum: 1, available: 0 },
  ]);

  const restored = edit(removed, { type: "add", passcode: 11, card: alias });
  expect(restored.copies[0].entryId).toBe(entryId);
  expect(toReferenceSession(restored).Cards[0]).toMatchObject({
    Id: entryId,
    Active: true,
    Copies: 1,
    Categories: [category],
    SimulationEnabled: false,
  });
  const sideboard = edit(restored, {
    type: "move",
    copyId: restored.copies[0].id,
    section: "side",
  });
  expect(missingRequirements(sideboard)).toEqual(missingRequirements(removed));
  const returned = edit(sideboard, {
    type: "move",
    copyId: restored.copies[0].id,
    section: "main",
  });
  expect(missingRequirements(returned)).toEqual([]);
  const inactive = edit(returned, { type: "activate", entryId, active: false });
  expect(openingCards(inactive)).toEqual([]);
  expect(toDeck(inactive).main).toEqual([11]);
});

test("replacement has fresh settings and retains the previous draft for explicit recovery", () => {
  const configured = edit(fromDeck({ main: [10, 11] }, catalog), {
    type: "setSettings",
    settings: { handSize: 6, mode: "exact" },
  });
  const replacement = edit(configured, {
    type: "replace",
    workspace: fromDeck({ main: [999] }, catalog),
  });
  expect(replacement.revision).toBeGreaterThan(configured.revision);
  expect(replacement.settings).toMatchObject({
    handSize: 5,
    mode: "progressive",
  });
  expect(edit(replacement, { type: "undo" })).toBe(replacement);
  const recovered = edit(replacement, { type: "recover" });
  expect(recovered.settings).toEqual(configured.settings);
  expect(toDeck(recovered)).toEqual(toDeck(configured));
  expect(recovered.copies).toEqual(configured.copies);
});

test("validated reference sessions preserve separate entry IDs and count manual cards in the opening hand", () => {
  const session = {
    SchemaVersion: 15,
    HandSize: 6,
    CalculationModel: "Fast",
    FastExecutionStrategy: "FastOnly",
    Categories: [],
    Combos: [],
    ComboGroups: [],
    DrawActivationPriority: {
      Mode: "CustomPriority",
      CardIds: ["alias", "printed"],
    },
    Cards: [
      {
        Id: "printed",
        Name: "Printed",
        Categories: [],
        Active: true,
        Copies: 2,
        ExternalCardId: 10,
      },
      {
        Id: "alias",
        Name: "Alias",
        Categories: [],
        Active: true,
        Copies: 1,
        ExternalCardId: 11,
      },
      {
        Id: "manual",
        Name: "Manual draw",
        Categories: [],
        Active: true,
        Copies: 3,
      },
    ],
  } as const;
  const state = fromReferenceSession(session, catalog);
  expect(state.entryOrder).toEqual(["printed", "alias", "manual"]);
  expect(state.settings).toMatchObject({ handSize: 6, mode: "fast" });
  expect(openingCards(state)).toEqual([
    { id: "10", copies: 3 },
    { id: "manual:manual", copies: 3 },
  ]);
  expect(toDeck(state).main).toEqual([10, 10, 11]);
  expect(toReferenceSession(state)).toEqual(session);
});

test("re-adding a removed unresolved Extra Deck card requires an explicit section", () => {
  const original = fromDeck({ main: [10], extra: [912] }, catalog);
  const [{ id, entryId }] = original.copies.filter(
    ({ section }) => section === "extra",
  );
  const added = edit(original, { type: "add", passcode: 912 });
  expect(toDeck(added)).toMatchObject({ main: [10], extra: [912, 912] });
  const removed = edit(original, { type: "remove", copyId: id });

  expect(() => edit(removed, { type: "add", passcode: 912 })).toThrow(
    /choose a deck section/i,
  );
  const restored = edit(removed, {
    type: "add",
    entryId,
    passcode: 912,
    section: "extra",
  });
  expect(toDeck(restored)).toMatchObject({ main: [10], extra: [912] });
  expect(openingCards(restored)).toEqual(openingCards(original));
  expect(restored.copies[1].entryId).toBe(entryId);
});

test("legacy null group and color collections are normalized at the reference session boundary", () => {
  const migrated = {
    ...toReferenceSession(fromDeck({ main: [10] }, catalog)),
    ComboGroups: null,
    CategoryColorIndices: null,
  };
  const workspace = fromReferenceSession(migrated, catalog);

  expect(workspace.reference.ComboGroups).toEqual([]);
  expect(workspace.reference.CategoryColorIndices).toEqual({});
  expect(toReferenceSession(workspace)).toMatchObject({
    ComboGroups: [],
    CategoryColorIndices: {},
  });
  expect(openingCards(workspace)).toEqual([{ id: "10", copies: 1 }]);
});
