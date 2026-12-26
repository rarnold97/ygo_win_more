import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { changed, removeLeaf } from "./graph";
import { parseLesson } from "./document";

test("recorded import keeps valid sibling hints after deleting a step", () => {
  const doc = parseLesson(
    new Uint8Array(
      readFileSync("../tests/fixtures/lessons/synthetic-playable.ygolesson"),
    ),
  );
  const decision = doc.recording!.paths[0].decisions[0];
  doc.graph.nodes.push({
    id: "deleted",
    actor: "player",
    action: "other",
    unresolved: "Choose",
  });
  doc.graph.edges.push({
    id: "edge",
    source: "first",
    target: "deleted",
    variants: ["main"],
    kind: "continuation",
    order: 0,
  });
  doc.recording!.paths[0].decisions.push({
    ...structuredClone(decision),
    id: "decision-two",
    node: "deleted",
    edge: "edge",
  });
  doc.hints = [
    { node: "deleted", prefix: ["first"], answers: ["old"] },
    { node: "first", prefix: [], answers: ["keep"] },
  ];
  const imported = parseLesson(new TextEncoder().encode(JSON.stringify(doc)));
  const draft = changed(imported, (d) => removeLeaf(d, "deleted"));
  expect(
    draft.hints?.every(
      (h) => h.node !== "deleted" && !h.prefix.includes("deleted"),
    ),
  ).toBe(true);
  expect(draft.hints?.some((h) => h.answers.includes("keep"))).toBe(true);
  expect(
    draft.hints?.some((h) => h.answers.some((a) => a.includes("pass"))),
  ).toBe(true);
  expect(
    parseLesson(new TextEncoder().encode(JSON.stringify(draft))).graph.nodes,
  ).toHaveLength(1);
});

import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { Designer } from "./Designer";
import { newLesson } from "./graph";
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
afterEach(cleanup);
const catalog = {
  format: "ygolesson-catalog" as const,
  version: 1 as const,
  locale: "en",
  revision: "r1",
  cards: [
    {
      passcode: 123,
      name: "Example",
      text: "",
      availability: "unknown" as const,
    },
  ],
};
test("allows choosing a specific copy and clears it on actor change", () => {
  const doc = newLesson();
  doc.setup.player.main = [
    { id: "first-copy", passcode: 123 },
    { id: "second-copy", passcode: 123 },
  ];
  render(<Designer dataset={{}} catalog={catalog} initialDocument={doc} />);
  fireEvent.click(screen.getByRole("button", { name: /Example/ }));
  fireEvent.change(screen.getByLabelText("Exact deck copy"), {
    target: { value: "second-copy" },
  });
  expect(screen.getByLabelText("Exact deck copy")).toHaveValue("second-copy");
  fireEvent.change(screen.getByLabelText("Actor"), {
    target: { value: "opponent" },
  });
  expect(screen.getByLabelText("Exact deck copy")).toHaveValue("");
});
test("rejects a malformed local catalog without replacing the palette", async () => {
  render(<Designer dataset={{}} catalog={catalog} />);
  const data = new TextEncoder().encode(
    JSON.stringify({
      format: "ygolesson-catalog",
      version: 1,
      locale: "en",
      revision: "r1",
      cards: [null],
    }),
  );
  const file = new File([data], "catalog.json", { type: "application/json" });
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => data.buffer,
  });
  fireEvent.change(screen.getByLabelText("Load local catalog"), {
    target: { files: [file] },
  });
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent("Invalid catalog"),
  );
  expect(screen.getByRole("button", { name: /Example/ })).toBeInTheDocument();
});

test("shared steps reject variant-only copies while branch steps export and reimport", async () => {
  const diagram = await import("../diagram");
  const spy = vi.spyOn(diagram, "downloadFile").mockImplementation(() => {});
  const doc = newLesson(),
    root = doc.graph.nodes[0].id,
    setup = structuredClone(doc.setup);
  setup.player.main = [
    { id: "alternate-one", passcode: 123 },
    { id: "alternate-two", passcode: 123 },
  ];
  doc.graph.nodes.push({
    id: "branch",
    actor: "player",
    action: "other",
    unresolved: "Choose",
  });
  doc.graph.variants.push({ id: "alternate", name: "Alternate", root, setup });
  doc.graph.edges.push({
    id: "alternate-edge",
    source: root,
    target: "branch",
    variants: ["alternate"],
    kind: "continuation",
    order: 0,
  });
  render(<Designer dataset={{}} catalog={catalog} initialDocument={doc} />);
  fireEvent.change(screen.getByLabelText("Active variant"), {
    target: { value: "alternate" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Example/ }));
  expect(screen.getByLabelText("Exact deck copy")).not.toContainHTML(
    "alternate-two",
  );
  expect(
    screen.getByRole("button", { name: /Add Example to player deck/ }),
  ).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Select step branch" }));
  fireEvent.click(screen.getByRole("button", { name: /Example/ }));
  fireEvent.change(screen.getByLabelText("Exact deck copy"), {
    target: { value: "alternate-two" },
  });
  expect(screen.getByLabelText("Exact deck copy")).toHaveValue("alternate-two");
  fireEvent.click(screen.getByRole("button", { name: "Export draft" }));
  expect(spy).toHaveBeenCalledOnce();
  const reopened = parseLesson(spy.mock.calls[0][1] as Uint8Array);
  expect(reopened.graph.nodes.find((n) => n.id === "branch")?.copy).toBe(
    "alternate-two",
  );
  const bytes = spy.mock.calls[0][1] as Uint8Array;
  const file = new File([new Uint8Array(bytes).buffer], "draft.ygolesson", {
    type: "application/json",
  });
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => bytes.buffer,
  });
  fireEvent.change(screen.getByLabelText("Open lesson"), {
    target: { files: [file] },
  });
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Select step branch" }),
    ).toBeInTheDocument(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Select step branch" }));
  expect(screen.getByLabelText("Actor")).toHaveValue("player");
  spy.mockRestore();
});

test("updates palette when the supplied catalog arrives later", () => {
  const view = render(
    <Designer dataset={{}} catalog={{ ...catalog, cards: [] }} />,
  );
  expect(
    screen.queryByRole("button", { name: /Example/ }),
  ).not.toBeInTheDocument();
  view.rerender(<Designer dataset={{}} catalog={catalog} />);
  expect(screen.getByRole("button", { name: /Example/ })).toBeInTheDocument();
});

test("variant-specific references and an earlier timing ancestor survive export", async () => {
  const diagram = await import("../diagram");
  const spy = vi.spyOn(diagram, "downloadFile").mockImplementation(() => {});
  const doc = newLesson(),
    root = doc.graph.nodes[0].id,
    variant = doc.graph.variants[0].id;
  const alternateSetup = structuredClone(doc.setup);
  alternateSetup.player.main = [{ id: "copy-one", passcode: 123 }];
  doc.graph.variants[0].setup = alternateSetup;
  doc.graph.nodes.push(
    { id: "middle", actor: "player", action: "other", unresolved: "middle" },
    { id: "leaf", actor: "player", action: "other", unresolved: "leaf" },
  );
  doc.graph.edges.push(
    {
      id: "edge-one",
      source: root,
      target: "middle",
      variants: [variant],
      kind: "continuation",
      order: 0,
    },
    {
      id: "edge-two",
      source: "middle",
      target: "leaf",
      variants: [variant],
      kind: "continuation",
      order: 0,
    },
  );
  render(<Designer dataset={{}} catalog={catalog} initialDocument={doc} />);
  fireEvent.click(screen.getByRole("button", { name: "Select step leaf" }));
  fireEvent.click(screen.getByText("Advanced step details"));
  const target = screen.getByLabelText("targets") as HTMLSelectElement;
  target.options[0].selected = true;
  fireEvent.change(target);
  fireEvent.change(screen.getByLabelText("after"), { target: { value: root } });
  fireEvent.change(screen.getByLabelText("event"), {
    target: { value: "summon" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add goal" }));
  fireEvent.change(screen.getByLabelText("Value"), {
    target: { value: "summon" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Export draft" }));
  expect(spy).toHaveBeenCalledOnce();
  const reopened = parseLesson(spy.mock.calls[0][1] as Uint8Array);
  expect(reopened.graph.nodes.find((n) => n.id === "leaf")?.timing?.after).toBe(
    root,
  );
  expect(reopened.graph.nodes.find((n) => n.id === "leaf")?.targets).toEqual([
    "copy-one",
  ]);
  spy.mockRestore();
});

test("adds one copy to the inherited setup of a shared opening and exports it", async () => {
  const diagram = await import("../diagram");
  const spy = vi.spyOn(diagram, "downloadFile").mockImplementation(() => {});
  const doc = newLesson();
  const root = doc.graph.nodes[0].id;
  doc.graph.variants.push({ id: "second", name: "Second", root });
  render(<Designer dataset={{}} catalog={catalog} initialDocument={doc} />);
  fireEvent.click(screen.getByRole("button", { name: /Example/ }));
  const add = screen.getByRole("button", {
    name: /Add Example to player deck/,
  });
  expect(add).toBeEnabled();
  fireEvent.click(add);
  fireEvent.click(screen.getByRole("button", { name: "Export draft" }));
  expect(spy).toHaveBeenCalledOnce();
  const saved = parseLesson(spy.mock.calls[0][1] as Uint8Array);
  expect(saved.setup.player.main).toHaveLength(1);
  expect(saved.graph.nodes[0].copy).toBe(saved.setup.player.main[0].id);
  expect(saved.graph.variants.every((v) => !v.setup)).toBe(true);
  spy.mockRestore();
});

test("fork and duplicate preserve the active variant setup and continuation", async () => {
  const { addBranch, duplicateLine } = await import("./graph");
  for (const operation of [addBranch, duplicateLine]) {
    const doc = newLesson(),
      root = doc.graph.nodes[0].id;
    const main = doc.graph.variants[0].id;
    const setup = structuredClone(doc.setup);
    setup.player.main = [{ id: "variant-copy", passcode: 123 }];
    doc.graph.variants.push({
      id: "alternate",
      name: "Alternate",
      root,
      setup,
    });
    doc.graph.nodes.push(
      {
        id: "main-child",
        actor: "player",
        action: "other",
        unresolved: "main",
      },
      {
        id: "alternate-child",
        actor: "player",
        action: "other",
        copy: "variant-copy",
        unresolved: "alternate",
      },
    );
    doc.graph.edges.push(
      {
        id: "main-edge",
        source: root,
        target: "main-child",
        variants: [main],
        kind: "continuation",
        order: 0,
      },
      {
        id: "alternate-edge",
        source: root,
        target: "alternate-child",
        variants: ["alternate"],
        kind: "continuation",
        order: 1,
      },
    );
    parseLesson(new TextEncoder().encode(JSON.stringify(doc)));
    const child = operation(doc, root, "alternate");
    const reopened = parseLesson(new TextEncoder().encode(JSON.stringify(doc)));
    const fork = reopened.graph.edges.find((e) => e.target === child)!
      .variants[0];
    expect(reopened.graph.variants.find((v) => v.id === fork)?.setup).toEqual(
      setup,
    );
    if (operation === duplicateLine)
      expect(reopened.graph.nodes.find((n) => n.id === child)?.copy).toBe(
        "variant-copy",
      );
  }
});

test.each(["Add branch", "Duplicate line"])(
  "%s exports and reopens a selected variant with its setup",
  async (action) => {
    const diagram = await import("../diagram");
    const spy = vi.spyOn(diagram, "downloadFile").mockImplementation(() => {});
    const doc = newLesson(),
      root = doc.graph.nodes[0].id,
      main = doc.graph.variants[0].id;
    const setup = structuredClone(doc.setup);
    setup.player.main = [{ id: "variant-copy", passcode: 123 }];
    doc.graph.variants.push({
      id: "alternate",
      name: "Alternate",
      root,
      setup,
    });
    doc.graph.nodes.push(
      {
        id: "main-child",
        actor: "player",
        action: "other",
        unresolved: "main",
      },
      {
        id: "alternate-child",
        actor: "player",
        action: "other",
        copy: "variant-copy",
        unresolved: "alternate",
      },
    );
    doc.graph.edges.push(
      {
        id: "main-edge",
        source: root,
        target: "main-child",
        variants: [main],
        kind: "continuation",
        order: 0,
      },
      {
        id: "alternate-edge",
        source: root,
        target: "alternate-child",
        variants: ["alternate"],
        kind: "continuation",
        order: 1,
      },
    );
    render(<Designer dataset={{}} catalog={catalog} initialDocument={doc} />);
    fireEvent.change(screen.getByLabelText("Active variant"), {
      target: { value: "alternate" },
    });
    fireEvent.click(screen.getByRole("button", { name: action }));
    fireEvent.click(screen.getByRole("button", { name: "Export draft" }));
    expect(spy).toHaveBeenCalledOnce();
    const bytes = spy.mock.calls[0][1] as Uint8Array;
    const saved = parseLesson(bytes);
    const fork = saved.graph.variants.at(-1)!;
    expect(fork.setup).toEqual(setup);
    const forkNode = saved.graph.nodes.find(
      (n) =>
        n.id ===
        saved.graph.edges.find(
          (e) => e.source === root && e.variants.includes(fork.id),
        )!.target,
    )!;
    if (action === "Duplicate line") expect(forkNode.copy).toBe("variant-copy");
    const file = new File([new Uint8Array(bytes).buffer], "draft.ygolesson");
    Object.defineProperty(file, "arrayBuffer", {
      value: async () => bytes.buffer,
    });
    fireEvent.change(screen.getByLabelText("Open lesson"), {
      target: { files: [file] },
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: `Select step ${forkNode.id}` }),
      ).toBeInTheDocument(),
    );
    spy.mockRestore();
  },
);

test("editing a recorded Unicode outcome produces a valid draft export", async () => {
  const doc = parseLesson(
    new Uint8Array(
      readFileSync("../tests/fixtures/lessons/valid-goal-outcome.ygolesson"),
    ),
  );
  const outcome = doc.recording!.paths[0].decisions[0].outcomes[0];
  const prefix = JSON.stringify({ ...outcome, observation: "" }).indexOf('""');
  outcome.observation = "a".repeat(1999 - prefix - 1) + "🃏";
  const imported = parseLesson(new TextEncoder().encode(JSON.stringify(doc)));
  const draft = changed(imported, (d) => {
    d.objective = "Edited";
  });
  expect(() =>
    parseLesson(new TextEncoder().encode(JSON.stringify(draft))),
  ).not.toThrow();
  expect(draft.hints![0].answers.some((answer) => answer.includes("🃏"))).toBe(
    true,
  );
  const diagram = await import("../diagram");
  const spy = vi.spyOn(diagram, "downloadFile").mockImplementation(() => {});
  render(
    <Designer dataset={{}} catalog={catalog} initialDocument={imported} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Lesson setup" }));
  fireEvent.change(screen.getByLabelText("Objective"), {
    target: { value: "Edited" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  fireEvent.click(screen.getByRole("button", { name: "Export draft" }));
  expect(spy).toHaveBeenCalledOnce();
  expect(() => parseLesson(spy.mock.calls[0][1] as Uint8Array)).not.toThrow();
  spy.mockRestore();
});

test("dense recording edits export a bounded draft without losing graph data", async () => {
  const diagram = await import("../diagram");
  const spy = vi.spyOn(diagram, "downloadFile").mockImplementation(() => {});
  const doc = parseLesson(
    new Uint8Array(
      readFileSync("../tests/fixtures/lessons/synthetic-playable.ygolesson"),
    ),
  );
  const node = "step-12345678-1234-1234-1234-123456789abc";
  doc.graph.nodes[0].id = node;
  doc.graph.variants[0].root = node;
  doc.graph.starts[0].node = node;
  const path = doc.recording!.paths[0];
  path.decisions[0].node = node;
  const original = path.decisions[0];
  for (let i = 0; i < 230; i++)
    path.decisions.push({ ...structuredClone(original), id: `follow-${i}` });
  const imported = parseLesson(new TextEncoder().encode(JSON.stringify(doc)));
  render(
    <Designer dataset={{}} catalog={catalog} initialDocument={imported} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Lesson setup" }));
  fireEvent.change(screen.getByLabelText("Objective"), {
    target: { value: "Edited" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  fireEvent.click(screen.getByRole("button", { name: "Export draft" }));
  expect(spy).toHaveBeenCalledOnce();
  const bytes = spy.mock.calls[0][1] as Uint8Array;
  expect(bytes.length).toBeLessThanOrEqual(1048576);
  const saved = parseLesson(bytes);
  expect(saved.graph.nodes[0].id).toBe(node);
  expect(saved.objective).toBe("Edited");
  expect(screen.getByRole("status")).toHaveTextContent(
    "Some recording hints were omitted",
  );
  expect(saved.hints!.length).toBeGreaterThan(1);
  expect(saved.hints!.length).toBeLessThan(path.decisions.length);
  spy.mockRestore();
});
