import { useState } from "react";
import type {
  ReplayBundle,
  BoardState,
  ReplayAction,
  Change,
} from "../generated/replay";
import {
  eligibility,
  fieldZones,
  pileZones,
  cardVisibility,
  hasResponseWindow,
} from "./engine";
import { instanceName } from "./ReplayBoard";
import type { Card } from "../generated/content";
import { validateHand } from "./hand";
export function HandtrapControls({
  board,
  opening,
  bundle,
  cards = bundle.catalogue ?? [],
  perform,
  onStart,
}: {
  board: BoardState;
  opening: BoardState;
  bundle: ReplayBundle;
  cards?: Card[];
  perform: (action: ReplayAction) => void;
  onStart: (board: BoardState) => void;
}) {
  const [hand, setHand] = useState<number[]>([]),
    [query, setQuery] = useState(""),
    [responseBoard, setResponseBoard] = useState<BoardState | null>(null),
    [chosen, setChosen] = useState(""),
    [error, setError] = useState("");
  const [costs, setCosts] = useState<Change[]>([]),
    [timing, setTiming] = useState("resolution");
  const [edits, setEdits] = useState<Change[]>([]),
    [editCard, setEditCard] = useState(""),
    [zone, setZone] = useState("opponent:gy"),
    [note, setNote] = useState(""),
    [restriction, setRestriction] = useState(""),
    [cancelTarget, setCancelTarget] = useState("");
  const catalogue = bundle.catalogue ?? [];
  const usage = bundle.usage?.banlist === bundle.banlist ? bundle.usage : null;
  const ordered = catalogue
    .filter(
      (c) =>
        (c.limit ?? 3) > 0 &&
        c.name.toLowerCase().includes(query.toLowerCase()),
    )
    .sort(
      (a, b) =>
        (usage?.counts.find((c) => c.id === b.id)?.either ?? 0) -
          (usage?.counts.find((c) => c.id === a.id)?.either ?? 0) ||
        a.name.localeCompare(b.name),
    );
  const remaining =
    board.instances?.filter(
      (i) => i.owner === "opponent" && i.zone === "opponent:hand",
    ) ?? [];
  const instance = remaining.find((i) => i.id === chosen),
    card = catalogue.find((c) => c.id === instance?.card_id);
  const kind =
    card?.name === "Ash Blossom & Joyous Spring"
      ? "ash"
      : card?.name === "Droll & Lock Bird"
        ? "droll"
        : "manual";
  const check = eligibility(board, kind);
  const responseWindow = hasResponseWindow(board);
  const open = responseBoard === board;
  const editable = (board.instances ?? []).filter(
    (i) => i.id === instance?.id || cardVisibility(i) === "visible",
  );
  const nameOf = (id: string) => {
    if (id === instance?.id && card) return card.name;
    const i = editable.find((i) => i.id === id);
    return i ? instanceName(i, cards) : "Unavailable card";
  };
  const canMove = (id: string) => editable.some((i) => i.id === id);
  return (
    <section className="handtrap-controls">
      <details>
        <summary>Choose opponent opening hand ({hand.length}/5)</summary>
        <p>
          TCG Advanced · banlist {bundle.banlist}. Up to five cards, subject to
          current copy limits.
        </p>
        <input
          aria-label="Search handtrap catalogue"
          placeholder="Search all legal handtraps"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <p>
          {usage
            ? `Usage snapshot ${usage.retrieved.slice(0, 10)} · ${usage.missing_side} lists with unreported sideboards.`
            : "No qualifying usage snapshot for this banlist; alphabetical catalogue."}
        </p>
        <div className="catalogue-list">
          {ordered.map((c) => {
            const count = usage?.counts.find((k) => k.id === c.id);
            return (
              <button
                key={c.id}
                disabled={!!validateHand([...hand, c.id], catalogue)}
                onClick={() => setHand((h) => [...h, c.id])}
              >
                {c.name} · limit {c.limit ?? 3}
                {count && usage
                  ? ` · Reported in ${count.either} of ${usage.sample_size} recent topping TCG lists · Main ${count.main} / Side ${count.side}`
                  : ""}
              </button>
            );
          })}
        </div>
        <ol>
          {hand.map((id, i) => (
            <li key={i}>
              {catalogue.find((c) => c.id === id)?.name}{" "}
              <button
                onClick={() => setHand((h) => h.filter((_, j) => i !== j))}
              >
                Remove copy {i + 1}
              </button>
            </li>
          ))}
        </ol>
        <button
          onClick={() => {
            const problem = validateHand(hand, catalogue);
            if (problem) {
              setError(problem);
              return;
            }
            const next = structuredClone(opening);
            next.instances = [
              ...(next.instances ?? []).filter(
                (i) => i.owner !== "opponent" || i.zone !== "opponent:hand",
              ),
              ...hand.map((id, i) => ({
                id: `opponent-hand-${i}`,
                card_id: id,
                owner: "opponent" as const,
                zone: "opponent:hand",
                known: false,
              })),
            ];
            onStart(next);
            setResponseBoard(null);
          }}
        >
          Start with chosen hand
        </button>
      </details>
      <button
        disabled={!responseWindow || !remaining.length}
        onClick={() => {
          setResponseBoard(board);
          setChosen("");
          setEdits([]);
          setCosts([]);
          setTiming("resolution");
          setNote("");
          setRestriction("");
          setCancelTarget("");
        }}
      >
        Opponent plays handtrap
      </button>
      {open && responseWindow && (
        <section aria-label="Choose handtrap response">
          <label>
            Handtrap{" "}
            <select
              aria-label="Handtrap to play"
              value={chosen}
              onChange={(e) => {
                setChosen(e.target.value);
                setEditCard("");
                setCosts([]);
                setEdits([]);
                setNote("");
                setRestriction("");
                setCancelTarget("");
                setTiming("resolution");
              }}
            >
              <option value="">Choose remaining handtrap</option>
              {remaining.map((i) => {
                const c = catalogue.find((c) => c.id === i.card_id);
                const k =
                  c?.name === "Ash Blossom & Joyous Spring"
                    ? "ash"
                    : c?.name === "Droll & Lock Bird"
                      ? "droll"
                      : "manual";
                const e = eligibility(board, k);
                return (
                  <option
                    key={i.id}
                    value={i.id}
                    disabled={e.kind === "blocked"}
                  >
                    {c?.name ?? "Unknown card"}
                    {e.reason ? " · " + e.reason : ""}
                  </option>
                );
              })}
            </select>
          </label>
          {card && (
            <>
              <h4>{card.name}</h4>
              <p>{card.text}</p>
              <p>{check.reason}</p>
              {kind === "manual" && (
                <>
                  <p>
                    Resolve manually — not engine-verified. Declare costs,
                    targets, moves and restrictions. Nothing is automatically
                    discarded.
                  </p>
                  <label>
                    Card to move{" "}
                    <select
                      aria-label="Card to move"
                      value={editCard}
                      onChange={(e) => setEditCard(e.target.value)}
                    >
                      <option value="">Choose card</option>
                      {editable.map((i) => (
                        <option key={i.id} value={i.id}>
                          {nameOf(i.id)} · {i.zone}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Move to{" "}
                    <select
                      aria-label="Move to"
                      value={zone}
                      onChange={(e) => setZone(e.target.value)}
                    >
                      {[...fieldZones, ...pileZones].map((z) => (
                        <option key={z}>{z}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Move timing{" "}
                    <select
                      aria-label="Move timing"
                      value={timing}
                      onChange={(e) => setTiming(e.target.value)}
                    >
                      <option value="cost">Cost at activation</option>
                      <option value="resolution">Outcome at resolution</option>
                    </select>
                  </label>
                  <ul>
                    {costs.map((e, i) => (
                      <li key={i}>
                        Cost: {nameOf(e.instance)} → {e.zone}{" "}
                        <button
                          onClick={() =>
                            setCosts((xs) => xs.filter((_, j) => i !== j))
                          }
                        >
                          Remove cost
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button
                    disabled={!canMove(editCard)}
                    onClick={() =>
                      timing === "cost"
                        ? setCosts((e) => [...e, { instance: editCard, zone }])
                        : setEdits((e) => [...e, { instance: editCard, zone }])
                    }
                  >
                    Add declared move
                  </button>
                  <ul>
                    {edits.map((e, i) => (
                      <li key={i}>
                        {nameOf(e.instance)} → {e.zone}{" "}
                        <button
                          onClick={() =>
                            setEdits((xs) => xs.filter((_, j) => i !== j))
                          }
                        >
                          Remove move
                        </button>
                      </li>
                    ))}
                  </ul>
                  <label>
                    Costs, targets and outcome{" "}
                    <textarea
                      aria-label="Costs, targets and outcome"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </label>
                  <label>
                    Lingering restriction / resolved-effect fact{" "}
                    <input
                      value={restriction}
                      onChange={(e) => setRestriction(e.target.value)}
                      placeholder="User-declared; not verified"
                    />
                  </label>
                  <label>
                    Negate pending effect (manual ruling){" "}
                    <select
                      value={cancelTarget}
                      onChange={(e) => setCancelTarget(e.target.value)}
                    >
                      <option value="">None</option>
                      {board.chain?.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              <button
                disabled={
                  check.kind === "blocked" ||
                  (kind === "manual" &&
                    (!note.trim() ||
                      [...costs, ...edits].some(
                        (move) => !canMove(move.instance),
                      ) ||
                      (!!cancelTarget &&
                        !board.chain?.some(
                          (link) => link.id === cancelTarget,
                        ))))
                }
                onClick={() => {
                  if (!instance) return;
                  perform({
                    id: `response:${instance.id}`,
                    label:
                      kind === "manual"
                        ? `${card.name} — ${note}`
                        : `Opponent activates ${card.name}`,
                    kind: "activate",
                    manual: kind === "manual",
                    costs:
                      kind === "manual"
                        ? costs
                        : [{ instance: instance.id, zone: "opponent:gy" }],
                    effect: {
                      id:
                        kind === "ash"
                          ? "ash"
                          : kind === "droll"
                            ? "droll"
                            : `manual:${instance.id}:${board.log?.length}`,
                      label: card.name + (note ? " — " + note : ""),
                      kind: kind === "manual" ? "manual" : kind,
                      target:
                        kind === "ash"
                          ? board.chain?.at(-1)?.id
                          : cancelTarget || null,
                      moves: kind === "manual" ? edits : [],
                      facts: restriction ? [restriction] : [],
                      manual: kind === "manual",
                    },
                  });
                  setResponseBoard(null);
                }}
              >
                {kind === "manual" ? "Confirm manual response" : "Add to chain"}
              </button>
            </>
          )}
          <button onClick={() => setResponseBoard(null)}>Cancel</button>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
