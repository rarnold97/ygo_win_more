import { expect, test } from "vitest";
import fixtures from "../../tests/fixtures/deck-codecs.json";
import { parseDeck, serializeDeck, validateImportedDeck } from "./decks";

test("Python/browser codec parity and order", () => {
  for (const fixture of fixtures) {
    const deck = parseDeck(fixture.url);
    expect(deck.main).toEqual(fixture.main);
    expect(deck.extra).toEqual(fixture.extra);
    expect(deck.side).toEqual(fixture.side);
    expect(serializeDeck(deck, "ydke")).toBe(fixture.url);
    expect(parseDeck(serializeDeck(deck, "ydk")).main).toEqual(fixture.main);
  }
});
test("imported decks report structural, copy, unknown, and snapshot limitations", () => {
  const deck = parseDeck("#main\n94145021\n94145021\n94145021\n94145021\n#extra\n!side");
  const warnings = validateImportedDeck(deck, [{ id: 94145021, name: "Droll" }]);
  expect(warnings).toContain("Main Deck has 4 cards; expected 40–60.");
  expect(warnings).toContain("Card 94145021 has 4 copies across all sections; general limit is 3.");
  expect(warnings.some((warning) => warning.includes("snapshot restrictions are not checked"))).toBe(true);

  const unknown = validateImportedDeck(parseDeck("#main\n999\n#extra\n!side"), []);
  expect(unknown).toContain("Unknown card ID: 999.");
});

test("strict YDK and YDKE errors", () => {
  for (const value of [
    "ydke://AA==!!!",
    "ydke://==!!!",
    "ydke://@@==!!!",
    "ydke://AQAAAA==!!",
    "ydke://AQAAAA==!!!!",
    "#main\n4294967296",
    "#main\nbad",
    "1",
    "x".repeat(1048577),
  ])
    expect(() => parseDeck(value)).toThrow();
  expect(() => parseDeck("#main\nbad")).toThrow(/line 2/);
  expect(parseDeck("\ufeff#main\r\n1\r\n#extra\n2\n! side\n3").side).toEqual([
    3,
  ]);
  expect(parseDeck("#main\n1\n#side\n2").side).toEqual([2]);
});
