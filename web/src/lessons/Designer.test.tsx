import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { test, expect, vi, afterEach } from "vitest";
afterEach(cleanup);
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
import { Designer } from "./Designer";
import { readFileSync } from "node:fs";
import { parseLesson } from "./document";

test("creates a branch by keyboard accessible controls and undoes it", () => {
  render(
    <Designer
      dataset={{}}
      catalog={{
        format: "ygolesson-catalog",
        version: 1,
        locale: "en",
        revision: "1",
        cards: [],
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Add branch" }));
  expect(screen.getAllByRole("button", { name: /Select step/ })).toHaveLength(
    2,
  );
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(screen.getAllByRole("button", { name: /Select step/ })).toHaveLength(
    1,
  );
});

test("preserves untouched presentation metadata and removes recording after editing", async () => {
  const { changed } = await import("./graph");
  const initial = parseLesson(readFileSync("../tests/fixtures/lessons/synthetic-playable.ygolesson"));
  initial.graph.nodes[0].presentation = { x: 123, label: "kept" };
  const updated = changed(initial, (d) => {
    d.title = "Changed";
  });
  expect(updated.graph.nodes[0].presentation).toEqual({
    x: 123,
    label: "kept",
  });
  expect(updated.recording).toBeNull();
  expect(updated.status).toBe("draft");
  expect(JSON.stringify(updated.hints?.[0].answers)).toContain("pass");
  expect(updated.revision).toBe(initial.revision + 1);
});

test("keeps early, late and uninterrupted continuations in distinct variants", async () => {
  const { newLesson, addBranch, splitEdge, duplicateLine } =
    await import("./graph");
  const lesson = newLesson(),
    root = lesson.graph.nodes[0].id;
  const early = addBranch(lesson, root),
    continued = addBranch(lesson, root);
  const late = addBranch(lesson, continued),
    uninterrupted = addBranch(lesson, continued);
  const paths = lesson.graph.variants.map((v) =>
    lesson.graph.edges
      .filter((e) => e.variants.includes(v.id))
      .map((e) => e.target),
  );
  expect(paths.some((p) => p.includes(early))).toBe(true);
  expect(paths.some((p) => p.includes(continued) && p.includes(late))).toBe(
    true,
  );
  expect(
    paths.some((p) => p.includes(continued) && p.includes(uninterrupted)),
  ).toBe(true);
  const edge = lesson.graph.edges.find((e) => e.target === late)!;
  const middle = splitEdge(lesson, edge.id);
  expect(edge.target).toBe(middle);
  expect(
    lesson.graph.edges.some((e) => e.source === middle && e.target === late),
  ).toBe(true);
  const duplicate = duplicateLine(lesson, root);
  expect(lesson.graph.nodes.some((n) => n.id === duplicate)).toBe(true);
});

test("the initial lesson and distinct branch paths validate", async () => {
  const { newLesson, addBranch } = await import("./graph");
  const { parseLesson } = await import("./document");
  const lesson = newLesson();
  const root = lesson.graph.nodes[0].id;
  const a = addBranch(lesson, root);
  addBranch(lesson, root);
  addBranch(lesson, a);
  addBranch(lesson, a);
  expect(() =>
    parseLesson(new TextEncoder().encode(JSON.stringify(lesson))),
  ).not.toThrow();
});

test("selecting an unrecognized effect keeps an explicit intent and never stores catalog text", async () => {
  const { newLesson } = await import("./graph");
  const initial = newLesson();
  initial.setup.player.main = [{ id: "card-one", passcode: 123 }];
  render(
    <Designer
      dataset={{}}
      initialDocument={initial}
      catalog={{
        format: "ygolesson-catalog",
        version: 1,
        locale: "en",
        revision: "r1",
        cards: [
          {
            passcode: 123,
            name: "Example",
            text: "private card text",
            availability: "catalog-only",
          },
        ],
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Example/ }));
  expect(screen.getByLabelText("Effect")).toHaveValue("");
  expect(screen.getByLabelText("unresolved")).toHaveValue("Select in MDPro3");
  expect(screen.queryByText("private card text")).not.toBeInTheDocument();
});

test("setup dialog receives focus and Escape restores it", () => {
  render(
    <Designer
      dataset={{}}
      catalog={{
        format: "ygolesson-catalog",
        version: 1,
        locale: "en",
        revision: "1",
        cards: [],
      }}
    />,
  );
  const trigger = screen.getByRole("button", { name: "Lesson setup" });
  fireEvent.click(trigger);
  expect(screen.getByRole("dialog", { name: "Lesson setup" })).toContainElement(
    document.activeElement as HTMLElement,
  );
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

test("rejects a deck with more than three copies", () => {
  render(
    <Designer
      dataset={{
        decks: [
          {
            id: "bad",
            title: "Invalid deck",
            main: [123, 123, 123, 123],
            extra: [],
            side: [],
            format: "TCG Advanced",
            findings: [],
          },
        ],
      }}
      catalog={{
        format: "ygolesson-catalog",
        version: 1,
        locale: "en",
        revision: "1",
        cards: [],
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Lesson setup" }));
  fireEvent.change(screen.getByLabelText("player deck"), {
    target: { value: "bad" },
  });
  expect(screen.getByRole("alert")).toHaveTextContent("three-copy limit");
});

test("exports validated metadata without private catalog text", async () => {
  const diagram = await import("../diagram");
  const spy = vi.spyOn(diagram, "downloadFile").mockImplementation(() => {});
  const { newLesson } = await import("./graph");
  const { parseLesson } = await import("./document");
  const initial = newLesson();
  initial.graph.nodes[0].presentation = { label: "preserved", x: 12 };
  render(
    <Designer
      dataset={{}}
      initialDocument={initial}
      catalog={{
        format: "ygolesson-catalog",
        version: 1,
        locale: "en",
        revision: "1",
        cards: [
          {
            passcode: 123,
            name: "Example",
            text: "/private/secret",
            availability: "catalog-only",
          },
        ],
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Export draft" }));
  expect(spy).toHaveBeenCalledOnce();
  const bytes = spy.mock.calls[0][1] as Uint8Array;
  expect(new TextDecoder().decode(bytes)).not.toContain("/private/secret");
  expect(parseLesson(bytes).graph.nodes[0].presentation).toEqual({
    label: "preserved",
    x: 12,
  });
  spy.mockRestore();
});

test("click and drop select the same deck copy", async () => {
  const { newLesson } = await import("./graph");
  const doc = newLesson();
  doc.setup.player.main = [{ id: "copy-one", passcode: 123 }];
  const catalog = {
    format: "ygolesson-catalog" as const,
    version: 1 as const,
    locale: "en",
    revision: "1",
    cards: [
      {
        passcode: 123,
        name: "Example",
        text: "",
        availability: "unknown" as const,
      },
    ],
  };
  const { container } = render(
    <Designer dataset={{}} initialDocument={doc} catalog={catalog} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Example/ }));
  expect(screen.getByLabelText("unresolved")).toHaveValue("Select in MDPro3");
  fireEvent.click(screen.getByRole("button", { name: "Add branch" }));
  const node = container.querySelectorAll(".react-flow__node")[1];
  expect(node).toBeTruthy();
  fireEvent.drop(node, { dataTransfer: { getData: () => "123" } });
  expect(screen.getByLabelText("unresolved")).toHaveValue("Select in MDPro3");
  expect(node).toHaveTextContent("Example");
});
