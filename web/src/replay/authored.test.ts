// @vitest-environment node

import { readFileSync, readdirSync } from "node:fs";
import { URL } from "node:url";
import { test, expect } from "vitest";
import { validateAuthoredReplays } from "../../scripts/validate-replays.ts";
import type { Condition, ReplayDefinition } from "../generated/replay";
import { watchRoute, matches, applyAction } from "./engine";
import { replay as fixture } from "./fixtures";

const directory = new URL("../../../data/replays/", import.meta.url);
const sidecars = readdirSync(directory)
  .filter((name) => name.endsWith(".json"))
  .sort()
  .map((name): ReplayDefinition =>
    JSON.parse(readFileSync(new URL(name, directory), "utf8")),
  );

test.each(sidecars)("executes every authored path of $id", (replay) => {
  expect(() => validateAuthoredReplays({ replays: [replay] })).not.toThrow();
});

test("verified current opening reaches a semantic endpoint", () => {
  const replay = sidecars.find(
    (r) =>
      r.guide_id === "trif-medius" &&
      r.combo_id === "lucina-to-theorealized-medius",
  );
  expect(replay).toBeDefined();
  const r = replay!;
  const frames = watchRoute(r, []);
  const last = frames.at(-1)!;
  const endpoint: Condition[] = [
    { card_id: 31822037, zone: "emz:1" }, // Purification
    { card_id: 24092792, zone: "player:s", position: "faceup" }, // Rhapsodia
    { card_id: 12375297, zone: "player:gy" }, // Peacock
    { fact: "normal-spent" },
    { fact: "purification:searched" },
    { card_id: 90875418, zone: "player:hand" }, // Theorealized Medius
  ];
  expect(last.node).toBe("s5");
  expect(matches(last.board, endpoint)).toBe(true);
  expect(r.opening.instances?.filter((i) => i.card_id == null)).toHaveLength(4);
  const beforeSearch = frames.find((frame) => frame.node === "s4")!.board;
  const fake = applyAction(beforeSearch, {
    id: "fake",
    label: "Move only",
    kind: "move",
    moves: [{ instance: "theo", zone: "player:hand" }],
  });
  expect(
    matches(
      fake,
      endpoint.filter((c) => c.fact !== "purification:searched"),
    ),
  ).toBe(true);
  expect(matches(fake, endpoint)).toBe(false);
  expect(frames[0].board).toEqual(r.opening);
});

test("checks a shared continuation against both incoming boards", () => {
  const replay: ReplayDefinition = structuredClone(fixture);
  replay.nodes.push(
    { id: "merge", conditions: [{ fact: "merged" }] },
    { id: "end", conditions: [{ fact: "complete" }] },
  );
  replay.edges.push(
    {
      id: "right",
      source: "s1",
      target: "merge",
      actions: [
        { id: "right", label: "Right", kind: "fact", facts: ["merged"] },
      ],
    },
    {
      id: "left",
      source: "s1",
      target: "merge",
      actions: [
        {
          id: "left",
          label: "Left",
          kind: "fact",
          facts: ["merged", "resource"],
        },
      ],
    },
    {
      id: "finish",
      source: "merge",
      target: "end",
      actions: [
        {
          id: "finish",
          label: "Finish",
          kind: "fact",
          facts: ["complete"],
          requires: ["resource"],
        },
      ],
    },
  );
  expect(() => validateAuthoredReplays({ replays: [replay] })).toThrow(
    /right -> finish.*prerequisite missing/,
  );

  const finish = replay.edges.at(-1)!;
  finish.requires = ["resource"];
  expect(() => validateAuthoredReplays({ replays: [replay] })).not.toThrow();

  finish.requires = ["never-produced"];
  expect(() => validateAuthoredReplays({ replays: [replay] })).toThrow(
    "no eligible incoming board for finish",
  );
});
