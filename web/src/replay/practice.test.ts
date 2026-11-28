import { readFileSync } from "node:fs";
import type { ReplayDefinition } from "../generated/replay";
import { test, expect } from "vitest";
import { startPractice, advancePractice, recommended } from "./practice";
import { replay, search } from "./fixtures";

const lucinaReplay: ReplayDefinition = JSON.parse(
  readFileSync(
    "../data/replays/trif-medius--lucina-to-theorealized-medius.json",
    "utf8",
  ),
);

test("Return to s1 restores both hands and the pre-Droll response window", () => {
  const opening = {
    ...lucinaReplay.opening,
    instances: [
      ...lucinaReplay.opening.instances!,
      ...replay.opening.instances!.filter((i) => i.owner === "opponent"),
    ],
  };
  let s = startPractice(lucinaReplay, opening);
  const openingActions = lucinaReplay.edges[0].actions;
  for (const action of openingActions.slice(0, -1))
    s = advancePractice(s, { kind: "action", action });
  const beforeS1 = s.board;
  s = advancePractice(s, { kind: "action", action: openingActions.at(-1)! });
  expect(s.anchor.node).toBe("s1");
  expect(s.board.window).toBe("after-add");
  const atS1 = s.board;

  s = advancePractice(s, {
    kind: "action",
    action: {
      id: "droll",
      label: "Droll",
      kind: "activate",
      costs: [{ instance: "droll", zone: "opponent:gy" }],
      effect: { id: "droll", label: "Droll", kind: "droll" },
    },
  });
  s = advancePractice(s, {
    kind: "action",
    action: { id: "resolve", label: "Resolve", kind: "resolve" },
  });
  expect(s.board.facts).toContain("droll");
  expect(s.board.window).toBe("none");
  expect(s.board.instances?.find((i) => i.id === "droll")?.zone).toBe(
    "opponent:gy",
  );

  const returned = advancePractice(s, { kind: "return" });
  expect(returned.anchor.node).toBe("s1");
  expect(returned.board).toEqual(atS1);
  expect(returned.board.facts).not.toContain("droll");
  expect(returned.board.window).toBe("after-add");
  expect(
    returned.board.instances
      ?.filter((i) => i.zone === "player:hand")
      .map((i) => i.id),
  ).toEqual(["peacock", "unknown-0", "unknown-1", "unknown-2", "unknown-3"]);
  expect(
    returned.board.instances
      ?.filter((i) => i.zone === "opponent:hand")
      .map((i) => i.id),
  ).toEqual(["ash", "droll"]);
  expect(advancePractice(returned, { kind: "undo" }).board).toEqual(beforeS1);
});

test("returning Lucina to hand invalidates in-flight progress without refunding her summon", () => {
  const start = startPractice(lucinaReplay, lucinaReplay.opening);
  const summoned = advancePractice(start, {
    kind: "action",
    action: recommended(start)[0],
  });
  expect(recommended(summoned).map((a) => a.id)).toEqual(["lucina-search"]);
  const move = {
    id: "manual-move",
    label: "Manual move",
    kind: "move" as const,
    manual: true,
  };
  const unrelated = advancePractice(summoned, {
    kind: "action",
    action: { ...move, moves: [{ instance: "unknown-0", zone: "player:gy" }] },
  });
  expect(unrelated.completed).toEqual(summoned.completed);

  const inHand = advancePractice(summoned, {
    kind: "action",
    action: { ...move, moves: [{ instance: "lucina", zone: "player:hand" }] },
  });
  expect(inHand.anchor.node).toBe("start");
  expect(inHand.completed).toEqual([]);
  expect(inHand.board.facts).toContain("summoned:lucina");
  expect(recommended(inHand)).toEqual([]);
  expect(inHand.status).toContain("No documented continuation");

  const onField = advancePractice(inHand, {
    kind: "action",
    action: { ...move, moves: [{ instance: "lucina", zone: "player:m3" }] },
  });
  expect(recommended(summoned).map((a) => a.id)).toEqual(["lucina-search"]);
  const undone = advancePractice(inHand, { kind: "undo" });
  expect(undone.completed).toEqual(summoned.completed);
  expect(undone.board).toEqual(summoned.board);
});
test("intermediate action, match, actual anchor and exact undo", () => {
  const start = startPractice(replay, replay.opening);
  const a = advancePractice(start, { kind: "action", action: search });
  expect(a.status).not.toContain("not matched");
  const b = advancePractice(a, {
    kind: "action",
    action: { id: "r", label: "Resolve", kind: "resolve" },
  });
  expect(b.anchor.node).toBe("s1");
  const off = advancePractice(b, {
    kind: "action",
    action: {
      id: "m",
      label: "Experiment",
      kind: "move",
      moves: [{ instance: "peacock", zone: "player:gy" }],
    },
  });
  expect(off.board.instances?.find((i) => i.id === "peacock")?.zone).toBe(
    "player:gy",
  );
  expect(advancePractice(off, { kind: "return" }).board).toEqual(b.board);
  expect(advancePractice(b, { kind: "undo" }).board).toEqual(a.board);
  expect(advancePractice(b, { kind: "undo" }).anchor.node).toBe("start");
});
test("test-only graph convergence, ambiguity and branch gates", () => {
  const graph: ReplayDefinition = {
    ...replay,
    nodes: [
      ...replay.nodes,
      { id: "s2", conditions: [{ fact: "search:resolved" }] },
    ],
    edges: [...replay.edges, { ...replay.edges[0], id: "fork", target: "s2" }],
  };
  let s = advancePractice(startPractice(graph, graph.opening), {
    kind: "action",
    action: search,
  });
  s = advancePractice(s, {
    kind: "action",
    action: { id: "r", label: "Resolve", kind: "resolve" },
  });
  expect(s.candidates).toEqual(["s1", "s2"]);
  expect(s.anchor.node).toBe("start");
  const chosen = advancePractice(s, { kind: "choose", node: "s2" });
  expect(chosen.anchor.node).toBe("s2");
  expect(chosen.board).toEqual(s.board);
  const passed = advancePractice(chosen, {
    kind: "action",
    action: { id: "pass", label: "Pass", kind: "pass" },
  });
  expect(passed.board.window).toBe("none");
  expect(advancePractice(passed, { kind: "return" }).board).toEqual(
    chosen.board,
  );
});

test("equivalent instances bind hints and moves instead of teleporting canonical copy", () => {
  const graph: ReplayDefinition = {
    ...replay,
    opening: {
      ...replay.opening,
      instances: [
        ...replay.opening.instances!,
        { id: "spare", card_id: 2, zone: "player:hand" },
      ],
    },
    edges: [
      {
        id: "opening",
        source: "start",
        target: "s1",
        actions: [
          {
            id: "normal",
            label: "Summon",
            kind: "move" as const,
            moves: [{ instance: "peacock", zone: "player:m1" }],
            conditions: [{ card_id: 2, zone: "player:hand" }],
            facts: ["search:resolved"],
          },
        ],
      },
    ],
  };
  const s = startPractice(graph, graph.opening);
  const action = recommended(s)[0];
  expect(action.moves![0].instance).toBe("spare");
  const done = advancePractice(s, { kind: "action", action });
  expect(done.board.instances?.find((i) => i.id === "peacock")?.zone).toBe(
    "player:deck",
  );
  expect(done.board.instances?.find((i) => i.id === "spare")?.zone).toBe(
    "player:m1",
  );
});

test("two different paths converge at a common checkpoint on test-only graph", () => {
  const graph: ReplayDefinition = {
    ...replay,
    nodes: [
      { id: "left", conditions: [{ fact: "left" }] },
      { id: "right", conditions: [{ fact: "right" }] },
      { id: "merge", conditions: [{ fact: "merged" }] },
    ],
    edges: [
      {
        id: "l",
        source: "start",
        target: "left",
        actions: [
          { id: "l", label: "Left", kind: "fact" as const, facts: ["left"] },
        ],
      },
      {
        id: "r",
        source: "start",
        target: "right",
        actions: [
          { id: "r", label: "Right", kind: "fact" as const, facts: ["right"] },
        ],
      },
      {
        id: "lm",
        source: "left",
        target: "merge",
        actions: [
          {
            id: "lm",
            label: "Merge",
            kind: "fact" as const,
            facts: ["merged"],
          },
        ],
      },
      {
        id: "rm",
        source: "right",
        target: "merge",
        actions: [
          {
            id: "rm",
            label: "Merge",
            kind: "fact" as const,
            facts: ["merged"],
          },
        ],
      },
    ],
  };
  for (const id of ["l", "r"]) {
    let s = startPractice(graph, graph.opening);
    s = advancePractice(s, {
      kind: "action",
      action: graph.edges.find((e) => e.id === id)!.actions[0],
    });
    s = advancePractice(s, { kind: "action", action: recommended(s)[0] });
    expect(s.anchor.node).toBe("merge");
  }
});

test("interruption stops documented line without stopping manual play", () => {
  let s = advancePractice(startPractice(replay, replay.opening), {
    kind: "action",
    action: search,
  });
  s = advancePractice(s, {
    kind: "action",
    action: {
      id: "ash",
      label: "Ash",
      kind: "activate",
      costs: [{ instance: "ash", zone: "opponent:gy" }],
      effect: { id: "ash", label: "Ash", kind: "ash", target: "search" },
    },
  });
  expect(recommended(s)).toEqual([]);
  s = advancePractice(s, {
    kind: "action",
    action: { id: "resolve", label: "Resolve Ash", kind: "resolve" },
  });
  expect(recommended(s).map((a) => a.id)).toEqual(["r"]);
  s = advancePractice(s, {
    kind: "action",
    action: { id: "r", label: "Resolve", kind: "resolve" },
  });
  expect(s.status).toContain("No documented continuation");
  expect(recommended(s)).toEqual([]);
  expect(s.board.facts).toContain("used:search");
  const moved = advancePractice(s, {
    kind: "action",
    action: {
      id: "edit",
      label: "Experiment",
      kind: "move",
      moves: [{ instance: "lucina", zone: "player:m2" }],
    },
  });
  expect(moved.board.instances?.find((i) => i.id === "lucina")?.zone).toBe(
    "player:m2",
  );
});

test("authored resolve hints follow the top chain link in order", () => {
  const graph: ReplayDefinition = {
    ...replay,
    edges: [
      {
        ...replay.edges[0],
        actions: [
          search,
          {
            id: "ash",
            label: "Ash",
            kind: "activate",
            effect: { id: "ash", label: "Ash", kind: "ash", target: "search" },
          },
          { id: "resolve-ash", label: "Resolve Ash", kind: "resolve" },
          { id: "resolve-search", label: "Resolve search", kind: "resolve" },
        ],
      },
    ],
  };
  let s = startPractice(graph, graph.opening);
  for (const action of graph.edges[0].actions.slice(0, 2))
    s = advancePractice(s, { kind: "action", action });
  expect(recommended(s).map((a) => a.id)).toEqual(["resolve-ash"]);
  s = advancePractice(s, { kind: "action", action: recommended(s)[0] });
  expect(recommended(s).map((a) => a.id)).toEqual(["resolve-search"]);
});

test("untriggered interruption branch is ineligible even if its board matches", () => {
  const graph: ReplayDefinition = {
    ...replay,
    nodes: [
      ...replay.nodes,
      { id: "interrupted", conditions: [{ fact: "search:resolved" }] },
    ],
    edges: [
      ...replay.edges,
      {
        ...replay.edges[0],
        id: "interrupt",
        target: "interrupted",
        requires: ["opponent:interrupted"],
      },
    ],
  };
  let s = advancePractice(startPractice(graph, graph.opening), {
    kind: "action",
    action: search,
  });
  s = advancePractice(s, {
    kind: "action",
    action: { id: "r", label: "Resolve", kind: "resolve" },
  });
  expect(s.anchor.node).toBe("s1");
  expect(s.candidates).not.toContain("interrupted");
});
