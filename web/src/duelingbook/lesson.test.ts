import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { replayLinks, replayLessons } from "./lesson";
import demo from "../../../db_replays/simulated.json";
const url = "https://www.duelingbook.com/replay?id=1-10";
const [link] = replayLinks(url);
const catalog = Object.fromEntries(
  demo.plays[0]
    .cards!.slice(0, 5)
    .map((c, i) => [
      c.name!,
      { id: [91500017, 24224830, 42386471, 53094821, 89997728][i], type: 2 },
    ]),
);
catalog["Ash Blossom & Joyous Spring"] = { id: 14558127, type: 1 };
catalog["Toon Kingdom"] = { id: 43175858, type: 0x80002 };

it("extracts both page IDs without evaluating scripts and preserves all link selectors", () => {
  expect(
    [1, 2].map(
      (i) =>
        replayLinks(
          readFileSync(
            "../db_replays/sample_duelingbook_source_" + i + ".html",
            "utf8",
          ),
        )[0].id,
    ),
  ).toEqual(["1106521-87129533", "1106521-87093064"]);
  const links = replayLinks(
    readFileSync("src/duelingbook/toon_vs_meta.md", "utf8"),
  );
  expect(links).toHaveLength(33);
  expect(new Set(links.map((l) => l.id)).size).toBe(20);
});
it("matches the native fixture, including hidden cards, pile movements and turn changes", () => {
  const [doc] = replayLessons(
    demo,
    {
      ...link,
      id: "demo",
      url: "Simulated Toon opening (db_replays/simulated.json)",
    },
    catalog,
  );
  expect(doc).toEqual(
    JSON.parse(
      readFileSync("../tests/fixtures/lessons/duelingbook.ygolesson", "utf8"),
    ),
  );
  expect(doc.graph.nodes[2].presentation).toMatchObject({
    code: 91500017,
    piece: 0,
    to: "spell",
    slot: 2,
  });
  expect(doc.graph.nodes[6].presentation).toMatchObject({
    code: 14558127,
    piece: 100,
    to: "banished",
    side: 1,
  });
  expect(doc.graph.nodes.at(-1)?.presentation).toMatchObject({
    turn: 2,
    side: 1,
    to: "hand",
  });
  expect(doc.graph.nodes[15].presentation?.code).toBeUndefined();
});
it("uses the URL seat, follows a hand shuffle, and omits private information", () => {
  const plays = [
    {
      play: "Pick first",
      username: "Pilot",
      cards: [
        { name: "Hidden" },
        { name: "Hidden" },
        { name: "Toon Bookmark" },
        { name: "Toon Terror" },
      ],
    },
    { play: "Duel message", username: "Opponent", message: "private" },
    {
      play: "Shuffle hand",
      username: "Opponent",
      prev: [57, 56],
      hand: [88, 89],
    },
    { play: "Activate ST", username: "Opponent", id: 89 },
    { play: "Life points", username: "Pilot", life: 6500 },
    { play: "Draw card", username: "Pilot", id: 3, card: { name: "Hidden" } },
  ];
  const [doc] = replayLessons(
    { ...demo, plays },
    replayLinks(url.replace("1-10", "2-10"))[0],
    catalog,
  );
  expect(doc.setup.first).toBe("opponent");
  expect(doc.graph.nodes[2]).toMatchObject({
    actor: "player",
    presentation: { piece: 0, code: 91500017 },
  });
  expect(doc.graph.nodes[3].presentation?.life).toBe(6500);
  expect(JSON.stringify(doc)).not.toMatch(/Hidden|private|Pilot/);
});
it("splits subsequent games, isolates matches and rejects absent games or conflicting IDs", () => {
  const data = {
    duel_id: 10,
    plays: [
      { play: "Start turn", username: "X" },
      { play: "Back to RPS" },
      ...demo.plays,
      { play: "Begin next duel" },
      ...demo.plays,
      { play: "Back to RPS" },
      { play: "Start turn", username: "X" },
    ],
  };
  const [second] = replayLinks(url + "&match=2");
  expect(replayLessons(data, second, catalog).map((d) => d.id)).toEqual([
    "db-1-10-m2-g1",
    "db-1-10-m2-g2",
  ]);
  expect(replayLessons(data, { ...second, game: 2 }, catalog)).toHaveLength(1);
  expect(() => replayLessons(data, { ...second, game: 3 }, catalog)).toThrow(
    /missing/,
  );
  expect(() => replayLessons({ ...data, duel_id: 42 }, link, catalog)).toThrow(
    /ID/,
  );
  expect(() => replayLessons({ plays: [] }, link, catalog)).toThrow();
});

it("keeps the same set monster through a move and reveals it on flip", () => {
  const plays = [
    demo.plays[0],
    { play: "Set monster", username: "Pilot", id: 3, zone: "M-1" },
    { play: "Move", username: "Pilot", id: 3, zone: "M-2" },
    { play: "Flip Summon", username: "Pilot", id: 3 },
    { play: "Normal Summon", username: "Pilot", id: 4, zone: "M-2" },
    { play: "Attack directly", username: "Pilot", id: 3 },
  ];
  const [doc] = replayLessons({ ...demo, plays }, link, catalog);
  const steps = doc.graph.nodes.map((n) => n.presentation);
  expect(steps[2]).toMatchObject({ slot: 1, position: 8, piece: 2 });
  expect(steps[2]).not.toHaveProperty("code");
  expect(steps[3]).toMatchObject({ slot: 1, position: 1, code: 42386471 });
  expect(steps[4]).toMatchObject({ annotation: true });
  expect(steps[4]).not.toHaveProperty("to");
  expect(steps[5]).toMatchObject({ annotation: true });
});
it("rejects invalid replay sizes and malformed seat data", () => {
  expect(() =>
    replayLessons(
      { ...demo, player1: { ...demo.player1, main_total: 61 } },
      link,
      catalog,
    ),
  ).toThrow(/deck totals/);
  expect(() =>
    replayLessons({ ...demo, player3: { username: "C" } }, link, catalog),
  ).toThrow(/Tag/);
  expect(() =>
    replayLessons(
      { plays: Array(513).fill({ play: "Start turn", username: "A" }) },
      link,
      catalog,
    ),
  ).toThrow(/512/);
});
