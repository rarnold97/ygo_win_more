import { opening, search, replay } from "./fixtures";
import { expect, test } from "vitest";
import { applyAction, matches, watchRoute, eligibility } from "./engine";
test("Ash negates before addition, reverse resolution and immutable rewind", () => {
  const active = applyAction(opening, search);
  expect(eligibility(active, "droll")).toEqual({
    kind: "blocked",
    reason: "No card has been added from the Main Deck yet.",
  });
  const response = applyAction(active, {
    id: "ash",
    label: "Ash",
    kind: "activate",
    costs: [{ instance: "ash", zone: "opponent:gy" }],
    effect: { id: "ash", label: "Ash", kind: "ash", target: "search" },
  });
  const first = applyAction(response, {
    id: "resolve",
    label: "Resolve",
    kind: "resolve",
  });
  expect(first.window).toBe("resolving");
  expect(() => applyAction(first, search)).toThrow();
  const done = applyAction(first, {
    id: "resolve",
    label: "Resolve",
    kind: "resolve",
  });
  expect(done.instances!.find((i) => i.id === "peacock")?.zone).toBe(
    "player:deck",
  );
  expect(done.window).toBe("none");
  expect(active.instances!.find((i) => i.id === "ash")?.zone).toBe(
    "opponent:hand",
  );
  expect(opening.chain).toHaveLength(0);
});
test("Droll only follows a successful addition and prevents subsequent additions", () => {
  const added = applyAction(applyAction(opening, search), {
    id: "r",
    label: "Resolve",
    kind: "resolve",
  });
  expect(added.window).toBe("after-add");
  expect(eligibility(added, "droll").kind).toBe("supported");
  const d = applyAction(added, {
    id: "d",
    label: "Droll",
    kind: "activate",
    costs: [{ instance: "droll", zone: "opponent:gy" }],
    effect: { id: "droll", label: "Droll", kind: "droll" },
  });
  const locked = applyAction(d, { id: "r", label: "Resolve", kind: "resolve" });
  expect(locked.facts).toContain("droll");
  expect(locked.instances!.find((i) => i.id === "peacock")?.zone).toBe(
    "player:hand",
  );
  expect(() => applyAction(locked, search)).toThrow(/Droll/);
});
test("structural validation and semantic conditions", () => {
  expect(() =>
    applyAction(opening, {
      id: "m",
      label: "move",
      kind: "move",
      moves: [{ instance: "peacock", zone: "player:m3" }],
    }),
  ).toThrow(/occupied/);
  expect(matches(opening, [{ fact: "search:resolved" }])).toBe(false);
  expect(matches(opening, [{ card_id: 1, zone: "player:m" }])).toBe(true);
  const unknown = {
    ...opening,
    instances: [
      ...(opening.instances ?? []),
      { id: "u", zone: "player:hand", card_id: null },
    ],
  };
  expect(() =>
    applyAction(unknown, {
      id: "c",
      label: "cost",
      kind: "move",
      typed_cost: true,
      costs: [{ instance: "u", zone: "player:gy" }],
    }),
  ).toThrow(/unspecified/);
  expect(
    applyAction(unknown, {
      id: "c",
      label: "Discard",
      kind: "move",
      costs: [{ instance: "u", zone: "player:gy" }],
    }).instances!.at(-1)?.zone,
  ).toBe("player:gy");
});
test("watch is deterministic and stops at forks", () => {
  expect(watchRoute(replay, [])).toEqual(watchRoute(replay, []));
  expect(watchRoute(replay, []).at(-1)?.node).toBe("s1");
  const fork = {
    ...replay,
    edges: [...replay.edges, { ...replay.edges[0], id: "other" }],
  };
  expect(watchRoute(fork, [])).toHaveLength(1);
  expect(watchRoute(fork, ["start"])).toHaveLength(3);
});
test("authored actions cannot teleport missing material or ignore locks", () => {
  expect(() =>
    applyAction(opening, {
      ...search,
      conditions: [{ card_id: 2, zone: "player:hand" }],
    }),
  ).toThrow(/Prerequisite/);
  expect(() =>
    applyAction(
      { ...opening, facts: ["synchro-only"] },
      {
        id: "link",
        label: "Link",
        kind: "move",
        conditions: [{ fact: "synchro-only", absent: true }],
      },
    ),
  ).toThrow(/Prerequisite/);
});

test("checkpoint conditions enforce exact slots, materials, positions and unspent effects", () => {
  const board = {
    ...opening,
    instances: [
      ...opening.instances!,
      { id: "xyz", card_id: 9, zone: "emz:1", position: "attack" as const },
      { id: "mat", card_id: 10, zone: "material", host: "xyz" },
    ],
  };
  expect(matches(board, [{ card_id: 1, zone: "player:m2" }])).toBe(false);
  expect(matches(board, [{ card_id: 1, zone: "player:m" }])).toBe(true);
  expect(
    matches(board, [{ card_id: 10, zone: "material", host_card: 9 }]),
  ).toBe(true);
  expect(
    matches(board, [{ card_id: 10, zone: "material", host_card: 8 }]),
  ).toBe(false);
  expect(
    matches(board, [{ card_id: 9, zone: "emz:1", position: "defense" }]),
  ).toBe(false);
  expect(
    matches({ ...board, facts: ["spent"] }, [{ fact: "spent", absent: true }]),
  ).toBe(false);
});

test("Droll remains available when another response starts the after-addition chain", () => {
  const added = applyAction(applyAction(opening, search), {
    id: "r",
    label: "Resolve",
    kind: "resolve",
  });
  const response = applyAction(added, {
    id: "manual",
    label: "Manual response",
    kind: "activate",
    manual: true,
    effect: { id: "m", label: "Manual response", kind: "manual", manual: true },
  });
  expect(eligibility(response, "droll").kind).toBe("supported");
});

test("manual declarations cannot start outside a response window", () => {
  expect(eligibility(opening, "manual").kind).toBe("blocked");
  expect(() =>
    applyAction(opening, {
      id: "manual",
      kind: "activate",
      label: "Crow",
      manual: true,
      effect: { id: "crow", kind: "manual", label: "Crow", manual: true },
    }),
  ).toThrow(/response window/i);
});

test("a face-down actor cannot activate an authored effect", () => {
  const board = structuredClone(opening);
  board.instances![0].position = "set";
  expect(() =>
    applyAction(board, {
      ...search,
      actor: "lucina",
      conditions: [{ card_id: 1, zone: "player:m" }],
    }),
  ).toThrow(/face-up/i);
});

test.each(["ash", "droll"] as const)(
  "%s becomes public in the GY after its hand cost",
  (kind) => {
    const active = applyAction(opening, search);
    const board =
      kind === "ash"
        ? active
        : applyAction(active, { id: "r", kind: "resolve", label: "Resolve" });
    board.instances!.find((i) => i.id === kind)!.known = false;
    const next = applyAction(board, {
      id: kind,
      label: kind,
      kind: "activate",
      costs: [{ instance: kind, zone: "opponent:gy" }],
      effect: {
        id: kind,
        label: kind,
        kind,
        target: kind === "ash" ? "search" : null,
      },
    });
    expect(next.instances!.find((i) => i.id === kind)).toMatchObject({
      zone: "opponent:gy",
      known: true,
    });
    expect(board.instances!.find((i) => i.id === kind)).toMatchObject({
      zone: "opponent:hand",
      known: false,
    });
  },
);

test("manual declaration, resolution and target negation are distinct history events", () => {
  const active = applyAction(opening, search);
  const pending = applyAction(active, {
    id: "manual",
    label: "Crow",
    kind: "activate",
    manual: true,
    effect: {
      id: "crow",
      label: "Crow",
      kind: "manual",
      manual: true,
      target: "search",
    },
  });
  expect(pending.log?.at(-1)).toBe("Manual response declared: Crow");
  const resolve = { id: "r", label: "Resolve", kind: "resolve" } as const;
  const resolved = applyAction(pending, resolve);
  expect(resolved.log).toContain("Manually resolved: Crow");
  expect(applyAction(resolved, resolve).log?.at(-1)).toBe(
    "Negated: Lucina search",
  );
});

test("an authored activation cannot detach from a different copy of its actor", () => {
  const board = structuredClone(opening);
  board.instances!.push(
    { id: "other-lucina", card_id: 1, zone: "player:m4" },
    { id: "material", card_id: 5, zone: "material", host: "other-lucina" },
  );
  const activate = {
    ...search,
    actor: "lucina",
    conditions: [
      { card_id: 1, zone: "player:m" },
      { card_id: 5, zone: "material", host_card: 1 },
    ],
    costs: [{ instance: "material", zone: "player:gy" }],
  };
  expect(() => applyAction(board, activate)).toThrow(/material/i);
  expect(
    applyAction(board, { ...activate, actor: "other-lucina" }).instances?.find(
      (i) => i.id === "material",
    )?.zone,
  ).toBe("player:gy");
});

test.each(["player:gy", "opponent:gy"])(
  "a set Lucina moved to %s is turned face-up",
  (zone) => {
    const board = structuredClone(opening);
    const lucina = board.instances!.find((i) => i.id === "lucina")!;
    lucina.position = "set";
    lucina.known = false;
    const next = applyAction(board, {
      id: "manual-move",
      label: "Manual move",
      kind: "move",
      manual: true,
      moves: [{ instance: "lucina", zone, position: "set" }],
    });
    expect(next.instances!.find((i) => i.id === "lucina")).toMatchObject({
      zone,
      position: "faceup",
      known: true,
    });
  },
);
