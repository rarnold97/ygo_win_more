import { validateImportedDeck } from "../decks";
import type { Card, Deck, Guide } from "../generated/content";
import type { CatalogCard } from "./catalog";
import type { OddsRow, OpeningCard, StorageTier } from "./protocol";

export const deckSections = ["main", "extra", "side"] as const;
export const maxHandSize = 0x7fffffff; // The reference engine stores hand sizes as Int32.
const maxPasscode = 0xffffffff;
const historyLimit = 50;
export type DeckSection = (typeof deckSections)[number];
type NaturalSection = Exclude<DeckSection, "side">;

export type CardSelector =
  | Readonly<{
      Kind: "Any" | "Category" | "AnyOf" | "AllOf";
      Categories: readonly string[];
    }>
  | Readonly<{
      Kind: "AnyOf" | "AllOf" | "Objective" | "Not";
      Children: readonly CardSelector[];
    }>
  | Readonly<{ Kind: "LevelAtLeast"; Minimum: number }>
  | Readonly<{
      Kind: "NumericRange";
      Property: "Level" | "Rank" | "Link";
      Minimum: number | null;
      Maximum: number | null;
      ObjectiveOnly: boolean;
    }>;

export type ReferenceCategory = Readonly<{
  Name: string;
  Source?: "User" | "Metadata";
  MetadataKey?: string | null;
  Rule?: CardSelector;
}>;

type RequirementBounds = Readonly<{
  MinCount: number;
  MaxCount: number;
  MaximumMode?: "Fixed" | "HandSize";
}>;

export type ReferenceCardRequirement = RequirementBounds &
  Readonly<{ CardId: string }>;
export type ReferenceCategoryRequirement = RequirementBounds &
  (
    | Readonly<{ BaseCategory: ReferenceCategory }>
    | Readonly<{
        Selector: CardSelector;
        CategoryBases: readonly ReferenceCategory[];
      }>
  );
export type ReferenceAlternative =
  | Readonly<{ Kind: "Card"; Card: ReferenceCardRequirement }>
  | Readonly<{ Kind: "Category"; Category: ReferenceCategoryRequirement }>;

export type ReferenceCombo = Readonly<{
  Name?: string | null;
  Active?: boolean;
  GroupId?: string | null;
  Categories: readonly ReferenceCategoryRequirement[];
  Cards?: readonly ReferenceCardRequirement[];
  AlternativeGroups?: readonly Readonly<{
    Alternatives: readonly ReferenceAlternative[];
  }>[];
  RequirementOrder?: readonly Readonly<{
    Kind: "Card" | "Category" | "Group";
    Index: number;
  }>[];
}>;

export type ReferenceCardDefinition = Readonly<{
  Id: string;
  Name: string | null;
  Active: boolean;
  Categories: readonly ReferenceCategory[];
  ExternalCardId?: number | null;
  SimulationEnabled?: boolean;
  ManualMetadataCategoryKeys?: readonly string[];
  // The reference service validates effect plans and any opaque plan properties.
  [field: string]: unknown;
}>;

export type ReferenceCard = ReferenceCardDefinition &
  Readonly<{ Copies: number }>;

export type ReferenceRules = Readonly<{
  Categories: readonly ReferenceCategory[];
  Combos: readonly ReferenceCombo[];
  ComboGroups: readonly Readonly<{ Id: string; Name: string }>[];
  DrawActivationPriority?: Readonly<{
    Mode: "EncounterOrder" | "CustomPriority";
    CardIds: readonly string[];
  }>;
  CategoryColorIndices?: Readonly<Record<string, number>>;
}>;

export type ReferenceSession = ReferenceRules &
  Readonly<{
    SchemaVersion: 15;
    Cards: readonly ReferenceCard[];
    HandSize: number;
    CalculationModel: "Fast" | "Exact" | "OpeningHand";
    FastExecutionStrategy: "Progressive" | "FastOnly";
  }>;

type ReferenceSessionInput = Omit<
  ReferenceSession,
  "ComboGroups" | "CategoryColorIndices"
> &
  Readonly<{
    ComboGroups?: ReferenceRules["ComboGroups"] | null;
    CategoryColorIndices?: ReferenceRules["CategoryColorIndices"] | null;
  }>;

export type WorkspaceCopy = Readonly<{
  id: string;
  passcode: number | null;
  entryId: string;
  section: DeckSection;
  inferredSection: NaturalSection | null;
}>;

export type WorkspaceEntry = Readonly<{
  canonicalId: number | null;
  passcode: number | null;
  naturalSection: NaturalSection | null;
  referenceKey: number | null;
  catalogued: boolean;
  needsPreparation?: boolean;
  card: ReferenceCardDefinition;
}>;

export type WorkspaceSettings = Readonly<{
  handSize: number;
  mode: "progressive" | "fast" | "exact" | "opening";
  workUnits?: number;
  storageTier?: StorageTier;
}>;

export type WorkspacePin = Readonly<{
  id: string;
  title: string;
  settings: WorkspaceSettings;
  deckSize: number;
  labels?: Readonly<Record<string, string>>;
  rows: readonly Readonly<OddsRow>[];
}>;

type WorkspaceDeck = Readonly<Omit<Deck, DeckSection>>;

export type WorkspaceDraft = Readonly<{
  deck: WorkspaceDeck;
  copies: readonly WorkspaceCopy[];
  entries: Readonly<Record<string, WorkspaceEntry>>;
  entryOrder: readonly string[];
  settings: WorkspaceSettings;
  reference: ReferenceRules;
  comboIds: readonly string[];
  pins: readonly WorkspacePin[];
}>;

export type Workspace = WorkspaceDraft &
  Readonly<{
    revision: number;
    nextId: number;
    undo: readonly WorkspaceDraft[];
    redo: readonly WorkspaceDraft[];
    recovery?: WorkspaceDraft;
  }>;

type GuideDeck = Readonly<{ deck: Deck; variantTitles: readonly string[] }>;
type GuideDeckGroup = Readonly<{
  id: string | null;
  title: string;
  decks: GuideDeck[];
}>;

export function groupGuideDecks(
  decks: readonly Deck[],
  guides: readonly Guide[],
): GuideDeckGroup[] {
  const byId = new Map<string, Deck>();
  for (const deck of decks)
    if (deck.id !== undefined && !byId.has(deck.id)) byId.set(deck.id, deck);
  const seen = new Set<string>();
  const groups: GuideDeckGroup[] = [];
  for (const guide of guides) {
    const group: GuideDeckGroup = {
      id: guide.id,
      title: guide.title,
      decks: [],
    };
    const ids = guide.deck_ids ?? (guides.length === 1 ? [...byId.keys()] : []);
    for (const id of ids) {
      const deck = byId.get(id);
      if (!deck || seen.has(id)) continue;
      seen.add(id);
      const variantIds =
        guide.deck_variant_ids?.[id] ??
        (deck.variant_id ? [deck.variant_id] : []);
      const variantTitles = variantIds.flatMap((variantId) => {
        const title = guide.variants?.find(({ id }) => id === variantId)?.title;
        return title ? [title] : [];
      });
      group.decks.push({
        deck,
        variantTitles: variantTitles.length
          ? variantTitles
          : deck.variant
            ? [deck.variant]
            : [],
      });
    }
    if (group.decks.length) groups.push(group);
  }
  const ungrouped: GuideDeckGroup = {
    id: null,
    title: "Ungrouped decks",
    decks: [],
  };
  for (const deck of decks) {
    if (deck.id !== undefined) {
      if (seen.has(deck.id)) continue;
      seen.add(deck.id);
    }
    ungrouped.decks.push({
      deck,
      variantTitles: deck.variant ? [deck.variant] : [],
    });
  }
  if (ungrouped.decks.length) groups.push(ungrouped);
  return groups;
}

function newEntry(
  id: string,
  passcode: number,
  card?: CatalogCard,
): WorkspaceEntry {
  const canonicalId = card?.canonicalId ?? passcode;
  return {
    canonicalId,
    passcode,
    naturalSection: card?.naturalSection ?? null,
    referenceKey: card?.referenceKey ?? null,
    catalogued: Boolean(card),
    needsPreparation: card?.referenceKey != null,
    card: {
      Id: id,
      Name: card?.name ?? `Unknown card ${passcode}`,
      Active: true,
      Categories: [],
      ...(card && canonicalId > 0 && canonicalId <= 2147483647
        ? { ExternalCardId: canonicalId }
        : {}),
    },
  };
}

function emptyWorkspace(deck: WorkspaceDeck): Workspace {
  return {
    deck,
    copies: [],
    entries: {},
    entryOrder: [],
    settings: { handSize: 5, mode: "progressive", storageTier: "Standard" },
    reference: { Categories: [], Combos: [], ComboGroups: [] },
    comboIds: [],
    pins: [],
    revision: 0,
    nextId: 1,
    undo: [],
    redo: [],
  };
}

export function fromDeck(
  deck: Deck,
  catalog: ReadonlyMap<number, CatalogCard>,
): Workspace {
  const { main, extra, side, ...metadata } = deck;
  const state = emptyWorkspace(structuredClone(metadata));
  const copies: WorkspaceCopy[] = [];
  const entries: Record<string, WorkspaceEntry> = {};
  const entryOrder: string[] = [];
  const entryIds = new Map<number, string>();
  let nextId = state.nextId;
  const sections = { main, extra, side };
  for (const section of deckSections) {
    for (const passcode of sections[section] ?? []) {
      const card = catalog.get(passcode);
      const canonicalId = card?.canonicalId ?? passcode;
      let entryId = entryIds.get(canonicalId);
      if (!entryId) {
        entryId = `entry-${nextId++}`;
        entryIds.set(canonicalId, entryId);
        entries[entryId] = newEntry(entryId, passcode, card);
        entryOrder.push(entryId);
      } else if (card && !entries[entryId].catalogued) {
        entries[entryId] = newEntry(entryId, passcode, card);
      }
      copies.push({
        id: `copy-${nextId++}`,
        passcode,
        entryId,
        section,
        inferredSection: section === "side" ? null : section,
      });
    }
  }
  return { ...state, entries, entryOrder, copies, nextId };
}

export function toDeck(state: WorkspaceDraft): Deck {
  const deck = {
    ...structuredClone(state.deck),
    main: [] as number[],
    extra: [] as number[],
    side: [] as number[],
  };
  for (const copy of state.copies)
    if (copy.passcode !== null) deck[copy.section].push(copy.passcode);
  return deck;
}

type CardChoice = Readonly<{
  passcode: number;
  card?: CatalogCard;
  entryId?: string;
}>;

export type Edit =
  | (CardChoice & Readonly<{ type: "add"; section?: DeckSection }>)
  | (CardChoice & Readonly<{ type: "correct"; copyId: string }>)
  | Readonly<{ type: "remove"; copyId: string }>
  | Readonly<{
      type: "move";
      copyId: string;
      section: DeckSection;
      index?: number;
    }>
  | Readonly<{ type: "reorder"; copyId: string; index: number }>
  | Readonly<{ type: "split"; copyIds: readonly string[] }>
  | Readonly<{ type: "activate"; entryId: string; active: boolean }>
  | Readonly<{
      type: "setEntry";
      entryId: string;
      card: ReferenceCardDefinition;
    }>
  | Readonly<{ type: "reorderEntries"; entryIds: readonly string[] }>
  | Readonly<{ type: "setSettings"; settings: Partial<WorkspaceSettings> }>
  | Readonly<{
      type: "setReference";
      reference: ReferenceRules;
      comboIds: readonly string[];
    }>
  | Readonly<{
      type: "saveModel";
      revision: number;
      model: Pick<
        WorkspaceDraft,
        "copies" | "entries" | "entryOrder" | "reference" | "comboIds"
      >;
    }>
  | Readonly<{ type: "setPins"; pins: readonly WorkspacePin[] }>
  | Readonly<{ type: "replace"; workspace: Workspace }>
  | Readonly<{ type: "recover" | "undo" | "redo" }>;

export class AmbiguousEntryError extends Error {
  constructor(readonly entryIds: readonly string[]) {
    super("Choose an entry for this card.");
  }
}

export function workspaceDraft(state: Workspace): WorkspaceDraft {
  const {
    deck,
    copies,
    entries,
    entryOrder,
    settings,
    reference,
    comboIds,
    pins,
  } = state;
  return {
    deck,
    copies,
    entries,
    entryOrder,
    settings,
    reference,
    comboIds,
    pins,
  };
}

export function edit(state: Workspace, action: Edit): Workspace {
  const current = workspaceDraft(state);
  const revision = state.revision + 1;
  const { recovery, undo, redo } = state;
  let { nextId } = state;

  if (action.type === "undo") {
    const previous = undo.at(-1);
    return previous
      ? {
          ...state,
          ...previous,
          revision,
          undo: undo.slice(0, -1),
          redo: [...redo, current],
        }
      : state;
  }
  if (action.type === "redo") {
    const following = redo.at(-1);
    return following
      ? {
          ...state,
          ...following,
          revision,
          undo: [...undo, current],
          redo: redo.slice(0, -1),
        }
      : state;
  }
  if (action.type === "replace" || action.type === "recover") {
    const replacement =
      action.type === "replace" ? workspaceDraft(action.workspace) : recovery;
    if (!replacement) return state;
    if (action.type === "replace")
      nextId = Math.max(nextId, action.workspace.nextId);
    return {
      ...replacement,
      nextId,
      revision,
      recovery: current,
      undo: [],
      redo: [],
    };
  }

  let revised = current;
  switch (action.type) {
    case "add":
    case "correct": {
      const original =
        action.type === "correct" ? findCopy(state, action.copyId) : undefined;
      const { passcode, card } = action;
      if (
        !Number.isInteger(passcode) ||
        passcode < 0 ||
        passcode > maxPasscode ||
        (card && card.passcode !== passcode)
      )
        throw Error("Invalid passcode.");
      const knownCopy = state.copies.find((copy) => copy.passcode === passcode);
      const known = knownCopy
        ? state.entries[knownCopy.entryId]
        : Object.values(state.entries).find(
            (entry) => entry.passcode === passcode,
          );
      const canonicalId = card?.canonicalId ?? known?.canonicalId ?? passcode;
      const matching = state.entryOrder.filter(
        (id) => state.entries[id].canonicalId === canonicalId,
      );
      let entryId =
        action.entryId ??
        (original && matching.includes(original.entryId)
          ? original.entryId
          : undefined);
      if (entryId !== undefined && !matching.includes(entryId))
        throw Error("Entry does not match this passcode.");
      if (entryId === undefined && matching.length > 1)
        throw new AmbiguousEntryError(matching);
      entryId ??= matching[0];

      const naturalSection =
        card?.naturalSection ??
        known?.naturalSection ??
        (entryId === undefined ? null : state.entries[entryId].naturalSection);
      let preferredSection = naturalSection;
      if (!preferredSection && original?.passcode === passcode) {
        preferredSection = original.inferredSection;
      } else if (!preferredSection && action.type === "add" && entryId) {
        const inferredSections = new Set<NaturalSection>();
        for (const copy of state.copies)
          if (copy.entryId === entryId && copy.inferredSection)
            inferredSections.add(copy.inferredSection);
        if (inferredSections.size === 1)
          preferredSection = inferredSections.values().next().value ?? null;
      }
      const section =
        original?.section ??
        (action.type === "add" ? action.section : undefined) ??
        preferredSection;
      if (!section)
        throw Error("Choose a deck section for this unresolved card.");
      if (
        preferredSection &&
        section !== "side" &&
        section !== preferredSection
      )
        throw Error(
          `This card belongs in the ${preferredSection} section or Side Deck.`,
        );

      if (
        original?.passcode === passcode &&
        original.entryId === entryId &&
        (!card || state.entries[entryId].catalogued)
      )
        return state;
      let { entries, entryOrder } = state;
      if (entryId === undefined) {
        do {
          entryId = `entry-${nextId++}`;
        } while (Object.hasOwn(entries, entryId));
        entries = { ...entries, [entryId]: newEntry(entryId, passcode, card) };
        entryOrder = [...entryOrder, entryId];
      } else if (card && !entries[entryId].catalogued) {
        const previous = entries[entryId];
        const updated = newEntry(entryId, passcode, card);
        entries = {
          ...entries,
          [entryId]: {
            ...updated,
            card: {
              ...previous.card,
              Name: updated.card.Name,
              ExternalCardId: updated.card.ExternalCardId,
            },
          },
        };
      }
      const copy: WorkspaceCopy = {
        id: original?.id ?? `copy-${nextId++}`,
        passcode,
        entryId,
        section,
        inferredSection:
          preferredSection ?? (section === "side" ? null : section),
      };
      const copies = original
        ? state.copies.map((item) => (item.id === copy.id ? copy : item))
        : [...state.copies, copy];
      revised = { ...current, entries, entryOrder, copies };
      break;
    }
    case "remove": {
      findCopy(state, action.copyId);
      revised = {
        ...current,
        copies: state.copies.filter((copy) => copy.id !== action.copyId),
      };
      break;
    }
    case "move":
    case "reorder": {
      const copy = findCopy(state, action.copyId);
      const section = action.type === "move" ? action.section : copy.section;
      if (section === copy.section && action.index === undefined) return state;
      const natural =
        state.entries[copy.entryId].naturalSection ?? copy.inferredSection;
      if (section !== copy.section && section !== "side" && section !== natural)
        throw Error(
          natural
            ? `This card belongs in the ${natural} section or Side Deck.`
            : "This card's natural section is unresolved. Correct its passcode before moving it out of the Side Deck.",
        );
      const copies = state.copies.filter(({ id }) => id !== copy.id);
      const target = copies.filter((item) => item.section === section);
      const index = action.index ?? target.length;
      if (!Number.isInteger(index) || index < 0 || index > target.length)
        throw Error("Invalid position in the deck section.");
      if (
        section === copy.section &&
        state.copies
          .filter((item) => item.section === section)
          .indexOf(copy) === index
      )
        return state;
      const before = target[index];
      const after = target.at(-1);
      const insertAt = before
        ? copies.indexOf(before)
        : after
          ? copies.indexOf(after) + 1
          : copies.length;
      copies.splice(insertAt, 0, { ...copy, section });
      revised = { ...current, copies };
      break;
    }
    case "split": {
      const ids = new Set(action.copyIds);
      const selected = state.copies.filter((copy) => ids.has(copy.id));
      const first = selected[0];
      if (
        !first ||
        selected.length !== ids.size ||
        selected.some((copy) => copy.entryId !== first.entryId)
      )
        throw Error("Select copies from one entry to split.");
      if (
        selected.length ===
        state.copies.filter((copy) => copy.entryId === first.entryId).length
      )
        throw Error("Leave at least one copy in the original entry.");
      let entryId: string;
      do {
        entryId = `entry-${nextId++}`;
      } while (Object.hasOwn(state.entries, entryId));
      const entry = state.entries[first.entryId];
      const entryOrder = [...state.entryOrder];
      entryOrder.splice(entryOrder.indexOf(first.entryId) + 1, 0, entryId);
      revised = {
        ...current,
        entries: {
          ...state.entries,
          [entryId]: { ...entry, card: { ...entry.card, Id: entryId } },
        },
        entryOrder,
        copies: state.copies.map((copy) =>
          ids.has(copy.id) ? { ...copy, entryId } : copy,
        ),
      };
      break;
    }
    case "activate":
    case "setEntry": {
      const { entryId } = action;
      if (!Object.hasOwn(state.entries, entryId))
        throw Error("Unknown workspace entry.");
      const entry = state.entries[entryId];
      if (action.type === "activate" && action.active === entry.card.Active)
        return state;
      if (action.type === "setEntry" && action.card.Id !== entryId)
        throw Error("Entry IDs cannot change.");
      const card =
        action.type === "activate"
          ? { ...entry.card, Active: action.active }
          : structuredClone(action.card);
      revised = {
        ...current,
        entries: {
          ...state.entries,
          [entryId]: {
            ...entry,
            card,
            ...(action.type === "setEntry" && { needsPreparation: false }),
          },
        },
      };
      break;
    }
    case "reorderEntries": {
      if (
        action.entryIds.length !== state.entryOrder.length ||
        new Set(action.entryIds).size !== state.entryOrder.length ||
        action.entryIds.some((id) => !Object.hasOwn(state.entries, id))
      )
        throw Error("Invalid entry order.");
      if (action.entryIds.every((id, index) => id === state.entryOrder[index]))
        return state;
      revised = { ...current, entryOrder: [...action.entryIds] };
      break;
    }
    case "setSettings": {
      const settings = { ...state.settings, ...action.settings };
      if (
        !Number.isSafeInteger(settings.handSize) ||
        settings.handSize < 0 ||
        settings.handSize > maxHandSize
      )
        throw Error(
          "Hand size must be a whole number from 0 to " + maxHandSize + ".",
        );
      if (
        settings.handSize === state.settings.handSize &&
        settings.mode === state.settings.mode &&
        settings.storageTier === state.settings.storageTier &&
        settings.workUnits === state.settings.workUnits
      )
        return state;
      revised = { ...current, settings };
      break;
    }
    case "setReference": {
      if (
        action.comboIds.length !== action.reference.Combos.length ||
        new Set(action.comboIds).size !== action.comboIds.length ||
        action.comboIds.some((id) => !id.trim())
      )
        throw Error("Each combo needs a distinct ID.");
      revised = {
        ...current,
        reference: structuredClone(action.reference),
        comboIds: [...action.comboIds],
      };
      break;
    }
    case "saveModel":
      if (state.revision !== action.revision) return state;
      revised = { ...current, ...structuredClone(action.model) };
      break;
    case "setPins":
      revised = { ...current, pins: structuredClone(action.pins) };
      break;
  }
  return {
    ...revised,
    revision,
    nextId,
    undo: [...undo.slice(1 - historyLimit), current],
    redo: [],
    recovery,
  };
}

function findCopy(state: WorkspaceDraft, id: string): WorkspaceCopy {
  const copy = state.copies.find((copy) => copy.id === id);
  if (!copy) throw Error("Unknown physical copy.");
  return copy;
}

function activeMainCounts(state: WorkspaceDraft): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { entryId, section } of state.copies)
    if (section === "main" && state.entries[entryId].card.Active)
      counts.set(entryId, (counts.get(entryId) ?? 0) + 1);
  return counts;
}

export function openingCards(state: WorkspaceDraft): OpeningCard[] {
  const counts = new Map<string, number>();
  for (const [entryId, copies] of activeMainCounts(state)) {
    const { canonicalId } = state.entries[entryId];
    const id = canonicalId === null ? `manual:${entryId}` : String(canonicalId);
    counts.set(id, (counts.get(id) ?? 0) + copies);
  }
  return Array.from(counts, ([id, copies]) => ({ id, copies }));
}

export function toReferenceSession(state: WorkspaceDraft): ReferenceSession {
  const counts = new Map<string, number>();
  for (const { section, entryId } of state.copies)
    if (section === "main") counts.set(entryId, (counts.get(entryId) ?? 0) + 1);
  return {
    ...state.reference,
    SchemaVersion: 15,
    HandSize: state.settings.handSize,
    CalculationModel:
      state.settings.mode === "opening"
        ? "OpeningHand"
        : state.settings.mode === "exact"
          ? "Exact"
          : "Fast",
    FastExecutionStrategy:
      state.settings.mode === "fast" ? "FastOnly" : "Progressive",
    Cards: state.entryOrder.map((id) => {
      const { card } = state.entries[id];
      const Copies = counts.get(id) ?? 0;
      return { ...card, Copies, Active: card.Active && Copies > 0 };
    }),
  };
}

export function fromReferenceSession(
  session: ReferenceSessionInput,
  catalog: ReadonlyMap<number, CatalogCard>,
): Workspace {
  const {
    Cards,
    Combos,
    ComboGroups,
    CategoryColorIndices,
    HandSize,
    CalculationModel,
    FastExecutionStrategy,
    SchemaVersion,
    ...reference
  } = structuredClone(session);
  if (SchemaVersion !== 15)
    throw Error(
      "The reference session must be migrated before it can be opened.",
    );
  const state = emptyWorkspace({
    id: "reference-session",
    title: "Reference session",
  });
  const entries: Record<string, WorkspaceEntry> = Object.create(null);
  const copies: WorkspaceCopy[] = [];
  let nextId = state.nextId;
  for (const { Copies, ...card } of Cards) {
    if (!card.Id.trim() || Object.hasOwn(entries, card.Id))
      throw Error("Invalid or duplicate reference entry ID.");
    if (
      !Number.isSafeInteger(Copies) ||
      Copies < 0 ||
      copies.length + Copies > 262144
    )
      throw Error("Invalid reference copy count.");
    const passcode =
      card.ExternalCardId && card.ExternalCardId > 0
        ? card.ExternalCardId
        : null;
    const catalogCard = passcode === null ? undefined : catalog.get(passcode);
    entries[card.Id] = {
      canonicalId: catalogCard?.canonicalId ?? passcode,
      passcode,
      naturalSection: catalogCard?.naturalSection ?? null,
      referenceKey: catalogCard?.referenceKey ?? null,
      catalogued: Boolean(catalogCard),
      card,
    };
    for (let i = 0; i < Copies; i++)
      copies.push({
        id: `copy-${nextId++}`,
        passcode,
        entryId: card.Id,
        section: "main",
        inferredSection: "main",
      });
  }
  const comboIds = Combos.map(() => `combo-${nextId++}`);
  return {
    ...state,
    copies,
    entries,
    entryOrder: Cards.map(({ Id }) => Id),
    nextId,
    settings: {
      ...state.settings,
      handSize: HandSize,
      mode:
        CalculationModel === "OpeningHand"
          ? "opening"
          : CalculationModel === "Exact"
            ? "exact"
            : FastExecutionStrategy === "FastOnly"
              ? "fast"
              : "progressive",
    },
    reference: {
      ...reference,
      Combos,
      ComboGroups: ComboGroups ?? [],
      ...(CategoryColorIndices !== undefined && {
        CategoryColorIndices: CategoryColorIndices ?? {},
      }),
    },
    comboIds,
  };
}

export function missingRequirements(state: WorkspaceDraft) {
  const counts = activeMainCounts(state);
  return state.reference.Combos.flatMap((combo, index) => {
    if (combo.Active === false) return [];
    const requirements = [
      ...(combo.Cards ?? []),
      ...(combo.AlternativeGroups ?? []).flatMap(({ Alternatives }) =>
        Alternatives.flatMap((alternative) =>
          alternative.Kind === "Card" ? [alternative.Card] : [],
        ),
      ),
    ];
    return requirements.flatMap(({ CardId, MinCount }) => {
      const available = counts.get(CardId) ?? 0;
      return available < MinCount
        ? [
            {
              comboId: state.comboIds[index],
              entryId: CardId,
              minimum: MinCount,
              available,
            },
          ]
        : [];
    });
  });
}

export function workspaceWarnings(
  state: WorkspaceDraft,
  catalog?: ReadonlyMap<number, CatalogCard>,
): string[] {
  const deck: Record<DeckSection, number[]> = { main: [], extra: [], side: [] };
  const known = new Map<number, Card>();
  const warnings = new Set<string>();
  let manual = 0;
  for (const { entryId, section, passcode } of state.copies) {
    const entry = state.entries[entryId];
    const code = entry.canonicalId ?? maxPasscode + 1 + manual++;
    deck[section].push(code);
    const indexed = passcode === null ? undefined : catalog?.get(passcode);
    if (entry.catalogued || indexed || passcode === null)
      known.set(code, { id: code, name: entry.card.Name ?? String(code) });
    if (passcode !== null && catalog && !indexed && entry.catalogued)
      warnings.add(`Unknown card ID: ${passcode}.`);
    if (
      section !== "side" &&
      entry.naturalSection &&
      section !== entry.naturalSection
    )
      warnings.add(
        `Card ${passcode} belongs in the ${entry.naturalSection} section.`,
      );
    if (
      section === "main" &&
      entry.card.Active &&
      passcode !== null &&
      entry.referenceKey === null
    )
      warnings.add(
        `Reference metadata is unavailable for card ${passcode}; property and effect results may be incomplete.`,
      );
  }
  if (manual)
    warnings.add(
      `${manual} manual ${manual === 1 ? "copy has" : "copies have"} no passcode. YDK and YDKE exports omit manual entries.`,
    );
  return [
    ...new Set([
      ...validateImportedDeck(deck, [...known.values()]),
      ...warnings,
    ]),
  ];
}

export const defaultLabels = [
  "Engine",
  "Non-Engine",
  "Hand-Traps",
  "Tech",
  "Other",
  "Bricks",
];
const labelColors = [
  "#5de29b",
  "#69afff",
  "#ff737b",
  "#bf94ff",
  "#ffcb54",
  "#ff4e20",
  "#50e6ec",
  "#ff9c60",
  "#f48ec9",
];
export function labelsFor(w: Workspace) {
  const counts = activeMainCounts(w);
  return [
    ...new Set([
      ...defaultLabels,
      ...w.reference.Categories.filter(
        (c) => c.Source !== "Metadata" && !c.Rule,
      ).map((c) => c.Name),
    ]),
  ].map((name, i) => {
    const ids = new Set(
      w.entryOrder.filter((id) =>
        w.entries[id].card.Categories.some(
          (c) => c.Source !== "Metadata" && c.Name === name,
        ),
      ),
    );
    return {
      name,
      color: labelColors[i % labelColors.length],
      ids,
      count: [...ids].reduce((n, id) => n + (counts.get(id) ?? 0), 0),
    };
  });
}
