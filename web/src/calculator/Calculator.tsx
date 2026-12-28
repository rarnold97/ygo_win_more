import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Deck, Guide } from "../generated/content";
import { parseDeck, serializeDeck } from "../decks";
import {
  loadCalculatorCatalog,
  loadCalculatorReference,
  type CatalogCard,
} from "./catalog";
import type { CardInfo } from "./protocol";
import {
  AmbiguousEntryError,
  deckSections,
  edit,
  fromDeck,
  groupGuideDecks,
  maxHandSize,
  missingRequirements,
  openingCards,
  labelsFor,
  defaultLabels,
  toDeck,
  workspaceWarnings,
  type Edit,
  type Workspace,
} from "./workspace";
import { useCalculation } from "./useCalculation";
import { DeckGrid, Face } from "./DeckGrid";
import { Rules } from "./Rules";
import { Sessions } from "./SessionControls";
import { Effects } from "./Effects";
import { Results, accuracy, percent } from "./Results";
import "./calculator.css";

type Library = { decks: Deck[]; guides: Guide[] };
type Assets = {
  catalog: ReadonlyMap<number, CatalogCard>;
  reference: ReadonlyMap<number, CardInfo>;
};
const blank = fromDeck(
  { title: "Untitled deck", main: [], extra: [], side: [] },
  new Map(),
);
const monsterTypes = ["Fusion", "Synchro", "Xyz", "Link", "Ritual", "Pendulum"];
const filters = ["type", "attribute", "race", "level"] as const;
type Panel = "Deck" | "Search" | "Odds" | "Rules" | "Effects" | "Results";

function confirmDiscard(editor: string | null, message = "") {
  if (editor)
    message =
      "Discard unsaved changes to " +
      editor +
      "?" +
      (message ? " " + message : "");
  return !message || window.confirm(message);
}

export default function Calculator(props: Library) {
  const dirtyRef = useRef<string>(null);
  const [assets, setAssets] = useState<Assets>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    Promise.all([
      loadCalculatorCatalog(signal),
      loadCalculatorReference(signal),
    ])
      .then(([index, reference]) => {
        if (!signal.aborted)
          setAssets({
            catalog: new Map(
              Object.values(index.cards).map((card) => [card.passcode, card]),
            ),
            reference: new Map(reference.cards.map((info) => [info.id, info])),
          });
      })
      .catch((error) => {
        if (!signal.aborted) setError(String(error));
      });
    return () => controller.abort();
  }, [attempt]);
  return (
    <main className="calculator" id="main-content">
      <div className="calc-brand">
        <a
          href="#library"
          aria-label="Back to library"
          onClick={(event) => {
            if (!confirmDiscard(dirtyRef.current)) event.preventDefault();
          }}
        >
          ← Playbook library
        </a>
        <span className="eyebrow">Playbook library / Deck tools</span>
      </div>
      {assets ? (
        <Workbench {...props} {...assets} dirtyRef={dirtyRef} />
      ) : error ? (
        <p role="alert">
          {error} <button onClick={() => setAttempt(attempt + 1)}>Retry</button>
        </p>
      ) : (
        <p role="status">Loading local card catalogue…</p>
      )}
    </main>
  );
}

function Workbench({
  decks,
  guides,
  catalog,
  reference,
  dirtyRef,
}: Library & Assets & { dirtyRef: RefObject<string | null> }) {
  const [draft, setDraft] = useState<Workspace | null>(null);
  const [sessionBusy, setSessionBusy] = useState(true);
  const [browsing, setBrowsing] = useState(true);
  const [painting, paint] = useState(defaultLabels[0]);
  const [labeling, setLabeling] = useState(false);
  const [removing, setRemoving] = useState(false);
  useEffect(() => {
    if (!labeling) return;
    const finish = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.querySelector("dialog[open]")
      ) {
        event.preventDefault();
        setLabeling(false);
      }
    };
    window.addEventListener("keydown", finish);
    return () => window.removeEventListener("keydown", finish);
  }, [labeling]);
  const [filter, setFilter] = useState("");
  const [pasted, setPasted] = useState("");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [monsterType, setMonsterType] = useState("");
  const [criteria, setCriteria] = useState({
    type: "",
    attribute: "",
    race: "",
    level: "",
  });
  const [limit, setLimit] = useState(30);
  const [panel, setPanel] = useState<Panel>("Deck");
  const [selectedId, select] = useState("");
  const [preview, setPreview] = useState<CatalogCard>();
  const dialog = useRef<HTMLDialogElement>(null);
  const [zoom, setZoom] = useState(true);
  function toggleZoom(card?: CatalogCard) {
    setZoom(!zoom);
    if (preview) dialog.current?.close();
    else if (!zoom && card) setPreview(card);
  }
  function middleZoom(event: React.MouseEvent, card: CatalogCard) {
    if (event.button !== 1) return;
    event.preventDefault();
    toggleZoom(card);
  }
  const selected = draft?.copies.find((c) => c.id === selectedId);
  const identity = selected
    ? (draft!.entries[selected.entryId].canonicalId ??
      "manual:" + selected.entryId)
    : null;
  const calculation = useCalculation(
    draft ?? blank,
    identity,
    draft ? reference : undefined,
  );
  const workspace = calculation.workspace;
  const labels = labelsFor(workspace);
  const brush = labels.find((l) => l.name === painting) ?? labels[0];
  function tag(name: string, entryId?: string) {
    const category = { Name: name, Source: "User" as const };
    const entries = { ...workspace.entries };
    if (entryId) {
      const entry = entries[entryId];
      const before = entry.card.Categories;
      const keep = before.filter(
        (c) => c.Source === "Metadata" || c.Name !== name,
      );
      const assigned = before.length !== keep.length;
      if (removing ? !assigned : assigned) return;
      entries[entryId] = {
        ...entry,
        card: {
          ...entry.card,
          Categories: removing ? keep : [...before, category],
        },
      };
    }
    const ref = workspace.reference;
    const Categories = ref.Categories.some((c) => c.Name === name)
      ? ref.Categories
      : [...ref.Categories, category];
    const { copies, entryOrder, comboIds } = workspace;
    dispatch({
      type: "saveModel",
      revision: workspace.revision,
      model: {
        entries,
        copies,
        entryOrder,
        comboIds,
        reference: { ...ref, Categories },
      },
    });
  }
  const { status, opening, message } = calculation;
  const extended =
    panel === "Rules" || panel === "Effects" || panel === "Results";
  const editor = { workspace, dispatch, calculation, dirtyRef };
  const total = calculation.advanced.find((row) => row.kind === "total");
  const { handSize } = workspace.settings;
  const rows = new Map(opening.map((row) => [row.id, row]));
  const active = openingCards(workspace);
  const size = active.reduce((sum, c) => sum + c.copies, 0);
  const selectedCard = active.find((c) => c.id === String(identity));
  const current =
    selected?.passcode != null ? catalog.get(selected.passcode) : undefined;
  const warnings = workspaceWarnings(workspace, catalog);
  const missing = missingRequirements(workspace);
  const options = useMemo(() => {
    const cards = [...catalog.values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    return {
      cards,
      filters: filters.map((key) => ({
        key,
        values: [
          ...new Set(
            cards.flatMap((c) => (c[key] == null ? [] : [String(c[key])])),
          ),
        ].sort((a, b) =>
          key === "level" ? Number(a) - Number(b) : a.localeCompare(b),
        ),
      })),
    };
  }, [catalog]);
  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return options.cards.filter(
      (c) =>
        (c.name.toLowerCase().includes(needle) ||
          String(c.passcode).includes(needle)) &&
        (!monsterType || c.type?.split(" ").includes(monsterType)) &&
        filters.every(
          (key) => !criteria[key] || criteria[key] === String(c[key]),
        ),
    );
  }, [options, query, criteria, monsterType]);
  function dispatch(action: Edit) {
    try {
      const next = edit(workspace, action);
      if (next === workspace) return;
      if (
        action.type !== "saveModel" &&
        action.type !== "replace" &&
        action.type !== "recover" &&
        !confirmDiscard(dirtyRef.current)
      )
        return;
      setError("");
      setDraft(next);
      if (action.type === "add") select(next.copies.at(-1)!.id);
      if (action.type === "remove" && action.copyId === selectedId)
        select(
          next.copies.find(
            (c) =>
              c.entryId === selected?.entryId &&
              c.section === selected?.section,
          )?.id ?? "",
        );
      if (action.type === "recover") select("");
    } catch (reason) {
      if (
        reason instanceof AmbiguousEntryError &&
        (action.type === "add" || action.type === "correct")
      ) {
        const ids = reason.entryIds;
        const choice = window.prompt(
          "Choose an entry by number.\n" +
            ids
              .map(
                (id, i) =>
                  i +
                  1 +
                  ". " +
                  workspace.entries[id].card.Name +
                  " (" +
                  id +
                  ")",
              )
              .join("\n"),
        );
        if (choice === null) return;
        const entryId = ids[Number(choice) - 1];
        if (entryId) return dispatch({ ...action, entryId });
      }
      setError(String(reason));
    }
  }
  function openWorkspace(next: Workspace) {
    if (
      draft &&
      !confirmDiscard(
        dirtyRef.current,
        "Replace the current deck and its rules, effects and comparisons? You can recover the last saved version.",
      )
    )
      return;
    if (draft) dispatch({ type: "replace", workspace: next });
    else setDraft(next);
    setError("");
    setLabeling(false);
    paint(defaultLabels[0]);
    setPasted("");
    setFilter("");
    setQuery("");
    select("");
    setPanel("Deck");
    setBrowsing(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function importDeck(text: string) {
    try {
      const deck = parseDeck(text);
      if (!deckSections.some((section) => deck[section]?.length))
        throw Error("No cards found. Paste a YDK or YDKE deck.");
      openWorkspace(fromDeck(deck, catalog));
    } catch (reason) {
      setError(String(reason));
    }
  }
  async function readFile(file?: File) {
    if (!file) return;
    if (file.size > 1048576) {
      setError("Deck input exceeds 1 MiB.");
      return;
    }
    try {
      setPasted(await file.text());
      setError("");
    } catch (reason) {
      setError(String(reason));
    }
  }
  useEffect(() => {
    if (preview) dialog.current?.showModal();
  }, [preview]);
  const groups = groupGuideDecks(decks, guides)
    .map((group) => ({
      ...group,
      decks: group.decks.filter(({ deck, variantTitles }) =>
        [group.title, deck.title, ...variantTitles]
          .join(" ")
          .toLowerCase()
          .includes(filter.trim().toLowerCase()),
      ),
    }))
    .filter((g) => g.decks.length);
  return (
    <>
      <header className={browsing ? "calc-intro" : "calc-toolbar"}>
        <div>
          <h1>Hypergeometric Calculator</h1>
          {browsing ? (
            <p>
              Choose a list, change a ratio and see how often you open each
              card.
            </p>
          ) : (
            <h2>{workspace.deck.title}</h2>
          )}
        </div>
        <div className="calc-actions">
          <Sessions
            workspace={draft ? workspace : null}
            catalog={catalog}
            busy={sessionBusy}
            setBusy={setSessionBusy}
            onOpen={openWorkspace}
          />
          {browsing ? (
            draft && (
              <button
                onClick={() => {
                  setBrowsing(false);
                  setError("");
                }}
              >
                Return to deck
              </button>
            )
          ) : (
            <>
              <button
                onClick={() => {
                  if (!confirmDiscard(dirtyRef.current)) return;
                  setLabeling(false);
                  setBrowsing(true);
                  setError("");
                }}
              >
                Open deck
              </button>
              {(["ydk", "ydke"] as const).map((format) => (
                <button
                  key={format}
                  onClick={() => {
                    const omitted = workspace.copies.filter(
                      (copy) => copy.passcode === null,
                    ).length;
                    if (
                      omitted &&
                      !window.confirm(
                        format.toUpperCase() +
                          " will omit " +
                          omitted +
                          (omitted === 1
                            ? " manual copy without a passcode."
                            : " manual copies without passcodes.") +
                          " Download a workspace from Sessions to keep all copies. Continue with this export?",
                      )
                    )
                      return;
                    const link = document.createElement("a");
                    link.href = URL.createObjectURL(
                      new Blob([serializeDeck(toDeck(workspace), format)], {
                        type: "text/plain",
                      }),
                    );
                    link.download = "deck." + format;
                    link.click();
                    URL.revokeObjectURL(link.href);
                  }}
                >
                  Export {format.toUpperCase()}
                </button>
              ))}
              {workspace.recovery && (
                <button
                  onClick={() => {
                    if (
                      confirmDiscard(
                        dirtyRef.current,
                        "Recover your previous draft and keep this one for recovery?",
                      )
                    )
                      dispatch({ type: "recover" });
                  }}
                >
                  Recover previous
                </button>
              )}
            </>
          )}
        </div>
      </header>
      {browsing ? (
        <div className="calc-browser">
          <aside className="calc-import calc-box">
            <h2>Your own deck</h2>
            <button
              className="primary"
              disabled={sessionBusy}
              onClick={() => openWorkspace(blank)}
            >
              New deck
            </button>
            <label
              className="calc-drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void readFile(e.dataTransfer.files[0]);
              }}
            >
              <span aria-hidden="true">↑</span> Choose or drop a YDK file
              <input
                type="file"
                accept=".ydk,.ydke,.txt"
                onChange={(e) => {
                  void readFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            <textarea
              aria-label="Paste YDK or YDKE"
              placeholder="Paste YDK or YDKE"
              rows={5}
              value={pasted}
              onChange={(e) => {
                setPasted(e.target.value);
                setError("");
              }}
            />
            {error && (
              <p className="calc-warning" role="alert">
                {error}
              </p>
            )}
            <button
              disabled={sessionBusy || !pasted.trim()}
              onClick={() => importDeck(pasted)}
            >
              Import deck
            </button>
            <small>Deck edits and calculations stay in this browser.</small>
          </aside>
          <section className="calc-library">
            <div className="calc-library-head">
              <h2>
                Guide decks{" "}
                <span>{groups.reduce((n, g) => n + g.decks.length, 0)}</span>
              </h2>
              <input
                type="search"
                aria-label="Search guide decks"
                placeholder="Search decks or variants"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
            {groups.map(({ title, id, decks }) => (
              <section key={id ?? "other"}>
                <div className="calc-group">
                  <h3>{title}</h3>
                  <small>Main / Extra / Side</small>
                </div>
                {decks.map(({ deck, variantTitles }, i) => {
                  const card = catalog.get(deck.main?.[0] ?? -1);
                  return (
                    <button
                      className="calc-list"
                      key={deck.id ?? i}
                      data-deck-id={deck.id}
                      disabled={sessionBusy}
                      onClick={() => openWorkspace(fromDeck(deck, catalog))}
                    >
                      <Face name={card?.name ?? "?"} card={card} />
                      <span>
                        <strong>{deck.title}</strong>
                        <small>{variantTitles.join(" · ")}</small>
                      </span>
                      <span>
                        {deckSections
                          .map((s) => deck[s]?.length ?? 0)
                          .join(" / ")}
                      </span>
                      <span aria-hidden="true">↗</span>
                    </button>
                  );
                })}
              </section>
            ))}
            {!groups.length && <p>No matching decks.</p>}
          </section>
        </div>
      ) : (
        <>
          <div className="calc-strip">
            <div className="calc-tabs">
              {(
                [
                  "Deck",
                  "Search",
                  "Odds",
                  "Rules",
                  "Effects",
                  "Results",
                ] as const
              ).map((tab) => (
                <button
                  key={tab}
                  data-tab={tab}
                  aria-pressed={panel === tab}
                  onClick={() => {
                    if (tab !== panel && !confirmDiscard(dirtyRef.current))
                      return;
                    if (tab !== "Deck") setLabeling(false);
                    setPanel(tab);
                    document.querySelector(".calc-strip")?.scrollIntoView({
                      block: "nearest",
                      behavior: "instant",
                    });
                  }}
                >
                  {tab}
                  {tab === "Deck"
                    ? " " +
                      deckSections
                        .map(
                          (s) =>
                            workspace.copies.filter((c) => c.section === s)
                              .length,
                        )
                        .join("/")
                    : tab === "Odds" && selectedCard
                      ? " " + percent(rows.get(selectedCard.id))
                      : ""}
                </button>
              ))}
            </div>
            <div className="calc-actions">
              {total && (
                <span className="calc-any">
                  {status === "preliminary"
                    ? "Preliminary · "
                    : calculation.completion &&
                        calculation.completion !== "Success"
                      ? "Incomplete · "
                      : ""}
                  Any combo {percent(total)}
                  {total.accuracy !== "Exact" && " · " + accuracy(total, true)}
                </span>
              )}
              <button
                disabled={!workspace.undo.length}
                onClick={() => dispatch({ type: "undo" })}
              >
                Undo
              </button>
              <button
                disabled={!workspace.redo.length}
                onClick={() => dispatch({ type: "redo" })}
              >
                Redo
              </button>
            </div>
          </div>
          {error && (
            <p role="alert" className="calc-warning">
              {error}
            </p>
          )}
          {missing.map(({ comboId, entryId, minimum, available }, index) => (
            <p className="calc-warning" key={index}>
              {comboId} requires {minimum} ×{" "}
              {workspace.entries[entryId]?.card.Name ?? entryId}. {available}{" "}
              active in Main.
            </p>
          ))}
          <div
            className="calc-work"
            data-panel={panel}
            data-expanded={extended}
          >
            {extended && (
              <section className="calc-expanded calc-box">
                <h2>{panel}</h2>
                {panel === "Rules" && (
                  <Rules key={workspace.revision} {...editor} />
                )}
                {panel === "Effects" && (
                  <Effects key={workspace.revision} {...editor} />
                )}
                {panel === "Results" && <Results {...editor} />}
              </section>
            )}
            <aside className="calc-search calc-box">
              <h2>Card search</h2>
              <input
                type="search"
                aria-label="Search cards"
                placeholder="Name or passcode"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setLimit(30);
                }}
              />
              <div className="calc-filters">
                <select
                  className="calc-monster-type"
                  aria-label="Monster type"
                  value={monsterType}
                  onChange={(e) => {
                    setMonsterType(e.target.value);
                    setLimit(30);
                  }}
                >
                  <option value="">Monster type</option>
                  {monsterTypes.map((label) => (
                    <option key={label} value={label === "Xyz" ? "XYZ" : label}>
                      {label}
                    </option>
                  ))}
                </select>
                {options.filters.map(({ key, values }) => (
                  <select
                    aria-label={key}
                    key={key}
                    value={criteria[key]}
                    onChange={(e) => {
                      setCriteria({ ...criteria, [key]: e.target.value });
                      setLimit(30);
                    }}
                  >
                    <option value="">
                      {key[0].toUpperCase() + key.slice(1)}
                    </option>
                    {values.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                ))}
              </div>
              {current && (
                <button
                  className="calc-preview"
                  onClick={() => setPreview(current)}
                  onMouseDown={(e) => middleZoom(e, current)}
                >
                  <Face card={current} name={current.name} />
                  <span>
                    <strong>{current.name}</strong>
                    <small>{current.type}</small>Enlarge ↗
                  </span>
                </button>
              )}
              <small>{results.length.toLocaleString()} matches</small>
              <div className="calc-matches">
                {results.slice(0, limit).map((card) => (
                  <div className="calc-match" key={card.passcode}>
                    <button
                      onClick={() => setPreview(card)}
                      onMouseDown={(e) => middleZoom(e, card)}
                      aria-label={"Preview " + card.name}
                    >
                      <Face card={card} name={card.name} />
                    </button>
                    <button
                      aria-label={
                        "Add " +
                        card.name +
                        " to " +
                        (card.naturalSection ?? "deck")
                      }
                      onClick={() =>
                        dispatch({ type: "add", passcode: card.passcode, card })
                      }
                    >
                      <strong>{card.name}</strong>
                      <small>
                        {card.type} · {card.passcode}
                      </small>
                    </button>
                    <button
                      aria-label={"Add " + card.name + " to Side"}
                      onClick={() =>
                        dispatch({
                          type: "add",
                          passcode: card.passcode,
                          card,
                          section: "side",
                        })
                      }
                    >
                      + Side
                    </button>
                  </div>
                ))}
                {limit < results.length && (
                  <button onClick={() => setLimit(limit + 30)}>
                    Show more
                  </button>
                )}
              </div>
            </aside>
            <section className="calc-board">
              <div className="tags" data-labeling={labeling}>
                <div className="tagline">
                  <h3>Card labels</h3>
                  {labeling ? (
                    <button
                      className="label-action"
                      aria-label="Done labeling"
                      aria-keyshortcuts="Escape"
                      onClick={() => setLabeling(false)}
                    >
                      Done labeling <kbd aria-hidden="true">Esc</kbd>
                    </button>
                  ) : (
                    <button
                      className="label-action"
                      onClick={() => {
                        setRemoving(false);
                        setLabeling(true);
                      }}
                    >
                      Modify labels
                    </button>
                  )}
                </div>
                <div className="tagrow">
                  {labels.map((l) => (
                    <button
                      key={l.name}
                      style={{ "--tag": l.color } as React.CSSProperties}
                      aria-pressed={brush.name === l.name}
                      onClick={() => paint(l.name)}
                    >
                      <i />
                      {l.name} <b>{l.count}</b>
                    </button>
                  ))}
                  {labeling && (
                    <button
                      onClick={() => {
                        const name = prompt("New label name")?.trim();
                        if (!name) return;
                        if (
                          labels.some(
                            (l) => l.name.toLowerCase() === name.toLowerCase(),
                          ) ||
                          workspace.reference.Categories.some(
                            (c) => c.Name === name,
                          )
                        )
                          return alert("This label already exists.");
                        tag(name);
                        paint(name);
                        setRemoving(false);
                      }}
                    >
                      + New label
                    </button>
                  )}
                </div>
                {labeling && (
                  <div className="tagline">
                    <div className="label-switch">
                      <button
                        aria-pressed={!removing}
                        onClick={() => setRemoving(false)}
                      >
                        Apply
                      </button>
                      <button
                        aria-pressed={removing}
                        onClick={() => setRemoving(true)}
                      >
                        Remove
                      </button>
                    </div>
                    <span role="status">
                      Click a card to {removing ? "remove" : "apply"}{" "}
                      <strong style={{ color: brush.color }}>
                        {brush.name}
                      </strong>{" "}
                      {removing ? "from" : "to"} all its copies.
                    </span>
                  </div>
                )}
              </div>
              <DeckGrid
                labels={labels}
                brush={labeling ? brush.name : undefined}
                onTag={labeling ? (id) => tag(brush.name, id) : undefined}
                {...{ workspace, catalog, selected, select, dispatch }}
                preview={setPreview}
                zoom={zoom}
                toggleZoom={toggleZoom}
              />
              <details
                className={warnings.length > 1 ? "calc-warning" : "calc-hint"}
                open={warnings.length > 1}
              >
                <summary>
                  Deck checks{" "}
                  {warnings.length > 1 &&
                    "· " + (warnings.length - 1) + " warnings"}
                </summary>
                {warnings.map((warning) => (
                  <p key={warning}>{warning}</p>
                ))}
              </details>
            </section>
            <aside className="calc-odds calc-box" aria-label="Opening odds">
              <h2>Opening odds</h2>
              <p className="calc-hint">
                Draw from {size} active Main cards, before effects.
              </p>
              <div className="calc-actions">
                {[5, 6].map((n) => (
                  <button
                    key={n}
                    aria-pressed={handSize === n}
                    onClick={() =>
                      dispatch({
                        type: "setSettings",
                        settings: { handSize: n },
                      })
                    }
                  >
                    {n === 5 ? "5 cards" : "6 with draw"}
                  </button>
                ))}
                <input
                  aria-label="Custom hand size"
                  type="number"
                  min={1}
                  max={maxHandSize}
                  value={handSize || ""}
                  onChange={(e) =>
                    dispatch({
                      type: "setSettings",
                      settings: { handSize: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div className="calc-status" role="status">
                {message && (
                  <p
                    className={
                      status === "error" || calculation.warning
                        ? "calc-warning"
                        : "calc-hint"
                    }
                  >
                    {message}
                  </p>
                )}
                {status === "error" || status === "cancelled" ? (
                  <button onClick={calculation.retry}>Retry</button>
                ) : (
                  status !== "blocked" &&
                  status !== "complete" && (
                    <>
                      {status === "preliminary"
                        ? "Refining preliminary odds…"
                        : "Calculating…"}{" "}
                      <button onClick={calculation.cancel}>Cancel</button>
                    </>
                  )
                )}
              </div>
              {labels.some((label) => label.count > 0) && (
                <div className="tagstats">
                  <h3>Label odds</h3>
                  <small>Active Main · labels can overlap</small>
                  {labels
                    .filter((l) => l.count > 0)
                    .map((l) => (
                      <details
                        key={l.name}
                        style={{ "--tag": l.color } as React.CSSProperties}
                      >
                        <summary>
                          <div className="tagline">
                            <i />
                            <strong>{l.name}</strong>
                            <span>
                              {l.count} / {size} ·{" "}
                              {size ? ((100 * l.count) / size).toFixed(1) : 0}%
                            </span>
                          </div>
                          <div className="tagthresholds">
                            {[1, 2, 3].map((k) => (
                              <div key={k}>
                                <small>{k}+</small>
                                <b>
                                  {handSize < 1 || handSize > size
                                    ? "—"
                                    : k > Math.min(l.count, handSize)
                                      ? "0%"
                                      : percent(
                                          rows.get(
                                            "tag:" + l.count + ":min:" + k,
                                          ),
                                        )}
                                </b>
                              </div>
                            ))}
                          </div>
                        </summary>
                        <table>
                          <thead>
                            <tr>
                              <th>Copies</th>
                              <th>Exactly</th>
                            </tr>
                          </thead>
                          <tbody>
                            {Array.from(
                              {
                                length:
                                  Math.max(0, Math.min(handSize, l.count)) + 1,
                              },
                              (_, k) => (
                                <tr key={k}>
                                  <td>{k}</td>
                                  <td>
                                    {!l.count &&
                                    size >= handSize &&
                                    handSize > 0
                                      ? "100%"
                                      : percent(
                                          rows.get(
                                            "tag:" + l.count + ":eq:" + k,
                                          ),
                                        )}
                                  </td>
                                </tr>
                              ),
                            )}
                          </tbody>
                        </table>
                      </details>
                    ))}
                </div>
              )}
              {selectedCard && rows.has("exact:0") && (
                <div className="calc-dist">
                  <strong>
                    {workspace.entries[selected!.entryId].card.Name}
                  </strong>
                  <table>
                    <thead>
                      <tr>
                        <th>Draw</th>
                        <th>Exactly</th>
                        <th>At least</th>
                        <th>At most</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from(
                        { length: Math.min(handSize, selectedCard.copies) + 1 },
                        (_, i) => (
                          <tr key={i}>
                            <th>{i}</th>
                            {["exact", "atLeast", "atMost"].map((k) => (
                              <td key={k}>{percent(rows.get(k + ":" + i))}</td>
                            ))}
                          </tr>
                        ),
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="calc-odds-head">
                <span>Card / copies</span>
                <span>At least 1</span>
              </div>
              {active.map(({ id, copies }) => {
                const copy = workspace.copies.find(
                  (c) =>
                    c.section === "main" &&
                    workspace.entries[c.entryId].card.Active &&
                    String(
                      workspace.entries[c.entryId].canonicalId ??
                        "manual:" + c.entryId,
                    ) === id,
                )!;
                const row = rows.get(id);
                return (
                  <button
                    className="calc-odds-row"
                    key={id}
                    aria-pressed={selectedCard?.id === id}
                    onClick={() => select(copy.id)}
                    title={
                      row ? row.numerator + " / " + row.denominator : undefined
                    }
                  >
                    <span>
                      {workspace.entries[copy.entryId].card.Name}{" "}
                      <small>×{copies}</small>
                    </span>
                    <strong>{percent(row)}</strong>
                  </button>
                );
              })}
            </aside>
          </div>
          {preview && (
            <dialog
              className="calc-modal"
              aria-label={preview.name}
              ref={dialog}
              onClose={() => setPreview(undefined)}
              onMouseDown={(e) => middleZoom(e, preview)}
              onClick={(e) => {
                if (e.target === e.currentTarget) dialog.current?.close();
              }}
            >
              <div className="calc-card-detail">
                <button
                  className="calc-close"
                  onClick={() => dialog.current?.close()}
                >
                  Close
                </button>
                <Face card={preview} name={preview.name} />
                <section>
                  <small>#{String(preview.passcode).padStart(8, "0")}</small>
                  <h2>{preview.name}</h2>
                  <dl>
                    {[
                      ["Type", preview.type],
                      ["Attribute", preview.attribute],
                      [
                        preview.type?.includes("Monster") ? "Race" : "Property",
                        preview.race,
                      ],
                      [
                        preview.type?.includes("Link")
                          ? "Link"
                          : preview.type?.includes("XYZ")
                            ? "Rank"
                            : "Level",
                        preview.type?.includes("Monster")
                          ? preview.level
                          : null,
                      ],
                      ["ATK", preview.atk],
                      ["DEF", preview.def],
                    ].map(
                      ([label, value]) =>
                        value != null && (
                          <div key={label}>
                            <dt>{label}</dt>
                            <dd>
                              {typeof value === "number" && value < 0
                                ? "?"
                                : value}
                            </dd>
                          </div>
                        ),
                    )}
                  </dl>
                  <h3>Card text</h3>
                  <p>{preview.text || "No card text available."}</p>
                  <button aria-pressed={zoom} onClick={() => toggleZoom()}>
                    Card zoom · {zoom ? "On" : "Off"}
                  </button>
                  <span className="calc-hint"> Middle-click to toggle</span>
                </section>
              </div>
            </dialog>
          )}
        </>
      )}
    </>
  );
}
