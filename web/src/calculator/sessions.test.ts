import { afterEach, expect, it, vi } from "vitest";
import { parseRoute } from "../navigation";
import {
  decodeWorkspace,
  encodeWorkspace,
  shareFragment,
  readFragment,
  autosave,
  restore,
} from "./sessions";
import {
  edit,
  fromDeck,
  toDeck,
  toReferenceSession,
  type Workspace,
} from "./workspace";

// The C# codec needs WebAssembly and a browser worker. Browser tests cover the
// real migration and rejection paths. Keep these tests focused on the site data.
vi.mock("./workerRequest", () => ({
  workerRequest: async (_: string, { json }: { json: string }) => {
    const session = JSON.parse(json);
    if (
      session.Cards.some((card: { DrawCount: number }) => card.DrawCount === 9)
    )
      throw Error("Unsupported effect plan");
    return { session };
  },
}));
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

const deck = fromDeck(
  { title: "éclat ★", main: [10, 10, 10], extra: [91], side: [4294967295] },
  new Map(),
);
const split = edit(deck, { type: "split", copyIds: [deck.copies[0].id] });
const configured: Workspace = {
  ...split,
  settings: { mode: "fast", handSize: 2, workUnits: 10, storageTier: "High" },
  reference: {
    ...split.reference,
    Categories: [{ Name: "Starter" }],
    Combos: [
      {
        Name: "A",
        Categories: [],
        Cards: [{ CardId: split.entryOrder[0], MinCount: 1, MaxCount: 2 }],
      },
    ],
    DrawActivationPriority: {
      Mode: "CustomPriority",
      CardIds: [split.entryOrder[0]],
    },
  },
  comboIds: ["combo-a"],
  pins: [
    {
      id: "p1",
      title: "Before",
      deckSize: 3,
      settings: split.settings,
      labels: { "combo:combo-a": "A" },
      rows: [
        {
          kind: "combo",
          id: "combo-a",
          numerator: "2",
          denominator: "3",
          accuracy: "Exact",
          evidence: "Opening hand",
        },
      ],
    },
  ],
};
it("preserves copies, identities, disabled state, order, priorities, odds and pin labels without history", async () => {
  const saved = edit(configured, {
    type: "activate",
    entryId: configured.entryOrder[0],
    active: false,
  });
  const loaded = await decodeWorkspace(encodeWorkspace(saved));
  expect(loaded).toEqual({ ...saved, revision: 0, undo: [], redo: [] });
  expect(toDeck(loaded)).toEqual({
    title: "éclat ★",
    main: [10, 10, 10],
    extra: [91],
    side: [4294967295],
  });
  expect(toReferenceSession(loaded).Cards[0].Active).toBe(false);
});
it("accepts standalone reference JSON and rejects invalid sessions and unsupported effects", async () => {
  const session = toReferenceSession(configured);
  const imported = await decodeWorkspace(JSON.stringify(session));
  expect(toReferenceSession(imported)).toEqual(session);
  await expect(decodeWorkspace("{}")).rejects.toThrow();
  await expect(
    decodeWorkspace(
      JSON.stringify({
        ...session,
        Cards: [{ ...session.Cards[0], DrawCount: 9 }],
      }),
    ),
  ).rejects.toThrow(/Unsupported/);
});
it("rejects bad versions, dangling copies, collisions, malformed pinned fractions and unsupported site plans", async () => {
  const copy = configured.copies[0];
  const [pin] = configured.pins;
  const id = configured.entryOrder[0];
  const entry = configured.entries[id];
  const corruptions = [
    { copies: [{ ...copy, entryId: "missing" }] },
    { copies: [{ ...copy, section: "bad" }] },
    { copies: [copy, copy] },
    { pins: [{ ...pin, rows: [{ ...pin.rows[0], denominator: "0" }] }] },
    { entryOrder: [id, id] },
    {
      entries: {
        ...configured.entries,
        [id]: { ...entry, card: { ...entry.card, DrawCount: 9 } },
      },
    },
    { settings: { ...configured.settings, mode: "invented" } },
  ];
  const file = JSON.parse(encodeWorkspace(configured));
  for (const fields of corruptions) {
    await expect(
      decodeWorkspace(
        JSON.stringify({ ...file, draft: { ...file.draft, ...fields } }),
      ),
    ).rejects.toThrow();
  }
  await expect(
    decodeWorkspace(
      JSON.stringify({
        ...JSON.parse(encodeWorkspace(configured)),
        version: 50,
      }),
    ),
  ).rejects.toThrow();
});
it("stores one recovery draft across refresh and excludes private drafts from shared links and files", async () => {
  const current = edit(configured, {
    type: "replace",
    workspace: fromDeck({ title: "Current", main: [23] }, new Map()),
  });
  autosave(current);
  const restored = await restore();
  expect(restored?.deck.title).toBe("Current");
  expect(edit(restored!, { type: "recover" }).pins).toEqual(configured.pins);
  expect(encodeWorkspace(current)).not.toContain("éclat");
  const fragment = await shareFragment(current);
  expect(parseRoute(fragment)).toEqual({ kind: "calculator" });
  const shared = await decodeWorkspace(await readFragment(fragment));
  expect(shared.deck.title).toBe("Current");
  expect(shared.recovery).toBeUndefined();
});
it("leaves the last draft intact after quota errors and malformed or oversized shares", async () => {
  autosave(configured);
  vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
    throw new DOMException("Quota", "QuotaExceededError");
  });
  expect(() => autosave(deck)).toThrow();
  for (const fragment of [
    "#calculator/share/",
    "#calculator/share/%%",
    "#calculator/share/xxxxx",
    "#calculator/share/" + "b".repeat(20000),
  ])
    await expect(readFragment(fragment)).rejects.toThrow();
  await expect(decodeWorkspace("x".repeat(2 ** 21 + 1))).rejects.toThrow(
    /size|MiB/,
  );
  expect((await restore())?.pins).toEqual(configured.pins);
});

it("limits compressed links on creation and decoded bytes while streaming", async () => {
  const longTitle = Array.from(
    crypto.getRandomValues(new Uint32Array(6000)),
  ).join(",");
  const large = { ...deck, deck: { title: longTitle } };
  expect(JSON.parse(encodeWorkspace(large)).draft.deck.title).toBe(longTitle);
  await expect(shareFragment(large)).rejects.toThrow(/download/i);
  const inflated = new Uint8Array(2 ** 21 + 1);
  const packed = await new Response(
    new Response(inflated).body!.pipeThrough(new CompressionStream("gzip")),
  ).arrayBuffer();
  const raw = btoa(String.fromCharCode(...new Uint8Array(packed)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  await expect(readFragment("#calculator/share/" + raw)).rejects.toThrow(/MiB/);
});

it("rejects a site file that forges the natural section or reference key of a known card", async () => {
  const catalog = new Map([
    [
      10,
      {
        passcode: 10,
        canonicalId: 10,
        referenceKey: 10,
        naturalSection: "main" as const,
        name: "Starter",
        type: null,
        attribute: null,
        race: null,
        level: null,
        faceUrl: null,
        faceStatus: "missing" as const,
        text: null,
      },
    ],
  ]);
  const known = fromDeck({ main: [10] }, catalog);
  const [id] = known.entryOrder;
  for (const changes of [
    { naturalSection: "extra" as const },
    { referenceKey: 22 },
  ]) {
    const text = encodeWorkspace({
      ...known,
      entries: { [id]: { ...known.entries[id], ...changes } },
    });
    await expect(decodeWorkspace(text, catalog)).rejects.toThrow();
  }
});

it("rejects hand sizes outside the engine's Int32 range before changing or serializing the draft", async () => {
  const lastValid = edit(configured, {
    type: "setSettings",
    settings: { handSize: 2147483647 },
  });
  autosave(lastValid);
  const invalid = {
    ...lastValid,
    settings: { ...lastValid.settings, handSize: 2147483648 },
  };
  expect(() =>
    edit(lastValid, { type: "setSettings", settings: invalid.settings }),
  ).toThrow(/hand size/i);
  expect(() => encodeWorkspace(invalid)).toThrow();
  expect(() => autosave(invalid)).toThrow();
  expect((await restore())?.settings.handSize).toBe(2147483647);
});

it.each(["current", "previous"] as const)(
  "restores the intact draft and warns when the %s autosave is unreadable",
  async (bad) => {
    autosave(edit(configured, { type: "replace", workspace: deck }));
    const key = localStorage.key(0)!;
    const pair = JSON.parse(localStorage.getItem(key)!);
    pair[bad] = "{bad json";
    localStorage.setItem(key, JSON.stringify(pair));
    const warnings: string[] = [];
    const restored = await restore(undefined, undefined, (message: string) =>
      warnings.push(message),
    );
    expect(restored?.settings.handSize).toBe(bad === "previous" ? 5 : 2);
    expect(restored?.recovery).toBeUndefined();
    expect(warnings.join(" ")).toMatch(new RegExp(bad, "i"));
    expect(JSON.parse(localStorage.getItem(key)!)[bad]).toBe("{bad json");
  },
);
