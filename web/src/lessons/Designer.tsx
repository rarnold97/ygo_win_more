import { useEffect, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  type Node as FlowNode,
  type Edge as FlowEdge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import ELK from "elkjs/lib/elk.bundled.js";
import type { Dataset, Deck } from "../generated/content";
import type { LessonDocument, Node } from "../generated/lesson";
import { parseDeck } from "../decks";
import { StudyCard } from "../StudyCard";
import { downloadFile } from "../diagram";
import { parseLesson } from "./document";
import {
  addBranch,
  changed,
  newId,
  newLesson,
  splitEdge,
  removeLeaf,
  duplicateLine,
  moveEdge,
  moveStepLater,
} from "./graph";
import "./studio.css";

const safeCatalogToken = (v: unknown, max: number): v is string =>
  typeof v === "string" &&
  v.length <= max &&
  /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(v);
export interface LessonCatalog {
  format: "ygolesson-catalog";
  version: 1;
  locale: string;
  revision: string;
  cards: Array<{
    passcode: number;
    name: string;
    text: string;
    availability: "installed" | "catalog-only" | "missing-script" | "unknown";
    effects?: Array<{ id: string; label: string }>;
  }>;
}
export interface DesignerSession {
  doc: LessonDocument;
  history: LessonDocument[];
  selected: string;
  variantId: string;
  catalogOverride: LessonCatalog | null;
}
export function Designer({
  dataset,
  catalog,
  initialDocument,
  session,
}: {
  dataset: Dataset;
  catalog: LessonCatalog;
  initialDocument?: LessonDocument;
  session?: React.MutableRefObject<DesignerSession | null>;
}) {
  const [doc, setDoc] = useState<LessonDocument>(() =>
    structuredClone(session?.current?.doc ?? initialDocument ?? newLesson()),
  );
  const [selected, setSelected] = useState(
    session?.current?.selected ?? doc.graph.nodes[0].id,
  );
  const [variantId, setVariantId] = useState(
    session?.current?.variantId ?? doc.graph.variants[0].id,
  );
  const activeSetup =
    doc.graph.variants.find((v) => v.id === variantId)?.setup ?? doc.setup;
  const [history, setHistory] = useState<LessonDocument[]>(
    () => session?.current?.history ?? [],
  );
  const [query, setQuery] = useState("");
  const [deckFilter, setDeckFilter] = useState("");
  const [settings, setSettings] = useState(false);
  const settingsTrigger = useRef<HTMLButtonElement>(null);
  const settingsDialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!settings) return;
    const dialog = settingsDialog.current;
    dialog?.querySelector<HTMLElement>("button, input, select")?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setSettings(false);
        settingsTrigger.current?.focus();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
        ),
      );
      if (!focusable.length) return;
      const first = focusable[0],
        last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [settings]);
  const [pendingCard, setPendingCard] = useState<number | null>(null);
  const [seatFilter, setSeatFilter] = useState<"all" | "player" | "opponent">(
    "all",
  );

  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [automaticError, setAutomaticError] = useState("");
  const [cardNotice, setCardNotice] = useState("");
  const cardRequest = useRef(0);
  const checkingRef = useRef(false);
  const currentDocument = useRef("");
  currentDocument.current = JSON.stringify(doc);
  const rejectedDocument = useRef("");
  const validationQueue = useRef<Promise<void>>(Promise.resolve());
  const inFlight = useRef<{ document: string; promise: Promise<void> } | null>(
    null,
  );
  const validate = (serialized: string): Promise<void> => {
    if (inFlight.current?.document === serialized)
      return inFlight.current.promise;
    const promise = validationQueue.current
      .catch(() => {})
      .then(async () => {
        if (currentDocument.current !== serialized)
          throw Error(
            "The lesson changed during validation. Check it again before exporting.",
          );
        let response: Response;
        try {
          response = await fetch("/api/practice/validate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: new TextEncoder().encode(serialized),
          });
        } catch {
          throw Error(
            "Engine validation is offline. Start the local server and try again.",
          );
        }
        if (currentDocument.current !== serialized)
          throw Error(
            "The lesson changed during validation. Check it again before exporting.",
          );
        if (response.status !== 200 && response.status !== 422)
          throw Error(
            `Engine validation unavailable (HTTP ${response.status}). Check the local server and try again.`,
          );
        let result: unknown;
        try {
          result = await response.json();
        } catch {
          throw Error(
            "Engine validation returned invalid JSON. Check the local server and try again.",
          );
        }
        if (currentDocument.current !== serialized)
          throw Error(
            "The lesson changed during validation. Check it again before exporting.",
          );
        if (
          response.status === 422 &&
          result &&
          typeof result === "object" &&
          "valid" in result &&
          result.valid === false &&
          "reason" in result &&
          typeof result.reason === "string"
        ) {
          if (
            doc.graph.nodes.every(
              (n) =>
                !n.unresolved &&
                n.action !== "other" &&
                (n.action === "select" || !!n.copy) &&
                ((n.action !== "summon" && n.action !== "activate") ||
                  !!n.effect),
            )
          ) {
            rejectedDocument.current = serialized;
          }
          throw Error(
            `Engine rejected this lesson: ${result.reason}. Correct the steps and check again.`,
          );
        }
        if (
          response.status !== 200 ||
          !result ||
          typeof result !== "object" ||
          Array.isArray(result) ||
          Object.keys(result).length !== 1 ||
          !("valid" in result) ||
          result.valid !== true
        )
          throw Error(
            "Engine validation returned an invalid response. Check the local server and try again.",
          );
      });
    validationQueue.current = promise;
    inFlight.current = { document: serialized, promise };
    void promise
      .finally(() => {
        if (inFlight.current?.promise === promise) inFlight.current = null;
      })
      .catch(() => {});
    return promise;
  };
  const [hintNotice, setHintNotice] = useState("");
  const [catalogOverride, setCatalog] = useState<LessonCatalog | null>(
    () => session?.current?.catalogOverride ?? null,
  );
  useEffect(() => {
    if (session)
      session.current = { doc, history, selected, variantId, catalogOverride };
  }, [session, doc, history, selected, variantId, catalogOverride]);
  const localCatalog = catalogOverride ?? catalog;
  const flow = useRef<{
    fit: () => void;
    center: (x: number, y: number) => void;
  } | null>(null);
  const fitImported = useRef(false);
  const [positions, setPositions] = useState<
    Record<string, { x: number; y: number }>
  >({});
  useEffect(() => {
    let cancelled = false;
    const elk = new ELK();
    void elk
      .layout({
        id: "root",
        layoutOptions: {
          "elk.algorithm": "layered",
          "elk.direction": "DOWN",
          "elk.spacing.nodeNode": "70",
          "elk.layered.spacing.nodeNodeBetweenLayers": "75",
        },
        children: doc.graph.nodes.map((n) => ({
          id: n.id,
          width: 220,
          height: 82,
        })),
        edges: doc.graph.edges.map((e) => ({
          id: e.id,
          sources: [e.source],
          targets: [e.target],
        })),
      })
      .then((g) => {
        if (!cancelled)
          setPositions(
            Object.fromEntries(
              (g.children ?? []).map((n) => [
                n.id,
                { x: n.x ?? 0, y: n.y ?? 0 },
              ]),
            ),
          );
      });
    return () => {
      cancelled = true;
    };
  }, [
    doc.graph.nodes.length,
    JSON.stringify(
      doc.graph.edges.map((e) => [e.id, e.source, e.target, e.order]),
    ),
  ]);
  useEffect(() => {
    if (
      fitImported.current &&
      Object.keys(positions).length === doc.graph.nodes.length
    ) {
      fitImported.current = false;
      requestAnimationFrame(() => {
        flow.current?.fit();
      });
    }
  }, [positions, doc.graph.nodes.length]);
  const node =
    doc.graph.nodes.find((n) => n.id === selected) ?? doc.graph.nodes[0];
  const edit = (fn: (draft: LessonDocument) => void) => {
    setHistory((h) => [...h, doc]);
    setDoc(
      changed(doc, fn, () =>
        setHintNotice(
          "Some recording hints were omitted to fit the draft export limit.",
        ),
      ),
    );
  };
  const update = (patch: Partial<Node>) =>
    edit((d) =>
      Object.assign(
        d.graph.nodes.find((n) => n.id === node.id)!,
        patch,
      ),
    );
  const applicable = (targetId: string) =>
    doc.graph.variants.filter((variant) => {
      const seen = new Set<string>(),
        pending = [variant.root];
      while (pending.length) {
        const current = pending.pop()!;
        if (seen.has(current)) continue;
        seen.add(current);
        pending.push(
          ...doc.graph.edges
            .filter(
              (e) => e.source === current && e.variants.includes(variant.id),
            )
            .map((e) => e.target),
        );
      }
      return seen.has(targetId);
    });
  const availableCopies = (targetId: string, seat?: "player" | "opponent") => {
    const variants = applicable(targetId);
    if (!variants.length) return [];
    const all = (variant: (typeof variants)[number]) => {
      const setup = variant.setup ?? doc.setup;
      return (
        seat ? ([seat] as const) : (["player", "opponent"] as const)
      ).flatMap((s) => [...setup[s].main, ...setup[s].extra]);
    };
    return all(variants[0]).filter((copy) =>
      variants.every((v) =>
        all(v).some((c) => c.id === copy.id && c.passcode === copy.passcode),
      ),
    );
  };
  const nodeVariants = applicable(node.id);
  const distinctBackings =
    nodeVariants.length === 0 ||
    (nodeVariants.length > 1 && nodeVariants.some((v) => v.setup != null));
  const ancestors = (targetId: string) => {
    const found = new Set<string>();
    for (const variant of applicable(targetId)) {
      const pending = [targetId],
        seen = new Set<string>();
      while (pending.length) {
        const current = pending.pop()!;
        if (seen.has(current)) continue;
        seen.add(current);
        for (const edge of doc.graph.edges.filter(
          (e) => e.target === current && e.variants.includes(variant.id),
        )) {
          found.add(edge.source);
          pending.push(edge.source);
        }
      }
    }
    found.delete(targetId);
    return doc.graph.nodes.filter((n) => found.has(n.id));
  };
  const choose = (passcode: number, target: Node = node) => {
    setPendingCard(passcode);
    const copies = availableCopies(target.id, target.actor).filter(
      (c) => c.passcode === passcode,
    );
    edit((d) =>
      Object.assign(
        d.graph.nodes.find((n) => n.id === target.id)!,
        {
          copy: copies.length === 1 ? copies[0].id : null,
          presentation: {
            ...(target.presentation ?? {}),
            selected_card_name:
              localCatalog.cards.find((c) => c.passcode === passcode)?.name ??
              String(passcode),
          },
          effect: null,
          unresolved: target.action === "select" ? null : "Select in MDPro3",
          catalog_locale: safeCatalogToken(localCatalog.locale, 32)
            ? localCatalog.locale
            : null,
          catalog_revision: safeCatalogToken(localCatalog.revision, 128)
            ? localCatalog.revision
            : null,
        },
      ),
    );
    setError(
      copies.length === 0
        ? applicable(target.id).length > 1
          ? "No matching copy exists in every variant for this shared step."
          : "Add this card to the acting seat’s deck to reference a copy."
        : copies.length > 1
          ? "Choose the exact deck copy in the inspector."
          : "",
    );
  };
  const checkCards = (
    main: number[],
    extra: number[],
  ): boolean | Promise<boolean> => {
    if (
      window.location.protocol !== "http:" ||
      window.location.hostname !== "127.0.0.1"
    ) {
      setCardNotice(
        "Card legality is unverified. Start the local server to check this draft.",
      );
      return true;
    }
    const snapshot = currentDocument.current,
      request = cardRequest.current;
    return (async () => {
      try {
        const response = await fetch("/api/practice/check-cards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ main, extra }),
        });
        if (response.status === 503) throw Error("unavailable");
        const result: unknown = await response.json();
        if (
          currentDocument.current !== snapshot ||
          cardRequest.current !== request
        )
          return false;
        if (
          (response.status === 400 || response.status === 422) &&
          result &&
          typeof result === "object" &&
          "cardsValid" in result &&
          result.cardsValid === false &&
          "reason" in result &&
          typeof result.reason === "string"
        ) {
          setError(`Deck rejected: ${result.reason}`);
          return false;
        }
        if (
          response.status !== 200 ||
          !result ||
          typeof result !== "object" ||
          !("cardsValid" in result) ||
          result.cardsValid !== true
        )
          throw Error("unavailable");
        setCardNotice("");
        return true;
      } catch {
        if (
          currentDocument.current !== snapshot ||
          cardRequest.current !== request
        )
          return false;
        setCardNotice(
          "Card legality is unverified. Start the local server to check this draft.",
        );
        return true;
      }
    })();
  };
  const setDeck = async (seat: "player" | "opponent", deck: Deck) => {
    const main = deck.main ?? [],
      extra = deck.extra ?? [];
    const all = [...main, ...extra];
    if (
      main.length > 60 ||
      extra.length > 15 ||
      all.some((id) => all.filter((x) => x === id).length > 3)
    ) {
      setError("Deck exceeds the section or three-copy limit.");
      return;
    }
    const oldCopies = [...doc.setup[seat].main, ...doc.setup[seat].extra];
    if (
      doc.graph.nodes.some(
        (n) => n.copy && oldCopies.some((c) => c.id === n.copy),
      )
    ) {
      setError(
        "This deck has copies referenced by steps. Remove those references before replacing it.",
      );
      return;
    }
    const snapshot = JSON.stringify(doc),
      request = ++cardRequest.current;
    const check = checkCards(main, extra);
    const accepted = typeof check === "boolean" ? check : await check;
    if (
      request !== cardRequest.current ||
      currentDocument.current !== snapshot
    ) {
      setError("The lesson changed while checking the deck. Try again.");
      return;
    }
    if (!accepted) return;
    edit((d) => {
      const convert = (ids: number[]) =>
        ids.map((passcode) => ({ id: newId("copy"), passcode }));
      d.setup[seat].main = convert(main);
      d.setup[seat].extra = convert(extra) as typeof d.setup.player.extra;
      d.setup[seat].opening = [];
    });
    setError("");
  };
  const readFile = async (
    file: File,
    kind: "lesson" | "catalog" | "player" | "opponent",
  ) => {
    try {
      if (file.size > 20_000_000) throw Error("File is too large");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (kind === "lesson") {
        const value = parseLesson(bytes);
        setHistory((h) => [...h, doc]);
        fitImported.current = true;
        setDoc(value);
        setSelected(value.graph.nodes[0].id);
        setVariantId(value.graph.variants[0].id);
      } else if (kind === "catalog") {
        const value = JSON.parse(
          new TextDecoder().decode(bytes),
        ) as LessonCatalog;
        if (
          value.format !== "ygolesson-catalog" ||
          value.version !== 1 ||
          !safeCatalogToken(value.locale, 32) ||
          !safeCatalogToken(value.revision, 128) ||
          !Array.isArray(value.cards) ||
          value.cards.length > 100000 ||
          value.cards.some(
            (c) =>
              !c ||
              !Number.isSafeInteger(c.passcode) ||
              c.passcode < 1 ||
              c.passcode > 4294967295 ||
              typeof c.name !== "string" ||
              c.name.length > 500 ||
              typeof c.text !== "string" ||
              c.text.length > 20000 ||
              ![
                "installed",
                "catalog-only",
                "missing-script",
                "unknown",
              ].includes(c.availability) ||
              (c.effects !== undefined &&
                (!Array.isArray(c.effects) ||
                  c.effects.length > 64 ||
                  c.effects.some(
                    (e) =>
                      !e ||
                      !safeCatalogToken(e.id, 128) ||
                      typeof e.label !== "string" ||
                      e.label.length > 500,
                  ))),
          )
        )
          throw Error("Invalid catalog");
        setCatalog(value);
      } else {
        await setDeck(kind, parseDeck(new TextDecoder().decode(bytes)));
        return;
      }
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read file");
    }
  };
  const localIssues: string[] = [];
  const reachability = new Map<string, typeof doc.graph.variants>();
  const outgoing = new Map<string, typeof doc.graph.edges>();
  for (const edge of doc.graph.edges)
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge]);
  for (const variant of doc.graph.variants) {
    const pending = [variant.root],
      seen = new Set<string>();
    while (pending.length) {
      const id = pending.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      reachability.set(id, [...(reachability.get(id) ?? []), variant]);
      for (const edge of outgoing.get(id) ?? [])
        if (edge.variants.includes(variant.id)) pending.push(edge.target);
    }
  }
  for (const step of doc.graph.nodes) {
    if (!step.copy) continue;
    const variants = reachability.get(step.id) ?? [];
    for (const variant of variants) {
      const setup = variant.setup ?? doc.setup;
      const owned = [...setup[step.actor].main, ...setup[step.actor].extra];
      const copy = owned.find((c) => c.id === step.copy);
      if (!copy) {
        localIssues.push(
          `Step ${step.id}: card copy is not in the ${step.actor} deck for variant ${variant.name}.`,
        );
        continue;
      }
      const entry = localCatalog.cards.find(
        (c) => c.passcode === copy.passcode,
      );
      if (
        entry &&
        (entry.availability === "missing-script" ||
          entry.availability === "catalog-only")
      )
        localIssues.push(
          `Step ${step.id}: ${entry.name} is not available to the local engine.`,
        );
      const knownCard = dataset.cards?.find((c) => c.id === copy.passcode);
      if (
        step.action === "summon" &&
        knownCard?.card_type &&
        /spell|trap/i.test(knownCard.card_type)
      )
        localIssues.push(
          `Step ${step.id}: ${knownCard.name} is not a monster and cannot be summoned.`,
        );
      if (
        step.action === "summon" &&
        step.effect &&
        !["normal", "special"].includes(step.effect)
      )
        localIssues.push(
          `Step ${step.id}: unsupported summon kind ${step.effect}.`,
        );
    }
  }
  const complete = doc.graph.nodes.every(
    (n) =>
      !n.unresolved &&
      n.action !== "other" &&
      (n.action === "select" || !!n.copy) &&
      ((n.action !== "summon" && n.action !== "activate") || !!n.effect),
  );
  useEffect(() => {
    const serialized = JSON.stringify(doc);
    setAutomaticError("");
    if (
      !complete ||
      localIssues.length ||
      window.location.protocol !== "http:" ||
      window.location.hostname !== "127.0.0.1"
    )
      return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void validate(serialized).catch((error: unknown) => {
        if (
          !cancelled &&
          currentDocument.current === serialized &&
          rejectedDocument.current === serialized
        )
          setAutomaticError(
            error instanceof Error
              ? error.message
              : "Engine rejected this lesson.",
          );
      });
    }, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [doc, complete, localIssues.join("\n")]);
  const checkAndExport = async () => {
    if (checkingRef.current) return;
    const serialized = JSON.stringify(doc);
    if (localIssues.length) {
      setError(localIssues[0]);
      return;
    }
    const bytes = new TextEncoder().encode(serialized);
    try {
      parseLesson(bytes);
      if (
        window.location.protocol !== "http:" ||
        window.location.hostname !== "127.0.0.1"
      )
        throw Error(
          "Engine validation requires the local http://127.0.0.1 server. Open the designer there and try again.",
        );
      checkingRef.current = true;
      setChecking(true);
      setError("");
      await validate(serialized);
      if (currentDocument.current !== serialized)
        throw Error(
          "The lesson changed during validation. Check it again before exporting.",
        );
      rejectedDocument.current = "";
      downloadFile(
        `${doc.title.replace(/[^a-z0-9_-]+/gi, "-") || "lesson"}.ygolesson`,
        bytes,
        "application/json",
      );
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Engine validation failed. Check the local server and try again.",
      );
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  };
  const exportDoc = () => {
    try {
      const copies = new Set(
        [
          ...doc.setup.player.main,
          ...doc.setup.player.extra,
          ...doc.setup.opponent.main,
          ...doc.setup.opponent.extra,
          ...doc.graph.variants.flatMap((v) =>
            v.setup
              ? [
                  ...v.setup.player.main,
                  ...v.setup.player.extra,
                  ...v.setup.opponent.main,
                  ...v.setup.opponent.extra,
                ]
              : [],
          ),
        ].map((copy) => copy.id),
      );
      for (const step of doc.graph.nodes)
        for (const id of [
          ...(step.choices ?? []),
          ...(step.targets ?? []),
          ...(step.costs ?? []),
          ...(step.materials ?? []),
        ])
          if (!copies.has(id))
            throw Error(
              `Step ${step.id} references an unknown deck copy: ${id}`,
            );
      const bytes = new TextEncoder().encode(JSON.stringify(doc));
      parseLesson(bytes);
      downloadFile(
        `${doc.title.replace(/[^a-z0-9_-]+/gi, "-") || "lesson"}.draft.ygolesson`,
        bytes,
        "application/json",
      );
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid lesson");
    }
  };
  const card = localCatalog.cards.find(
    (c) =>
      c.passcode ===
      [
        ...doc.setup.player.main,
        ...doc.setup.player.extra,
        ...doc.setup.opponent.main,
        ...doc.setup.opponent.extra,
        ...doc.graph.variants.flatMap((v) =>
          v.setup
            ? [
                ...v.setup.player.main,
                ...v.setup.player.extra,
                ...v.setup.opponent.main,
                ...v.setup.opponent.extra,
              ]
            : [],
        ),
      ].find((c) => c.id === node.copy)?.passcode,
  );
  const supportedEffects: Array<{ id: string; label: string }> = [];
  if (
    node.action === "activate" &&
    node.actor === "player" &&
    card?.passcode === 13597785
  )
    supportedEffects.push({ id: "search", label: "Search" });
  if (
    node.action === "activate" &&
    node.actor === "opponent" &&
    card &&
    [14558127, 94145021, 27204311].includes(card.passcode)
  )
    supportedEffects.push({ id: "hand effect", label: "Hand effect" });
  if (
    node.action === "activate" &&
    node.actor === "player" &&
    card?.passcode === 79606837
  )
    supportedEffects.push({
      id: "negate activation",
      label: "Negate activation",
    });
  const draftEffects = (card?.effects ?? []).filter(
    (effect) =>
      !supportedEffects.some((supported) => supported.id === effect.id),
  );
  return (
    <section className="lesson-studio">
      <nav className="studio-nav">
        <strong>◇ &nbsp; YGO Meta Tools</strong>
        <a href="#lesson-library">Lesson library</a>
        <span>Tree designer</span>
        <label className="studio-catalog-link">
          Local catalog
          <input
            type="file"
            accept=".json"
            onChange={(e) =>
              e.target.files?.[0] && void readFile(e.target.files[0], "catalog")
            }
          />
        </label>
      </nav>
      <header>
        <div>
          <small>LESSON STUDIO · DRAFT</small>
          <h1>{doc.title}</h1>
        </div>
        <button ref={settingsTrigger} onClick={() => setSettings(true)}>
          Lesson setup
        </button>
        <button
          onClick={() => {
            const previous = history.at(-1);
            if (previous) {
              setDoc(previous);
              setSelected(
                previous.graph.nodes.some((n) => n.id === selected)
                  ? selected
                  : previous.graph.nodes[0].id,
              );
              setVariantId(
                previous.graph.variants.some((v) => v.id === variantId)
                  ? variantId
                  : previous.graph.variants[0].id,
              );
              setHistory(history.slice(0, -1));
            }
          }}
          disabled={!history.length}
        >
          Undo
        </button>
        <label className="studio-button">
          Open lesson
          <input
            type="file"
            accept=".ygolesson,application/json"
            onChange={(e) =>
              e.target.files?.[0] && void readFile(e.target.files[0], "lesson")
            }
          />
        </label>
        <button
          className="gold"
          onClick={() => void checkAndExport()}
          disabled={checking}
        >
          {checking ? "Checking…" : "Check & export"}
        </button>
        <button onClick={exportDoc}>Export draft</button>
      </header>
      {error && <p role="alert">{error}</p>}
      {localIssues.map((issue) => (
        <p role="alert" key={issue}>
          {issue}
        </p>
      ))}
      {automaticError && <p role="alert">{automaticError}</p>}
      {hintNotice && <p role="status">{hintNotice}</p>}
      {cardNotice && <p role="status">{cardNotice}</p>}
      <p>
        Draft exports are unchecked work in progress. Use Check &amp; export for
        engine validation.
      </p>
      {settings && (
        <div className="studio-dialog-backdrop">
          <div
            className="studio-settings"
            ref={settingsDialog}
            role="dialog"
            aria-modal="true"
            aria-label="Lesson setup"
          >
            <div className="studio-dialog-title">
              <h2>Lesson setup</h2>
              <button
                onClick={() => {
                  setSettings(false);
                  settingsTrigger.current?.focus();
                }}
              >
                Done
              </button>
            </div>
            <label>
              Title
              <input
                value={doc.title}
                onChange={(e) =>
                  edit((d) => {
                    d.title = e.target.value;
                  })
                }
              />
            </label>
            <label>
              Objective
              <input
                value={doc.objective}
                onChange={(e) =>
                  edit((d) => {
                    d.objective = e.target.value;
                  })
                }
              />
            </label>
            <label>
              Rules
              <input
                value={doc.setup.rules}
                onChange={(e) =>
                  edit((d) => {
                    d.setup.rules = e.target.value;
                  })
                }
              />
            </label>
            {(["player", "opponent"] as const).map((seat) => (
              <div key={seat}>
                <label>
                  {seat} deck
                  <select
                    value=""
                    onChange={(e) => {
                      const deck = dataset.decks?.find(
                        (d) => d.id === e.target.value,
                      );
                      if (deck) void setDeck(seat, deck);
                    }}
                  >
                    <option value="">Select deck</option>
                    {dataset.decks?.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="studio-button">
                  Import {seat} YDK
                  <input
                    type="file"
                    accept=".ydk"
                    onChange={(e) =>
                      e.target.files?.[0] &&
                      void readFile(e.target.files[0], seat)
                    }
                  />
                </label>
                <label>
                  Life points
                  <input
                    type="number"
                    value={doc.setup[seat].lp}
                    onChange={(e) =>
                      edit((d) => {
                        d.setup[seat].lp = Number(e.target.value);
                      })
                    }
                  />
                </label>
                <fieldset>
                  <legend>Opening hand</legend>
                  {doc.setup[seat].main.map((copy, i) => (
                    <label key={copy.id} className="studio-check">
                      <input
                        type="checkbox"
                        checked={doc.setup[seat].opening.includes(copy.id)}
                        onChange={(e) =>
                          edit((d) => {
                            d.setup[seat].opening = e.target.checked
                              ? [...d.setup[seat].opening, copy.id]
                              : d.setup[seat].opening.filter(
                                  (id) => id !== copy.id,
                                );
                          })
                        }
                      />
                      {localCatalog.cards.find(
                        (c) => c.passcode === copy.passcode,
                      )?.name ?? copy.passcode}{" "}
                      · copy {i + 1}
                    </label>
                  ))}
                </fieldset>
              </div>
            ))}
            <label>
              First player
              <select
                value={doc.setup.first}
                onChange={(e) =>
                  edit((d) => {
                    d.setup.first = e.target.value as typeof d.setup.first;
                  })
                }
              >
                <option value="player">Player</option>
                <option value="opponent">Opponent</option>
              </select>
            </label>
            <label>
              Seed
              <input
                type="number"
                value={doc.setup.seed}
                onChange={(e) =>
                  edit((d) => {
                    d.setup.seed = Number(e.target.value);
                  })
                }
              />
            </label>
          </div>
        </div>
      )}
      <div className="studio-workspace">
        <aside>
          <h2>Cards &amp; effects</h2>
          <div className="studio-filters">
            {(["all", "player", "opponent"] as const).map((seat) => (
              <button
                key={seat}
                className={seatFilter === seat ? "active" : ""}
                onClick={() => setSeatFilter(seat)}
              >
                {seat === "all" ? "All cards" : seat}
              </button>
            ))}
          </div>
          <label>
            Search cards
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Name, passcode, effect or availability"
            />
          </label>
          <label className="studio-button">
            Load local catalog
            <input
              type="file"
              accept=".json"
              onChange={(e) =>
                e.target.files?.[0] &&
                void readFile(e.target.files[0], "catalog")
              }
            />
          </label>
          <label>
            Filter by deck
            <select
              value={deckFilter}
              onChange={(e) => setDeckFilter(e.target.value)}
            >
              <option value="">All decks</option>
              {dataset.decks?.map((deck) => (
                <option key={deck.id} value={deck.id}>
                  {deck.title}
                </option>
              ))}
            </select>
          </label>
          <div className="studio-cards">
            {localCatalog.cards
              .filter(
                (c) =>
                  !deckFilter ||
                  (dataset.decks?.find((d) => d.id === deckFilter)?.main ?? [])
                    .concat(
                      dataset.decks?.find((d) => d.id === deckFilter)?.extra ??
                        [],
                    )
                    .includes(c.passcode),
              )
              .filter(
                (c) =>
                  seatFilter === "all" ||
                  [
                    ...activeSetup[seatFilter].main,
                    ...activeSetup[seatFilter].extra,
                  ].some((copy) => copy.passcode === c.passcode),
              )
              .filter((c) =>
                `${c.name} ${c.passcode} ${c.text} ${c.availability} ${c.effects?.map((e) => e.label).join(" ")}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .slice(0, 100)
              .map((c) => (
                <button
                  key={c.passcode}
                  draggable
                  onDragStart={(e) =>
                    e.dataTransfer.setData("text/plain", String(c.passcode))
                  }
                  onClick={() => choose(c.passcode)}
                >
                  <span className="studio-thumb">
                    <StudyCard
                      card={
                        dataset.cards?.find((x) => x.id === c.passcode) ?? {
                          id: c.passcode,
                          name: c.name,
                        }
                      }
                      variant="tile"
                    />
                  </span>
                  <span className="studio-card-text">
                    {c.name}
                    <small>
                      {c.passcode} · {c.availability}
                    </small>
                  </span>
                  <span className="studio-plus">+</span>
                </button>
              ))}
          </div>
        </aside>
        <main>
          <h2>Lesson tree</h2>
          <p>
            Choose a step or add a branch. Drag a card onto a step, or select it
            in the palette.
          </p>
          <div className="studio-step-list" aria-label="Steps">
            {doc.graph.nodes.map((n, i) => (
              <button
                key={n.id}
                aria-label={`Select step ${n.id}`}
                onClick={() => {
                  setSelected(n.id);
                  setPendingCard(null);
                  const pos = positions[n.id];
                  if (pos) flow.current?.center(pos.x + 110, pos.y + 41);
                }}
              >
                {i + 1}. {n.note || n.unresolved || n.action}
              </button>
            ))}
          </div>
          <div
            className="studio-graph"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const element = (e.target as HTMLElement).closest("[data-id]");
              const target = doc.graph.nodes.find(
                (n) => n.id === element?.getAttribute("data-id"),
              );
              if (!target) return;
              e.preventDefault();
              setSelected(target.id);
              const passcode = Number(e.dataTransfer.getData("text/plain"));
              choose(passcode, target);
            }}
          >
            <ReactFlow
              onInit={(instance) => {
                flow.current = {
                  fit: () => {
                    void instance.fitView({
                      padding: 0.15,
                      duration: 200,
                      maxZoom: 1,
                    });
                  },
                  center: (x, y) => {
                    void instance.setCenter(x, y, { zoom: 1, duration: 200 });
                  },
                };
              }}
              nodes={doc.graph.nodes.map(
                (n) =>
                  ({
                    id: n.id,
                    position: positions[n.id] ?? { x: 0, y: 0 },
                    data: {
                      label: (
                        <>
                          {(() => {
                            const copy = [
                              ...doc.setup.player.main,
                              ...doc.setup.player.extra,
                              ...doc.setup.opponent.main,
                              ...doc.setup.opponent.extra,
                            ].find((c) => c.id === n.copy);
                            const data = dataset.cards?.find(
                              (c) => c.id === copy?.passcode,
                            );
                            return data ? (
                              <span className="studio-node-art">
                                <StudyCard card={data} variant="tile" />
                              </span>
                            ) : null;
                          })()}
                          <small>
                            {n.actor} · {n.action}
                          </small>
                          {localCatalog.cards.find(
                            (c) =>
                              c.passcode ===
                              [
                                ...doc.setup.player.main,
                                ...doc.setup.player.extra,
                                ...doc.setup.opponent.main,
                                ...doc.setup.opponent.extra,
                              ].find((copy) => copy.id === n.copy)?.passcode,
                          )?.name ||
                            (typeof n.presentation?.selected_card_name ===
                            "string"
                              ? n.presentation.selected_card_name
                              : "") ||
                            n.note ||
                            n.unresolved ||
                            n.id}
                        </>
                      ),
                    },
                    className: `${n.actor} ${n.id === node.id ? "selected" : ""}`,
                    ariaLabel: `Select step ${n.id}`,
                  }) satisfies FlowNode,
              )}
              edges={doc.graph.edges.map(
                (e) =>
                  ({
                    id: e.id,
                    source: e.source,
                    target: e.target,
                    label: e.label,
                    animated: false,
                  }) satisfies FlowEdge,
              )}
              onNodeClick={(_, n) => {
                setSelected(n.id);
                setPendingCard(null);
              }}
              nodesDraggable={false}
              nodesConnectable={false}
              fitView
              minZoom={0.1}
              maxZoom={1}
              fitViewOptions={{ maxZoom: 1 }}
            >
              <Background />
              <Controls />
            </ReactFlow>
          </div>
          <button
            onClick={() => {
              let id = "";
              edit((d) => {
                id = addBranch(d, node.id, variantId);
                setVariantId(
                  d.graph.edges.find((edge) => edge.target === id)!.variants[0],
                );
              });
              setSelected(id);
            }}
          >
            Add branch
          </button>
        </main>
        <aside>
          <h2>Step inspector</h2>
          {card && (
            <div className="studio-hero">
              <span className="studio-hero-art">
                <StudyCard
                  card={
                    dataset.cards?.find((c) => c.id === card.passcode) ?? {
                      id: card.passcode,
                      name: card.name,
                    }
                  }
                  variant="tile"
                />
              </span>
              <strong>{card.name}</strong>
              <small>{card.availability}</small>
            </div>
          )}
          {pendingCard !== null && (
            <button
              disabled={distinctBackings}
              title={
                distinctBackings
                  ? "This step uses distinct setups; add copies to each applicable setup first."
                  : undefined
              }
              onClick={async () => {
                const passcode = pendingCard;
                const applicableVariant = applicable(node.id)[0];
                const targetSetup = applicableVariant?.setup ?? doc.setup;
                const existing = targetSetup[node.actor].main.filter(
                  (c) => c.passcode === passcode,
                ).length;
                if (
                  existing >= 3 ||
                  targetSetup[node.actor].main.length >= 60
                ) {
                  setError("Deck copy limit reached.");
                  return;
                }
                const snapshot = JSON.stringify(doc),
                  request = ++cardRequest.current;
                const check = checkCards(
                  [
                    ...targetSetup[node.actor].main.map((c) => c.passcode),
                    passcode,
                  ],
                  targetSetup[node.actor].extra.map((c) => c.passcode),
                );
                const accepted =
                  typeof check === "boolean" ? check : await check;
                if (
                  request !== cardRequest.current ||
                  currentDocument.current !== snapshot
                ) {
                  setError(
                    "The lesson changed while checking the deck. Try again.",
                  );
                  return;
                }
                if (!accepted) return;
                const copy = { id: newId("copy"), passcode };
                edit((d) => {
                  const setup =
                    d.graph.variants.find((v) => v.id === applicableVariant?.id)
                      ?.setup ?? d.setup;
                  setup[node.actor].main.push(copy);
                  Object.assign(
                    d.graph.nodes.find((n) => n.id === node.id)!,
                    {
                      copy: copy.id,
                      effect: null,
                      unresolved:
                        node.action === "select" ? null : "Select in MDPro3",
                      catalog_locale: safeCatalogToken(localCatalog.locale, 32)
                        ? localCatalog.locale
                        : null,
                      catalog_revision: safeCatalogToken(
                        localCatalog.revision,
                        128,
                      )
                        ? localCatalog.revision
                        : null,
                    },
                  );
                });
                setError("");
              }}
            >
              Add{" "}
              {localCatalog.cards.find((c) => c.passcode === pendingCard)
                ?.name ?? pendingCard}{" "}
              to {node.actor} deck &amp; step
            </button>
          )}
          <label>
            Active variant
            <select
              value={variantId}
              onChange={(e) => {
                setVariantId(e.target.value);
                setPendingCard(null);
              }}
            >
              {doc.graph.variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Actor
            <select
              value={node.actor}
              onChange={(e) =>
                update({
                  actor: e.target.value as Node["actor"],
                  copy: null,
                  effect: null,
                  unresolved:
                    node.action === "select" ? null : "Select in MDPro3",
                })
              }
            >
              <option value="player">Player</option>
              <option value="opponent">Opponent</option>
            </select>
          </label>
          {pendingCard !== null && (
            <label>
              Exact deck copy
              <select
                value={node.copy ?? ""}
                onChange={(e) => {
                  update({ copy: e.target.value || null });
                  setError("");
                }}
              >
                <option value="">Choose a copy</option>
                {availableCopies(node.id, node.actor)
                  .filter((c) => c.passcode === pendingCard)
                  .map((c, i) => (
                    <option key={c.id} value={c.id}>
                      Copy {i + 1}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label>
            Action
            <select
              value={node.action}
              onChange={(e) =>
                update({
                  action: e.target.value as Node["action"],
                  effect: null,
                  unresolved:
                    e.target.value === "select" ? null : "Select in MDPro3",
                  placement: null,
                  position: null,
                })
              }
            >
              {[
                "activate",
                "summon",
                "set",
                "pass",
                "select",
                "phase",
                "other",
              ].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          {node.action === "summon" && (
            <label>
              Summon kind
              <select
                value={node.effect ?? ""}
                onChange={(e) =>
                  update({
                    effect: e.target.value || null,
                    unresolved: e.target.value ? null : "Select in MDPro3",
                    placement: e.target.value ? "any" : node.placement,
                    position: e.target.value ? "faceup_attack" : node.position,
                  })
                }
              >
                <option value="">Select in MDPro3</option>
                <option value="normal">Normal summon</option>
                <option value="special">Special summon</option>
              </select>
            </label>
          )}
          {node.action !== "summon" && (
            <label>
              Effect
              <select
                value={node.effect ?? ""}
                onChange={(e) =>
                  update({
                    effect:
                      supportedEffects.some(
                        (effect) => effect.id === e.target.value,
                      ) ||
                      draftEffects.some(
                        (effect) => effect.id === e.target.value,
                      )
                        ? e.target.value
                        : null,
                    unresolved: e.target.value ? null : "Select in MDPro3",
                  })
                }
              >
                <option value="">Select in MDPro3</option>
                {node.effect &&
                  !supportedEffects.some(
                    (effect) => effect.id === node.effect,
                  ) &&
                  !draftEffects.some((effect) => effect.id === node.effect) && (
                    <option value={node.effect}>
                      Unknown effect: {node.effect}
                    </option>
                  )}
                {supportedEffects.map((effect) => (
                  <option key={effect.id} value={effect.id}>
                    {effect.label}
                  </option>
                ))}
                {draftEffects.map((effect) => (
                  <option key={effect.id} value={effect.id}>
                    {effect.label} (unverified draft)
                  </option>
                ))}
              </select>
            </label>
          )}
          {(
            [
              "unresolved",
              "from_zone",
              "placement",
              "position",
              "note",
            ] as const
          ).map((field) => (
            <label key={field}>
              {field.replace("_", " ")}
              <input
                value={node[field] ?? ""}
                onChange={(e) => update({ [field]: e.target.value })}
              />
            </label>
          ))}
          <details>
            <summary>Advanced step details</summary>
            {(["targets", "costs", "materials", "choices"] as const).map(
              (field) => (
                <label key={field}>
                  {field}
                  <select
                    multiple
                    value={node[field] ?? []}
                    onChange={(e) =>
                      update({
                        [field]: Array.from(
                          e.target.selectedOptions,
                          (option) => option.value,
                        ),
                      })
                    }
                  >
                    {availableCopies(node.id).map((copy) => (
                      <option key={copy.id} value={copy.id}>
                        {localCatalog.cards.find(
                          (c) => c.passcode === copy.passcode,
                        )?.name ?? copy.passcode}{" "}
                        · {copy.id}
                      </option>
                    ))}
                  </select>
                </label>
              ),
            )}
            <div className="studio-actions">
              <button
                onClick={() => {
                  const incoming = doc.graph.edges.find(
                    (e) => e.target === node.id,
                  );
                  if (incoming) {
                    let id = "";
                    edit((d) => {
                      id = splitEdge(d, incoming.id);
                    });
                    setSelected(id);
                  } else
                    setError("Select a step with an incoming branch to split.");
                }}
              >
                Split incoming edge
              </button>
              <button
                onClick={() => {
                  try {
                    const next = changed(
                      doc,
                      (d) => removeLeaf(d, node.id),
                      () =>
                        setHintNotice(
                          "Some recording hints were omitted to fit the draft export limit.",
                        ),
                    );
                    setHistory((h) => [...h, doc]);
                    setDoc(next);
                    setSelected(next.graph.nodes[0].id);
                    setError("");
                  } catch (e) {
                    setError(
                      e instanceof Error ? e.message : "Cannot remove step",
                    );
                  }
                }}
              >
                Remove step
              </button>
              <button
                onClick={() => {
                  try {
                    const next = changed(
                      doc,
                      (d) => moveStepLater(d, node.id),
                      () =>
                        setHintNotice(
                          "Some recording hints were omitted to fit the draft export limit.",
                        ),
                    );
                    setHistory((h) => [...h, doc]);
                    setDoc(next);
                    setError("");
                  } catch (e) {
                    setError(
                      e instanceof Error ? e.message : "Cannot reorder step",
                    );
                  }
                }}
              >
                Move step later
              </button>
              <button
                onClick={() => {
                  let id = "";
                  edit((d) => {
                    id = duplicateLine(d, node.id, variantId);
                    setVariantId(
                      d.graph.edges.find((edge) => edge.target === id)!
                        .variants[0],
                    );
                  });
                  setSelected(id);
                }}
              >
                Duplicate line
              </button>
            </div>
            <label>
              Watch default
              <select
                value={
                  doc.graph.variants.find((v) => v.watch_default)?.id ?? ""
                }
                onChange={(e) =>
                  edit((d) => {
                    d.graph.variants.forEach((v) => {
                      v.watch_default = v.id === e.target.value;
                    });
                  })
                }
              >
                {doc.graph.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            {doc.graph.variants.map((variant) => (
              <label key={variant.id}>
                Variant name
                <input
                  value={variant.name}
                  onChange={(e) =>
                    edit((d) => {
                      d.graph.variants.find((v) => v.id === variant.id)!.name =
                        e.target.value;
                    })
                  }
                />
              </label>
            ))}
            {doc.graph.starts
              .filter((start) => start.node === node.id)
              .map((start) => (
                <fieldset key={start.id}>
                  <legend>Practice start</legend>
                  <label>
                    Practice start name
                    <input
                      value={start.name}
                      onChange={(e) =>
                        edit((d) => {
                          d.graph.starts.find((s) => s.id === start.id)!.name =
                            e.target.value;
                        })
                      }
                    />
                  </label>
                  <label>
                    Start variant
                    <select
                      value={start.variant}
                      onChange={(e) =>
                        edit((d) => {
                          d.graph.starts.find(
                            (s) => s.id === start.id,
                          )!.variant = e.target.value;
                        })
                      }
                    >
                      {doc.graph.variants
                        .filter(
                          (v) =>
                            v.root === node.id ||
                            doc.graph.edges.some(
                              (edge) =>
                                edge.target === node.id &&
                                edge.variants.includes(v.id),
                            ),
                        )
                        .map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <button
                    disabled={doc.graph.starts.length === 1}
                    onClick={() =>
                      edit((d) => {
                        d.graph.starts = d.graph.starts.filter(
                          (s) => s.id !== start.id,
                        ) as typeof d.graph.starts;
                      })
                    }
                  >
                    Remove practice start
                  </button>
                </fieldset>
              ))}
            <fieldset>
              <legend>Timing anchor</legend>
              {(
                [
                  "after",
                  "event",
                  "occurrence",
                  "turn",
                  "phase",
                  "chain",
                ] as const
              ).map((field) => (
                <label key={field}>
                  {field}
                  {field === "after" ? (
                    <select
                      value={node.timing?.after ?? ""}
                      onChange={(e) =>
                        update({
                          timing: {
                            ...(node.timing ?? {
                              event: "",
                              occurrence: 1,
                              turn: 1,
                              phase: "",
                              chain: 0,
                            }),
                            after: e.target.value || null,
                          },
                        })
                      }
                    >
                      <option value="">No predecessor</option>
                      {ancestors(node.id).map((previous) => (
                        <option key={previous.id} value={previous.id}>
                          {previous.note || previous.id}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      value={node.timing?.[field] ?? ""}
                      onChange={(e) => {
                        const timing = node.timing ?? {
                          event: "",
                          occurrence: 1,
                          turn: 1,
                          phase: "",
                          chain: 0,
                        };
                        update({
                          timing: {
                            ...timing,
                            [field]: ["occurrence", "turn", "chain"].includes(
                              field,
                            )
                              ? Number(e.target.value)
                              : e.target.value,
                          },
                        });
                      }}
                    />
                  )}
                </label>
              ))}
            </fieldset>
            <button
              onClick={() =>
                edit((d) => {
                  d.graph.starts.push({
                    id: newId("start"),
                    name: "Practice start",
                    node: node.id,
                    variant:
                      d.graph.edges.find((e) => e.target === node.id)
                        ?.variants[0] ??
                      d.graph.variants.find((v) => v.root === node.id)!.id,
                  });
                })
              }
            >
              Mark practice start
            </button>
            <button
              onClick={() =>
                edit((d) => {
                  d.graph.goals.push({
                    id: newId("goal"),
                    node: node.id,
                    caption: "Goal",
                    kind: "event",
                    value: "",
                  });
                })
              }
            >
              Add goal
            </button>
            {doc.graph.goals
              .filter((g) => g.node === node.id)
              .map((g) => (
                <fieldset key={g.id}>
                  <legend>Goal</legend>
                  <label>
                    Caption
                    <input
                      value={g.caption}
                      onChange={(e) =>
                        edit((d) => {
                          d.graph.goals.find((x) => x.id === g.id)!.caption =
                            e.target.value;
                        })
                      }
                    />
                  </label>
                  <label>
                    Kind
                    <select
                      value={g.kind}
                      onChange={(e) =>
                        edit((d) => {
                          d.graph.goals.find((x) => x.id === g.id)!.kind = e
                            .target.value as typeof g.kind;
                        })
                      }
                    >
                      <option value="event">Event</option>
                      <option value="card_in_zone">Card in zone</option>
                      <option value="life_points">Life points</option>
                    </select>
                  </label>
                  <label>
                    Value
                    {g.kind === "event" ? (
                      <select
                        value={g.value}
                        onChange={(e) =>
                          edit((d) => {
                            d.graph.goals.find((x) => x.id === g.id)!.value =
                              e.target.value;
                          })
                        }
                      >
                        <option value="">Select event</option>
                        {[
                          "summon",
                          "activate",
                          "resolve",
                          "negate",
                          "move",
                          "phase",
                          "other",
                        ].map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    ) : g.kind === "card_in_zone" ? (
                      <select
                        value={g.value}
                        onChange={(e) =>
                          edit((d) => {
                            d.graph.goals.find((x) => x.id === g.id)!.value =
                              e.target.value;
                          })
                        }
                      >
                        <option value="">Select card copy</option>
                        {availableCopies(node.id).map((c) => (
                          <option key={c.id} value={c.id}>
                            {localCatalog.cards.find(
                              (card) => card.passcode === c.passcode,
                            )?.name ?? c.passcode}{" "}
                            · {c.id}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="number"
                        min="0"
                        max="999999"
                        value={g.value}
                        onChange={(e) =>
                          edit((d) => {
                            d.graph.goals.find((x) => x.id === g.id)!.value =
                              e.target.value;
                          })
                        }
                      />
                    )}
                  </label>
                  {g.kind !== "event" && (
                    <label>
                      Goal seat
                      <select
                        value={g.seat ?? ""}
                        onChange={(e) =>
                          edit((d) => {
                            d.graph.goals.find((x) => x.id === g.id)!.seat = (e
                              .target.value || null) as typeof g.seat;
                          })
                        }
                      >
                        <option value="">Choose seat</option>
                        <option value="player">Player</option>
                        <option value="opponent">Opponent</option>
                      </select>
                    </label>
                  )}
                  {g.kind === "card_in_zone" && (
                    <label>
                      Goal zone
                      <select
                        value={g.zone ?? ""}
                        onChange={(e) =>
                          edit((d) => {
                            d.graph.goals.find((x) => x.id === g.id)!.zone = (e
                              .target.value || null) as typeof g.zone;
                          })
                        }
                      >
                        <option value="">Choose zone</option>
                        {[
                          "deck",
                          "extra",
                          "hand",
                          "monster",
                          "spell",
                          "graveyard",
                          "banished",
                        ].map((zone) => (
                          <option key={zone}>{zone}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </fieldset>
              ))}
            {doc.graph.edges
              .filter((e) => e.target === node.id)
              .map((edge) => (
                <fieldset key={edge.id}>
                  <legend>Branch</legend>
                  <button onClick={() => edit((d) => moveEdge(d, edge.id, -1))}>
                    Move branch earlier
                  </button>
                  <button onClick={() => edit((d) => moveEdge(d, edge.id, 1))}>
                    Move branch later
                  </button>
                  <label>
                    Label
                    <input
                      value={edge.label ?? ""}
                      onChange={(e) =>
                        edit((d) => {
                          d.graph.edges.find((x) => x.id === edge.id)!.label =
                            e.target.value;
                        })
                      }
                    />
                  </label>
                  <label>
                    Kind
                    <select
                      value={edge.kind}
                      onChange={(e) =>
                        edit((d) => {
                          d.graph.edges.find((x) => x.id === edge.id)!.kind = e
                            .target.value as typeof edge.kind;
                        })
                      }
                    >
                      <option value="continuation">Continuation</option>
                      <option value="player_alternative">
                        Player alternative
                      </option>
                      <option value="opponent">Opponent decision</option>
                    </select>
                  </label>
                </fieldset>
              ))}
          </details>
        </aside>
      </div>
    </section>
  );
}
