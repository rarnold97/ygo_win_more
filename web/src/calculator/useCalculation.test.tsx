import { act, renderHook, cleanup } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { fromDeck, edit } from "./workspace";
import { useCalculation } from "./useCalculation";
import type { Reply, Request } from "./protocol";

const deck = fromDeck(
  { title: "Example", main: [1, 1, 1, 2, 2, 3] },
  new Map(),
);
const row = {
  kind: "opening",
  id: "1",
  numerator: "1",
  denominator: "1",
  accuracy: "Exact",
  evidence: "dealt",
};
const jobs: Job[] = [];
class Job {
  onmessage!: (event: { data: Reply }) => void;
  request!: Request;
  terminated = false;
  postMessage(request: Request) {
    this.request = request;
    jobs.push(this);
  }
  terminate() {
    this.terminated = true;
  }
  finish(
    status: Reply["status"] = "complete",
    payload: unknown = { rows: [row] },
  ) {
    this.onmessage({
      data: { revision: this.request.revision, status, payload },
    });
  }
}
afterEach(() => {
  cleanup();
  jobs.length = 0;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("replacing a deck rejects even a late response with a matching revision", () => {
  vi.stubGlobal("Worker", Job);
  const { result, rerender, unmount } = renderHook(
    (state) => useCalculation(state, null),
    { initialProps: deck },
  );
  const first = jobs[0];
  rerender(fromDeck({ title: "Next", main: [4, 4, 5, 5, 6] }, new Map()));
  expect(first.terminated).toBe(true);
  act(() => first.finish());
  expect(result.current.opening).toEqual([]);
  act(() => jobs[1].finish("complete", { rows: [{ ...row, id: "4" }] }));
  expect(result.current.opening[0].id).toBe("4");
  unmount();
  expect(jobs[1].terminated).toBe(true);
});

test("startup failures allow retry, cancellation rejects late odds, and invalid hands stop the worker", () => {
  vi.stubGlobal(
    "Worker",
    class {
      constructor() {
        throw Error("unavailable");
      }
    },
  );
  const { result, rerender } = renderHook((state) => useCalculation(state, 1), {
    initialProps: deck,
  });
  expect(result.current.status).toBe("error");
  expect(result.current.message).toContain("unavailable");
  vi.stubGlobal("Worker", Job);
  act(() => result.current.retry());
  expect(jobs[0].request.payload).toMatchObject({
    handSize: 5,
    goals: expect.arrayContaining([
      { id: "distribution:3:exact:0", cardId: "1", min: 0, max: 0 },
      { id: "distribution:3:atLeast:3", cardId: "1", min: 3, max: 5 },
      { id: "distribution:3:atMost:2", cardId: "1", min: 0, max: 2 },
    ]),
  });
  act(() => result.current.cancel());
  act(() => jobs[0].finish());
  expect(result.current.status).toBe("cancelled");
  expect(result.current.opening).toEqual([]);
  rerender(edit(deck, { type: "setSettings", settings: { handSize: 7 } }));
  expect(result.current.status).toBe("blocked");
  expect(jobs).toHaveLength(1);
});

test("dealt odds precede debounced combo work and preliminary upgrades", () => {
  vi.useFakeTimers();
  vi.stubGlobal("Worker", Job);
  const state = edit(deck, {
    type: "setReference",
    reference: {
      ...deck.reference,
      Combos: [
        {
          Categories: [],
          Cards: [{ CardId: "entry-1", MinCount: 1, MaxCount: 5 }],
        },
      ],
    },
    comboIds: ["combo"],
  });
  const { result } = renderHook(() => useCalculation(state, null));
  expect(jobs[0].request.action).toBe("opening");
  act(() => jobs[0].finish());
  expect(result.current.opening).toEqual([row]);
  act(() => vi.advanceTimersByTime(199));
  expect(jobs).toHaveLength(1);
  act(() => vi.advanceTimersByTime(1));
  expect(jobs[1].request.action).toBe("advanced");
  const total = { ...row, kind: "total", id: "any" };
  act(() => jobs[1].finish("preliminary", { rows: [total] }));
  expect(result.current.status).toBe("preliminary");
  expect(jobs[2].request.action).toBe("upgrade");
  act(() =>
    jobs[2].finish("complete", { rows: [total], warning: "Incomplete" }),
  );
  expect(result.current.advanced).toEqual([total]);
  expect(result.current.message).toBe("Incomplete");
});
test("new entries receive built-ins, while edited cards keep their own settings", () => {
  vi.stubGlobal("Worker", Job);
  const info = { id: 55144522, name: "Pot of Greed", type: "Spell Card" };
  const reference = new Map([[info.id, info]]);
  const state = fromDeck(
    { title: "Model", main: [info.id] },
    new Map([
      [
        info.id,
        {
          passcode: info.id,
          canonicalId: info.id,
          name: info.name,
          type: info.type,
          attribute: null,
          race: null,
          level: null,
          naturalSection: "main",
          referenceKey: info.id,
          faceUrl: null,
          faceStatus: "missing",
          text: null,
        },
      ],
    ]),
  );
  expect(state.entries["entry-1"].needsPreparation).toBe(true);
  const { result, rerender } = renderHook(
    (s) => useCalculation(s, null, reference),
    { initialProps: state },
  );
  expect(result.current.status).toBe("blocked");
  expect(jobs[0].request.action).toBe("prepare");
  const base = state.entries["entry-1"].card;
  const prepared = {
    session: { Cards: [{ ...base, Copies: 1, DrawCount: 2 }] },
    notes: [],
  };
  act(() => jobs[0].finish("ready", prepared));
  expect(result.current.workspace.entries["entry-1"].card.DrawCount).toBe(2);
  rerender(
    edit(state, {
      type: "setEntry",
      entryId: "entry-1",
      card: { ...base, DrawCount: 1 },
    }),
  );
  act(() => jobs.at(-1)!.finish("ready", prepared));
  expect(result.current.workspace.entries["entry-1"].card.DrawCount).toBe(1);
});

test("blank and manual-only decks can select engine properties before dealing a hand", () => {
  vi.stubGlobal("Worker", Job);
  const state = fromDeck({ title: "Untitled deck", main: [] }, new Map());
  const reference = new Map();
  const { result } = renderHook(() => useCalculation(state, null, reference));
  expect(jobs[0]?.request).toMatchObject({
    action: "prepare",
    payload: { cards: [] },
  });
  const properties = [
    { Name: "Monster", Source: "Metadata", MetadataKey: "kind:monster" },
  ];
  act(() =>
    jobs[0].finish("ready", { session: { Cards: [] }, notes: [], properties }),
  );
  expect(result.current.properties).toEqual(properties);
  expect(result.current.status).toBe("blocked");
});

test("inspecting a different card preserves preparation, opening rows and a pending exact upgrade", () => {
  vi.useFakeTimers();
  vi.stubGlobal("Worker", Job);
  const state = edit(deck, {
    type: "setReference",
    reference: {
      ...deck.reference,
      Combos: [
        {
          Categories: [],
          Cards: [{ CardId: "entry-1", MinCount: 1, MaxCount: 5 }],
        },
      ],
    },
    comboIds: ["combo"],
  });
  const reference = new Map();
  const { result, rerender } = renderHook(
    (id) => useCalculation(state, id, reference),
    { initialProps: 1 },
  );
  const distribution = [
    { ...row, id: "distribution:3:exact:3", numerator: "1", denominator: "2" },
    { ...row, id: "distribution:2:exact:2", numerator: "2", denominator: "3" },
  ];
  act(() => jobs[0].finish("complete", { rows: [row, ...distribution] }));
  const properties = [
    { Name: "Monster", Source: "Metadata", MetadataKey: "kind:monster" },
  ];
  act(() =>
    jobs[1].finish("ready", { session: { Cards: [] }, notes: [], properties }),
  );
  act(() => vi.advanceTimersByTime(200));
  const total = { ...row, kind: "total", id: "any", accuracy: "Bounded" };
  act(() => jobs[2].finish("preliminary", { rows: [total] }));
  const prepared = result.current.workspace;
  rerender(2);
  expect(result.current.status).toBe("preliminary");
  expect(result.current.workspace).toBe(prepared);
  expect(result.current.properties).toEqual(properties);
  expect(result.current.advanced).toEqual([total]);
  expect(result.current.opening).toEqual([
    row,
    { ...distribution[1], id: "exact:2" },
  ]);
  expect(jobs).toHaveLength(4);
  expect(jobs[3].terminated).toBe(false);
  act(() =>
    jobs[3].finish("complete", { rows: [{ ...total, accuracy: "Exact" }] }),
  );
  rerender(1);
  expect(result.current.status).toBe("complete");
  expect(result.current.advanced[0].accuracy).toBe("Exact");
  expect(result.current.opening).toEqual([
    row,
    { ...distribution[0], id: "exact:3" },
  ]);
});
