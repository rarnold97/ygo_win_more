import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LessonLibrary, validateIndex } from "./Library";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const rows = [
  {
    id: "db-1-m2-g2",
    revision: 1,
    title: "Toon replay",
    kind: "replay",
    ready: true,
    reason: "",
    guideId: "toon",
  },
  {
    id: "draft",
    revision: 1,
    title: "Study draft",
    kind: "study",
    ready: false,
    reason: "Unverified",
  },
];
test("searches and filters all catalogue types, separating drafts", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ lessons: rows }) }),
  );
  render(<LessonLibrary />);
  expect(await screen.findByText("Toon replay")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Study drafts" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Filter by type"), {
    target: { value: "replay" },
  });
  expect(screen.queryByText("Study draft")).toBeNull();
  fireEvent.change(screen.getByLabelText("Search catalogue"), {
    target: { value: "missing" },
  });
  expect(screen.getByText("No items match your search.")).toBeTruthy();
});
test("reports server failures separately from empty results", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(Error("offline")));
  render(<LessonLibrary />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "server unavailable",
  );
});
test("rejects unsafe published index entries", () => {
  expect(() =>
    validateIndex({
      format: "ygolesson-index",
      version: 1,
      lessons: [{ id: "../escape" }],
    }),
  ).toThrow();
});

test("validates real generated index including code point boundaries and withdrawn history", async () => {
  const { execFileSync } = await import("node:child_process");
  const { validateIndex } = await import("./Library");
  const script = `
import json, tempfile
from pathlib import Path
from yugioh_tools.lesson_index import generate_lessons
from yugioh_tools.models import Dataset
with tempfile.TemporaryDirectory() as temp:
    root: Path = Path(temp) / 'input'
    root.mkdir()
    row: dict = {'id': 'example', 'revision': 9007199254740991, 'sha256': 'a' * 64, 'withdrawn': True, 'reason': '😀' * 2000, 'missing': [4294967295]}
    (root / 'history.json').write_text(json.dumps({'entries': [row]}))
    (root / 'library.json').write_text(json.dumps({'entries': [row]}))
    generate_lessons(Dataset(), root, Path(temp) / 'out', Path(temp) / 'old')
    print((Path(temp) / 'out/index.json').read_text())
`;
  const result = JSON.parse(
    execFileSync("uv", ["run", "python", "-c", script], {
      cwd: "..",
      encoding: "utf8",
    }),
  );
  expect(validateIndex(result)[0].withdrawn).toBe(true);
  expect(validateIndex(result)[0].reason).toHaveLength(4000);
  expect(() =>
    validateIndex({
      ...result,
      lessons: [{ ...result.lessons[0], reason: "😀".repeat(2001) }],
    }),
  ).toThrow();
  expect(() =>
    validateIndex({
      ...result,
      lessons: [{ ...result.lessons[0], deck: "x".repeat(2001) }],
    }),
  ).toThrow();
});

test("merges prepared Toon replay with searchable opponent and saved selections", async () => {
  const id = "1106521-87093064";
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      Promise.resolve({
        ok: true,
        json: async () =>
          url === "/api/practice"
            ? {
                lessons: [
                  {
                    id: `db-${id}-m1-g1`,
                    revision: 1,
                    title: "Prepared game",
                    kind: "replay",
                    ready: true,
                    reason: "",
                    sha256: "a".repeat(64),
                  },
                ],
              }
            : url === "/api/replays"
              ? {
                  selections: [["42-99", 2, 3]],
                  replays: [
                    {
                      id: "42-99",
                      player: "Alice",
                      opponent: "Bob",
                      cards: [],
                    },
                  ],
                }
              : { format: "ygolesson-index", version: 1, lessons: [] },
      }),
    ),
  );
  render(<LessonLibrary />);
  await screen.findByText("Prepared game");
  fireEvent.change(screen.getByLabelText("Search catalogue"), {
    target: { value: "Unchained" },
  });
  expect(screen.getByText("Prepared game")).toBeTruthy();
  expect(
    screen
      .getByText("Prepared game")
      .closest("article")
      ?.querySelector("a")
      ?.getAttribute("href"),
  ).toContain(id);
  fireEvent.change(screen.getByLabelText("Search catalogue"), {
    target: { value: "Alice" },
  });
  expect(await screen.findByText(/Alice vs Bob/)).toBeTruthy();
});

test("matches prepared game two to Toon metadata and filters published history", async () => {
  const id = "1106521-87093064";
  const digest = "a".repeat(64);
  const published = {
    id: "published",
    revision: 1,
    title: "Published test",
    tags: [],
    guide: "Example deck",
    variants: [],
    requirements: [],
    missing: [],
    length: 10,
    sha256: digest,
    withdrawn: false,
    successor: null,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      Promise.resolve({
        ok: true,
        json: async () =>
          url === "/api/practice"
            ? {
                lessons: [
                  {
                    id: `db-${id}-m1-g2`,
                    revision: 1,
                    title: "Game two",
                    kind: "replay",
                    ready: true,
                    reason: "",
                    sha256: digest,
                  },
                  {
                    id: "published",
                    revision: 1,
                    title: "Native",
                    kind: "practice",
                    ready: true,
                    reason: "",
                    sha256: digest,
                  },
                ],
              }
            : url === "/api/replays"
              ? { selections: [], replays: [] }
              : { format: "ygolesson-index", version: 1, lessons: [published] },
      }),
    ),
  );
  render(<LessonLibrary />);
  await screen.findByText("Game two");
  fireEvent.change(screen.getByLabelText("Search catalogue"), {
    target: { value: "Unchained" },
  });
  expect(
    screen
      .getByText("Game two")
      .closest("article")
      ?.querySelector("a")
      ?.getAttribute("href"),
  ).toContain("game=2");
  expect(screen.queryByText("Published test")).toBeNull();
  fireEvent.change(screen.getByLabelText("Search catalogue"), {
    target: { value: "Published test" },
  });
  fireEvent.change(screen.getByLabelText("Filter by type"), {
    target: { value: "published" },
  });
  fireEvent.change(screen.getByLabelText("Filter by guide"), {
    target: { value: "Example deck" },
  });
  const article = screen.getByText("Published test").closest("article");
  expect(article?.querySelector("button")?.disabled).toBe(false);
  expect(article?.querySelector("a")?.getAttribute("href")).toContain(
    "/published/1.ygolesson",
  );
});

test("shows empty state for a published-only search without matches", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      Promise.resolve({
        ok: true,
        json: async () =>
          url === "/api/practice"
            ? { lessons: [] }
            : url === "/api/replays"
              ? { selections: [], replays: [] }
              : { format: "ygolesson-index", version: 1, lessons: [] },
      }),
    ),
  );
  render(<LessonLibrary />);
  await screen.findByText("No published lessons.");
  fireEvent.change(screen.getByLabelText("Filter by type"), {
    target: { value: "published" },
  });
  fireEvent.change(screen.getByLabelText("Search catalogue"), {
    target: { value: "nothing" },
  });
  expect(screen.getByText("No items match your search.")).toBeTruthy();
});

test("searches published passcodes and preserves saved metadata and tutorial steps", async () => {
  const digest = "a".repeat(64);
  const published = {
    id: "published",
    revision: 1,
    title: "Published lesson",
    tags: [],
    guide: "Deck",
    variants: [],
    requirements: [123],
    missing: [],
    length: 10,
    sha256: digest,
    withdrawn: false,
    successor: null,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      Promise.resolve({
        ok: true,
        json: async () =>
          url === "/api/practice"
            ? {
                lessons: [
                  {
                    id: "db-42-99-m2-g3",
                    revision: 2,
                    title: "Prepared",
                    kind: "replay",
                    ready: true,
                    reason: "",
                    sha256: digest,
                  },
                  {
                    id: "tutorial",
                    revision: 1,
                    title: "Tutorial",
                    kind: "practice",
                    ready: true,
                    reason: "",
                    steps: ["1. Summon Medius"],
                  },
                ],
              }
            : url === "/api/replays"
              ? {
                  selections: [["42-99", 2, 3]],
                  replays: [
                    {
                      id: "42-99",
                      player: "Alice",
                      opponent: "Bob",
                      cards: ["Rabbit"],
                    },
                  ],
                }
              : { format: "ygolesson-index", version: 1, lessons: [published] },
      }),
    ),
  );
  render(<LessonLibrary />);
  await screen.findByText("Prepared");
  expect(screen.getByText("Tutorial steps")).toBeTruthy();
  expect(screen.getByText("Summon Medius")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Search catalogue"), {
    target: { value: "Rabbit" },
  });
  const article = screen.getByText("Prepared").closest("article");
  expect(article?.querySelector("a")?.getAttribute("href")).toContain(
    "match=2&game=3",
  );
  expect(article?.querySelector("button")?.disabled).toBe(false);
  fireEvent.change(screen.getByLabelText("Search catalogue"), {
    target: { value: "123" },
  });
  expect(screen.getByText("Published lesson")).toBeTruthy();
});

test("keeps partial results and reports saved replay loading or failure", async () => {
  let resolveReplay!: (value: unknown) => void;
  const pending = new Promise((resolve) => {
    resolveReplay = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      url === "/api/replays"
        ? pending
        : Promise.resolve({
            ok: true,
            json: async () =>
              url === "/api/practice"
                ? {
                    lessons: [
                      {
                        id: "ready",
                        revision: 1,
                        title: "Available lesson",
                        ready: true,
                        reason: "",
                      },
                    ],
                  }
                : { format: "ygolesson-index", version: 1, lessons: [] },
          }),
    ),
  );
  render(<LessonLibrary />);
  expect(await screen.findByText("Available lesson")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Search catalogue"), {
    target: { value: "unknown" },
  });
  expect(screen.getByText("Loading saved replays…")).toBeTruthy();
  expect(screen.queryByText("No items match your search.")).toBeNull();
  resolveReplay({ ok: false });
  expect(
    await screen.findByText(
      "Saved replays unavailable. Other catalogue results are shown.",
    ),
  ).toBeTruthy();
  expect(screen.queryByText("No items match your search.")).toBeNull();
  fireEvent.change(screen.getByLabelText("Search catalogue"), {
    target: { value: "Available lesson" },
  });
  expect(screen.getByText("Available lesson")).toBeTruthy();
});
