import * as v from "valibot";
import type { CatalogCard } from "./catalog";
import { workerRequest } from "./workerRequest";
import {
  deckSections,
  fromReferenceSession,
  maxHandSize,
  toReferenceSession,
  workspaceDraft,
  type Workspace,
  type WorkspaceDraft,
} from "./workspace";

export const maxSessionBytes = 2 ** 21;
export const sharePrefix = "#calculator/share/";
const maxPayload = 16384;
const storageKey = "playbook.calculator.v1";
const id = v.pipe(
  v.string(),
  v.nonEmpty(),
  v.check((s) => !!s.trim()),
);
const count = v.pipe(
  v.number(),
  v.safeInteger(),
  v.minValue(0),
  v.maxValue(maxHandSize),
);
const passcode = v.nullable(
  v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(0xffffffff)),
);
const naturalSection = v.nullable(v.picklist(["main", "extra"]));
const settings = v.object({
  handSize: count,
  mode: v.picklist(["progressive", "fast", "exact", "opening"]),
  workUnits: v.optional(v.pipe(v.number(), v.safeInteger(), v.minValue(1))),
  storageTier: v.optional(v.picklist(["Standard", "High", "VeryHigh"])),
});
const fraction = v.object({
  numerator: v.pipe(v.string(), v.regex(/^\d+$/)),
  denominator: v.pipe(v.string(), v.regex(/^[1-9]\d*$/)),
});
const pin = v.object({
  id,
  title: v.string(),
  deckSize: count,
  settings,
  labels: v.optional(v.record(v.string(), v.string())),
  rows: v.array(
    v.object({
      id,
      ...fraction.entries,
      kind: v.picklist(["opening", "combo", "group", "total"]),
      accuracy: v.picklist(["Exact", "Bounded", "Uncertified"]),
      evidence: v.string(),
      lower: v.optional(fraction),
      upper: v.optional(fraction),
    }),
  ),
});

// The worker owns the nested reference schema, including effect plans.
const envelope = v.strictObject({
  version: v.literal(1),
  nextId: v.pipe(count, v.minValue(1)),
  draft: v.strictObject({
    deck: v.looseObject({
      title: v.optional(v.string()),
      id: v.optional(v.string()),
    }),
    entryOrder: v.array(id),
    comboIds: v.array(id),
    pins: v.array(pin),
    settings,
    copies: v.array(
      v.object({
        id,
        passcode,
        entryId: id,
        section: v.picklist(deckSections),
        inferredSection: naturalSection,
      }),
    ),
    entries: v.record(
      id,
      v.object({
        canonicalId: passcode,
        passcode,
        naturalSection,
        referenceKey: passcode,
        catalogued: v.boolean(),
        needsPreparation: v.optional(v.boolean()),
        card: v.looseObject({
          Id: id,
          Name: v.nullable(v.string()),
          Active: v.boolean(),
          Categories: v.array(v.unknown()),
        }),
      }),
    ),
    reference: v.looseObject({
      Categories: v.array(v.unknown()),
      Combos: v.array(v.unknown()),
      ComboGroups: v.array(v.unknown()),
    }),
  }),
});

function checkSize(text: string) {
  if (
    text.length > maxSessionBytes ||
    new TextEncoder().encode(text).length > maxSessionBytes
  )
    throw Error("Session exceeds the 2 MiB size limit.");
  return text;
}

function validateEnvelope(
  data: unknown,
  catalog?: ReadonlyMap<number, CatalogCard>,
) {
  const parsed = v.safeParse(envelope, data, { abortEarly: true });
  if (!parsed.success)
    throw Error("Invalid or unsupported calculator session.");
  const { draft, nextId } = parsed.output;
  const { copies, entries, entryOrder, comboIds, reference, pins } = draft;
  for (const ids of [
    entryOrder,
    comboIds,
    copies.map((c) => c.id),
    pins.map((p) => p.id),
  ])
    if (new Set(ids).size !== ids.length) throw Error("Duplicate session IDs.");
  if (
    Object.keys(entries).length !== entryOrder.length ||
    entryOrder.some(
      (id) => !Object.hasOwn(entries, id) || entries[id].card.Id !== id,
    ) ||
    comboIds.length !== reference.Combos.length
  )
    throw Error("Session entries or combo IDs do not match.");
  if (catalog)
    for (const entry of Object.values(entries)) {
      const known =
        entry.passcode === null ? undefined : catalog.get(entry.passcode);
      if (
        entry.catalogued !== Boolean(known) ||
        entry.referenceKey !== (known?.referenceKey ?? null) ||
        entry.canonicalId !== (known?.canonicalId ?? entry.passcode) ||
        (entry.passcode !== null &&
          entry.naturalSection !== (known?.naturalSection ?? null)) ||
        (entry.needsPreparation && !entry.referenceKey)
      )
        throw Error("A saved entry does not match the local card catalogue.");
    }
  for (const copy of copies) {
    const entry = entries[copy.entryId];
    if (
      !Object.hasOwn(entries, copy.entryId) ||
      Number(copy.id.match(/^copy-(\d+)$/)?.[1]) >= nextId
    )
      throw Error("Invalid session copy ID or missing entry.");
    if (
      catalog &&
      (copy.passcode === null
        ? null
        : (catalog.get(copy.passcode)?.canonicalId ?? copy.passcode)) !==
        entry.canonicalId
    )
      throw Error("A passcode does not match its saved card identity.");
  }
  return parsed.output;
}

export function encodeWorkspace(state: Workspace): string {
  const data = validateEnvelope({
    version: 1,
    nextId: state.nextId,
    draft: workspaceDraft(state),
  });
  return checkSize(JSON.stringify(data));
}

export async function decodeWorkspace(
  text: string,
  catalog?: ReadonlyMap<number, CatalogCard>,
  signal?: AbortSignal,
): Promise<Workspace> {
  const data = JSON.parse(checkSize(text));
  if (data && Array.isArray(data.Cards) && !Object.hasOwn(data, "version")) {
    const { session } = await workerRequest("import", { json: text }, signal);
    return fromReferenceSession(session, catalog ?? new Map());
  }
  const { draft, nextId } = validateEnvelope(data, catalog);
  const { entryOrder, entries, comboIds } = draft;
  // Reconstruct the editable model only from the validated reference graph.
  // A temporarily empty hand-size input still needs to survive autosave.
  const projected = toReferenceSession(draft as WorkspaceDraft);
  const { session } = await workerRequest(
    "import",
    {
      json: JSON.stringify({ ...projected, HandSize: projected.HandSize || 1 }),
    },
    signal,
  );
  const validated = fromReferenceSession(session, catalog ?? new Map());
  if (
    validated.entryOrder.length !== entryOrder.length ||
    validated.entryOrder.some((id, i) => id !== entryOrder[i]) ||
    validated.comboIds.length !== comboIds.length
  )
    throw Error("The reference session does not match this workspace.");
  const restored = { ...validated.entries };
  for (const id of entryOrder) {
    const entry = entries[id];
    restored[id] = {
      ...entry,
      card: { ...validated.entries[id].card, Active: entry.card.Active },
    };
  }
  return {
    ...draft,
    entries: restored,
    reference: validated.reference,
    nextId,
    revision: 0,
    undo: [],
    redo: [],
  };
}

export function autosave(state: Workspace) {
  // One atomic setItem leaves the old pair untouched on quota failure.
  const current = encodeWorkspace(state);
  const previous =
    state.recovery && encodeWorkspace({ ...state, ...state.recovery });
  localStorage.setItem(storageKey, JSON.stringify({ current, previous }));
}

export async function restore(
  catalog?: ReadonlyMap<number, CatalogCard>,
  signal?: AbortSignal,
  warn?: (message: string) => void,
) {
  const raw = localStorage.getItem(storageKey);
  if (!raw) return null;
  const { current, previous } = JSON.parse(raw);
  let state: Workspace;
  try {
    state = await decodeWorkspace(current, catalog, signal);
  } catch (error) {
    signal?.throwIfAborted();
    if (previous === undefined) throw error;
    const recovered = await decodeWorkspace(previous, catalog, signal);
    warn?.("Could not read the current autosave. Restored the previous draft.");
    return recovered;
  }
  if (previous === undefined) return state;
  try {
    const prior = await decodeWorkspace(previous, catalog, signal);
    return {
      ...state,
      recovery: workspaceDraft(prior),
      nextId: Math.max(state.nextId, prior.nextId),
    };
  } catch {
    signal?.throwIfAborted();
    warn?.(
      "Restored your current draft. The previous autosave could not be read.",
    );
    return state;
  }
}

export async function shareFragment(state: Workspace): Promise<string> {
  const bytes = new TextEncoder().encode(encodeWorkspace(state));
  const compressed = new Response(bytes).body!.pipeThrough(
    new CompressionStream("gzip"),
  );
  const packed = new Uint8Array(await new Response(compressed).arrayBuffer());
  if (packed.length > (maxPayload * 3) / 4)
    throw Error("Link too long. Download the workspace file instead.");
  return (
    sharePrefix +
    btoa(String.fromCharCode(...packed))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "")
  );
}

export async function readFragment(hash: string): Promise<string> {
  const payload = hash.slice(sharePrefix.length);
  if (
    !hash.startsWith(sharePrefix) ||
    payload.length > maxPayload ||
    !/^[\w-]+$/.test(payload)
  )
    throw Error("Invalid or oversized share link.");
  const packed = Uint8Array.from(
    atob(payload.replaceAll("-", "+").replaceAll("_", "/")),
    (c) => c.charCodeAt(0),
  );
  const reader = new Response(packed)
    .body!.pipeThrough(new DecompressionStream("gzip"))
    .getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "",
    size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      if ((size += value.length) > maxSessionBytes)
        throw Error("Share exceeds the 2 MiB size limit.");
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
}
