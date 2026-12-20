import { expect, it } from "vitest";
import { parseLinks, readDuel, sequences, study } from "./engine";
import { readFileSync } from "node:fs";
const markdown = readFileSync("src/duelingbook/toon_vs_meta.md", "utf8");

it("preserves every listed perspective and match", () => {
  const links = parseLinks(markdown);
  expect(links).toHaveLength(33);
  expect(new Set(links.map((l) => l.id)).size).toBe(20);
  expect(links.filter((l) => l.opponent === "Unchained")).toHaveLength(13);
  expect(links[1].url).toBe(
    "https://www.duelingbook.com/replay?id=1106521-87129184&match=2",
  );
  expect(
    parseLinks(
      "https://evil.duelingbook.com/replay?id=1 https://www.duelingbook.com/replay?id=1&match=-1",
    ),
  ).toEqual([]);
});
it("separates matches, games and players while retaining response indices", () => {
  const moves = readDuel({
    plays: [
      { play: "RPS" },
      { play: "Start turn" },
      { play: "Normal Summon", username: "A", id: 1, card: { name: "Rabbit" } },
      { play: "Activate ST", username: "B", card: { name: "Response" } },
      { play: "Declare", username: "A", id: 1 },
      { play: "Begin next duel" },
      { play: "Start turn" },
      { play: "Declare", username: "A", id: 1 },
      { play: "Back to RPS" },
      { play: "Start turn" },
    ],
  });
  expect(sequences(moves)).toEqual([
    { player: "A", game: 1, turn: 1, steps: [1, 3] },
  ]);
  expect(moves[5]).toMatchObject({ game: 2, card: "" });
  expect(moves[6]).toMatchObject({ match: 2, game: 1, turn: 1 });
  expect(() => readDuel({ action: "Error" })).toThrow();
});
it("counts repeated action pairs once per linked match", () => {
  const links = parseLinks(markdown).filter(
    (link) => link.id === "1106521-87129184",
  );
  const line = [
    { play: "Normal Summon", username: "A", card: { name: "Rabbit" } },
    { play: "Declare", username: "A", card: { name: "Cat" } },
  ];
  const duels = {
    "1106521-87129184": readDuel({
      plays: [...line, ...line, { play: "Back to RPS" }, ...line],
    }),
  };
  expect(study(links, duels).repeated).toEqual([
    {
      pair: "Normal Summon Rabbit → Declare Cat",
      sources: links.map((l) => l.url),
    },
  ]);
});
