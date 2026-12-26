// @vitest-environment-options {"url":"http://127.0.0.1:8000"}
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Designer } from "./Designer";
import { newLesson } from "./graph";
import * as diagram from "../diagram";

beforeEach(() =>
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  ),
);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const catalog = {
  format: "ygolesson-catalog" as const,
  version: 1 as const,
  locale: "en",
  revision: "1",
  cards: [],
};

test("exports precisely the bytes approved by the engine once", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue({ status: 200, json: async () => ({ valid: true }) });
  vi.stubGlobal("fetch", fetcher);
  const download = vi
    .spyOn(diagram, "downloadFile")
    .mockImplementation(() => {});
  render(<Designer dataset={{}} catalog={catalog} />);
  fireEvent.click(screen.getByRole("button", { name: "Check & export" }));
  await waitFor(() => expect(download).toHaveBeenCalledOnce());
  expect(fetcher.mock.calls[0][0]).toBe("/api/practice/validate");
  expect(download.mock.calls[0][1]).toEqual(fetcher.mock.calls[0][1].body);
});

test("shows the engine rejection and blocks export", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      status: 422,
      json: async () => ({
        valid: false,
        reason: "Normal summon unavailable",
      }),
    }),
  );
  const download = vi
    .spyOn(diagram, "downloadFile")
    .mockImplementation(() => {});
  const doc = newLesson();
  doc.setup.player.main = [{ id: "a", passcode: 13597785 }];
  Object.assign(doc.graph.nodes[0], {
    action: "summon",
    copy: "a",
    effect: "normal",
    unresolved: null,
    placement: "any",
    position: "faceup_attack",
  });
  render(<Designer dataset={{}} catalog={catalog} initialDocument={doc} />);
  fireEvent.click(screen.getByRole("button", { name: "Check & export" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Normal summon unavailable",
  );
  expect(download).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Export draft" }));
  expect(download).toHaveBeenCalledOnce();
  expect(download.mock.calls[0][0]).toMatch(/\.draft\.ygolesson$/);
  expect(
    new TextDecoder().decode(download.mock.calls[0][1] as Uint8Array),
  ).toContain('"format":"ygolesson"');
});

test("does not download if edited while validation is pending", async () => {
  let resolve!: (value: unknown) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    ),
  );
  const download = vi
    .spyOn(diagram, "downloadFile")
    .mockImplementation(() => {});
  const doc = newLesson();
  render(<Designer dataset={{}} catalog={catalog} initialDocument={doc} />);
  fireEvent.click(screen.getByRole("button", { name: "Check & export" }));
  await waitFor(() => expect(resolve).toBeDefined());
  fireEvent.click(screen.getByRole("button", { name: "Lesson setup" }));
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "Changed" },
  });
  resolve({ status: 200, json: async () => ({ valid: true }) });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "changed during validation",
  );
  expect(download).not.toHaveBeenCalled();
});

test("rejects malformed approval", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      status: 200,
      json: async () => ({ valid: true, extra: 1 }),
    }),
  );
  const download = vi
    .spyOn(diagram, "downloadFile")
    .mockImplementation(() => {});
  render(<Designer dataset={{}} catalog={catalog} />);
  fireEvent.click(screen.getByRole("button", { name: "Check & export" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "invalid response",
  );
  expect(download).not.toHaveBeenCalled();
});

test("displays an engine rejection for a completed repeated normal summon", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      status: 422,
      json: async () => ({
        valid: false,
        reason: "No authored choice is available",
      }),
    }),
  );
  const doc = newLesson();
  doc.setup.player.main = [
    { id: "a", passcode: 13597785 },
    { id: "b", passcode: 8814959 },
  ];
  Object.assign(doc.graph.nodes[0], {
    action: "summon",
    copy: "a",
    effect: "normal",
    unresolved: null,
    placement: "any",
    position: "faceup_attack",
  });
  doc.graph.nodes.push({
    id: "second",
    actor: "player",
    action: "summon",
    copy: "b",
    effect: "normal",
    placement: "any",
    position: "faceup_attack",
  });
  doc.graph.edges.push({
    id: "edge",
    source: doc.graph.nodes[0].id,
    target: "second",
    variants: [doc.graph.variants[0].id],
    kind: "continuation",
    order: 0,
  });
  render(<Designer dataset={{}} catalog={catalog} initialDocument={doc} />);
  expect(
    await screen.findByText(/No authored choice is available/),
  ).toBeInTheDocument();
});

test("reports an offline validator without downloading", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network")));
  const download = vi
    .spyOn(diagram, "downloadFile")
    .mockImplementation(() => {});
  render(<Designer dataset={{}} catalog={catalog} />);
  fireEvent.click(screen.getByRole("button", { name: "Check & export" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("offline");
  expect(download).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Export draft" }));
  expect(download).toHaveBeenCalledOnce();
  expect(download.mock.calls[0][0]).toMatch(/\.draft\.ygolesson$/);
  expect(
    JSON.parse(
      new TextDecoder().decode(download.mock.calls[0][1] as Uint8Array),
    ).format,
  ).toBe("ygolesson");
});

test("coalesces repeated export clicks while validation is pending", async () => {
  let resolve!: (value: unknown) => void;
  const fetcher = vi.fn().mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  vi.stubGlobal("fetch", fetcher);
  const download = vi
    .spyOn(diagram, "downloadFile")
    .mockImplementation(() => {});
  render(<Designer dataset={{}} catalog={catalog} />);
  const button = screen.getByRole("button", { name: "Check & export" });
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
  resolve({ status: 200, json: async () => ({ valid: true }) });
  await waitFor(() => expect(download).toHaveBeenCalledOnce());
});

test("reports copy ownership errors in nonselected variants", () => {
  const doc = newLesson();
  doc.setup.player.main = [{ id: "a", passcode: 13597785 }];
  Object.assign(doc.graph.nodes[0], {
    action: "summon",
    copy: "a",
    effect: "normal",
    unresolved: null,
  });
  const otherSetup = structuredClone(doc.setup);
  otherSetup.player.main = [];
  doc.graph.variants.push({
    id: "other",
    name: "Other line",
    root: doc.graph.nodes[0].id,
    setup: otherSetup,
  });
  render(<Designer dataset={{}} catalog={catalog} initialDocument={doc} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Other line");
});

test("rejects an illegal deck before replacing the existing setup", async () => {
  const fetcher = vi.fn().mockResolvedValue({
    status: 422,
    json: async () => ({ cardsValid: false, reason: "Forbidden card" }),
  });
  vi.stubGlobal("fetch", fetcher);
  const doc = newLesson();
  doc.setup.player.main = [{ id: "existing", passcode: 1 }];
  const session = {
    current: null as import("./Designer").DesignerSession | null,
  };
  render(
    <Designer
      dataset={{ decks: [{ id: "bad", title: "Bad", main: [2], extra: [] }] }}
      catalog={catalog}
      initialDocument={doc}
      session={session}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Lesson setup" }));
  fireEvent.change(screen.getByLabelText("player deck"), {
    target: { value: "bad" },
  });
  expect(await screen.findByRole("alert")).toHaveTextContent("Forbidden card");
  expect(session.current?.doc.setup.player.main).toEqual([
    { id: "existing", passcode: 1 },
  ]);
  expect(fetcher.mock.calls[0][0]).toBe("/api/practice/check-cards");
});

test("does not apply a deck check after another edit", async () => {
  let resolve!: (value: unknown) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    ),
  );
  const session = {
    current: null as import("./Designer").DesignerSession | null,
  };
  render(
    <Designer
      dataset={{ decks: [{ id: "deck", title: "Deck", main: [2], extra: [] }] }}
      catalog={catalog}
      session={session}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Lesson setup" }));
  fireEvent.change(screen.getByLabelText("player deck"), {
    target: { value: "deck" },
  });
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "Changed" },
  });
  resolve({ status: 200, json: async () => ({ cardsValid: true }) });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "changed while checking",
  );
  expect(session.current?.doc.setup.player.main).toEqual([]);
});

test("selects Ash hand effect with its native name", () => {
  const doc = newLesson();
  doc.setup.opponent.main = [{ id: "ash", passcode: 14558127 }];
  Object.assign(doc.graph.nodes[0], {
    actor: "opponent",
    action: "activate",
    copy: "ash",
    effect: null,
    unresolved: "Select in MDPro3",
  });
  const session = {
    current: null as import("./Designer").DesignerSession | null,
  };
  render(
    <Designer
      dataset={{}}
      catalog={{
        ...catalog,
        cards: [
          {
            passcode: 14558127,
            name: "Ash Blossom",
            text: "",
            availability: "unknown",
          },
        ],
      }}
      initialDocument={doc}
      session={session}
    />,
  );
  fireEvent.change(screen.getByLabelText("Effect"), {
    target: { value: "hand effect" },
  });
  expect(session.current?.doc.graph.nodes[0].effect).toBe("hand effect");
  expect(session.current?.doc.graph.nodes[0].unresolved).toBeNull();
  expect(
    screen.queryByText("Unknown effect: hand effect"),
  ).not.toBeInTheDocument();
});

test("keeps imported effects as unverified draft choices", () => {
  const doc = newLesson();
  doc.setup.player.main = [{ id: "custom", passcode: 99 }];
  Object.assign(doc.graph.nodes[0], {
    action: "activate",
    copy: "custom",
    unresolved: "Select in MDPro3",
  });
  const session = {
    current: null as import("./Designer").DesignerSession | null,
  };
  render(
    <Designer
      dataset={{}}
      catalog={{
        ...catalog,
        cards: [
          {
            passcode: 99,
            name: "Card",
            text: "",
            availability: "unknown",
            effects: [{ id: "custom-effect", label: "Custom" }],
          },
        ],
      }}
      initialDocument={doc}
      session={session}
    />,
  );
  expect(
    screen.getByRole("option", { name: "Custom (unverified draft)" }),
  ).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Effect"), {
    target: { value: "custom-effect" },
  });
  expect(session.current?.doc.graph.nodes[0].effect).toBe("custom-effect");
});

test("a rejected search can be repaired by adding a continuation", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue({
        status: 422,
        json: async () => ({ valid: false, reason: "Selection required" }),
      }),
  );
  const doc = newLesson();
  doc.setup.player.main = [
    { id: "lucina", passcode: 13597785 },
    { id: "target", passcode: 12375297 },
  ];
  Object.assign(doc.graph.nodes[0], {
    action: "activate",
    copy: "lucina",
    effect: "search",
    targets: ["target"],
    unresolved: null,
  });
  const session = {
    current: null as import("./Designer").DesignerSession | null,
  };
  render(
    <Designer
      dataset={{}}
      catalog={catalog}
      initialDocument={doc}
      session={session}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Check & export" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Selection required",
  );
  const branch = screen.getByRole("button", { name: "Add branch" });
  expect(branch).toBeEnabled();
  fireEvent.click(branch);
  expect(session.current?.doc.graph.nodes).toHaveLength(2);
  fireEvent.change(screen.getByLabelText("Action"), {
    target: { value: "select" },
  });
  expect(session.current?.doc.graph.nodes[1].action).toBe("select");
});
