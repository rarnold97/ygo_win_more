import { useState, useEffect } from "react";
import type { Card } from "../generated/content";
import type {
  ReplayDefinition,
  ReplayAction,
  ReplayBundle,
  BoardState,
} from "../generated/replay";
import { ReplayBoard, instanceName } from "./ReplayBoard";
import {
  watchRoute,
  fieldZones,
  pileZones,
  bindAction,
  cardVisibility,
  isGraveyard,
} from "./engine";
import {
  startPractice,
  advancePractice,
  recommended,
  type PracticeCommand,
} from "./practice";
import { HandtrapControls } from "./HandtrapControls";
export function ReplayView({
  replay,
  cards,
  bundle,
}: {
  replay: ReplayDefinition;
  cards: Card[];
  bundle?: ReplayBundle;
}) {
  const [mode, setMode] = useState("Watch"),
    [cursor, setCursor] = useState(0),
    [playing, setPlaying] = useState(false),
    [route, setRoute] = useState<string[]>([]);
  const [opening, setOpening] = useState(replay.opening);
  const [session, setSession] = useState(() =>
    startPractice(replay, replay.opening),
  );
  const [selectedId, setSelected] = useState<string | null>(null),
    [error, setError] = useState(""),
    [instance, setInstance] = useState(""),
    [destination, setDestination] = useState("player:gy"),
    [position, setPosition] = useState<"faceup" | "attack" | "defense" | "set">(
      "faceup",
    ),
    [host, setHost] = useState("");
  const toGraveyard = isGraveyard(destination);
  const movePosition = toGraveyard ? "faceup" : position;
  const frames = watchRoute(replay, route),
    frame = frames[Math.min(cursor, frames.length - 1)];
  const board = mode === "Watch" ? frame.board : session.board;
  const allCards = [
    ...cards,
    ...(bundle?.catalogue ?? []).filter(
      (c) => !cards.some((k) => k.id === c.id),
    ),
  ];
  const selectedInstance = board.instances?.find((i) => i.id === selectedId);
  const selected =
    selectedInstance && cardVisibility(selectedInstance) === "visible"
      ? allCards.find((c) => c.id === selectedInstance.card_id)
      : undefined;
  const editable = (board.instances ?? []).filter(
    (i) =>
      cardVisibility(i) === "visible" ||
      (cardVisibility(i) === "concealed" &&
        i.position === "set" &&
        i.zone.startsWith("player:") &&
        i.owner !== "opponent"),
  );
  const practiceOptions = editable.map((card, index) => ({
    card,
    value: cardVisibility(card) === "visible" ? card.id : `concealed:${index}`,
  }));
  const hosts = editable.filter(
    (i) => fieldZones.includes(i.zone) && cardVisibility(i) === "visible",
  );
  const practiceOption = practiceOptions.find(
    ({ card }) => card.id === instance,
  );
  const practiceCard = practiceOption?.card;
  const stepLabel = (id: string) => {
    if (id === "start") return "Opening position";
    const labels = replay.edges
      .find((e) => e.target === id)
      ?.actions.filter((a) => a.kind !== "resolve")
      .map((a) => a.label)
      .join("; ");
    return labels ? `${id} · ${labels}` : id;
  };
  const anchorLabel = stepLabel(session.anchor.node);
  useEffect(() => {
    if (selectedId && !selected) setSelected(null);
  }, [selectedId, selected]);
  useEffect(() => {
    if (!playing || mode !== "Watch") return;
    if (cursor >= frames.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setCursor((c) => c + 1), 1200);
    return () => clearTimeout(timer);
  }, [playing, cursor, frames.length, mode]);
  const command = (c: PracticeCommand) => {
    try {
      const nextSession = advancePractice(session, c);
      if (
        c.kind === "choose" &&
        nextSession.history.length > session.history.length
      ) {
        // Choosing a match changes the anchor, not the board action history.
        nextSession.history = session.history;
        nextSession.anchor.historyLength = session.history.length;
      }
      setSession(nextSession);
      if (c.kind === "return" || c.kind === "undo") setInstance("");
      setError("");
    } catch (e) {
      setError(String(e));
    }
  };
  const perform = (a: ReplayAction) => {
    if (
      mode === "Play through handtraps" &&
      board.window === "after-add" &&
      a.kind !== "pass" &&
      !(
        a.kind === "activate" &&
        (a.manual || ["ash", "droll"].includes(a.effect?.kind ?? ""))
      )
    ) {
      setError(
        "Pass the response window or play a handtrap before continuing.",
      );
      return;
    }
    command({ kind: "action", action: a });
  };
  const next = recommended(session)[0];
  return (
    <section className="replay-workspace" aria-label="Interactive combo replay">
      <header>
        <h3>{replay.title}</h3>
        <p>{replay.coverage}</p>
      </header>
      <nav className="replay-controls" aria-label="Replay mode">
        {["Watch", "Practice", "Play through handtraps"].map((m) => (
          <button
            key={m}
            aria-pressed={mode === m}
            onClick={() => {
              setPlaying(false);
              setMode(m);
              setSelected(null);
              setError("");
            }}
          >
            {m}
          </button>
        ))}
      </nav>
      {mode === "Watch" ? (
        <div className="replay-controls">
          <button
            disabled={cursor === 0}
            onClick={() => {
              setPlaying(false);
              setCursor((c) => c - 1);
            }}
          >
            Previous action
          </button>
          <button onClick={() => setPlaying((p) => !p)}>
            {playing ? "Pause" : "Play"}
          </button>
          <button
            disabled={cursor >= frames.length - 1}
            onClick={() => {
              setPlaying(false);
              setCursor((c) => c + 1);
            }}
          >
            Next action
          </button>
          <button
            onClick={() => {
              setPlaying(false);
              setCursor(0);
              setRoute([]);
            }}
          >
            Restart
          </button>
          <label>
            Seek action{" "}
            <select
              aria-label="Seek action"
              value={cursor}
              onChange={(e) => {
                setPlaying(false);
                setCursor(Number(e.target.value));
              }}
            >
              {frames.map((f, i) => (
                <option key={i} value={i}>
                  {i}: {stepLabel(f.step)}
                  {f.step === "start" ? "" : ` — ${f.action}`}
                </option>
              ))}
            </select>
          </label>
          {frame.choices.map((id) => (
            <button key={id} onClick={() => setRoute((r) => [...r, id])}>
              Choose route: {id}
            </button>
          ))}
        </div>
      ) : (
        <div className="replay-controls">
          <button
            onClick={() => command({ kind: "undo" })}
            disabled={!session.history.length}
          >
            Undo move
          </button>
          <button onClick={() => command({ kind: "return" })}>
            Return to last matched step: {anchorLabel}
          </button>
          <button
            onClick={() => {
              setSession(startPractice(replay, opening));
              setSelected(null);
              setInstance("");
              setError("");
            }}
          >
            Restart practice
          </button>
          {next &&
            !board.chain?.length &&
            !(
              mode === "Play through handtraps" && board.window === "after-add"
            ) && (
              <button onClick={() => perform(next)}>
                Try next: {next.label}
              </button>
            )}
          {board.chain?.length ? (
            <button
              onClick={() =>
                perform({
                  id: next?.kind === "resolve" ? next.id : "resolve",
                  label: "Resolve chain link",
                  kind: "resolve",
                })
              }
            >
              {board.window === "resolving" ? "Resolve next link" : "Resolve"}
            </button>
          ) : board.window === "after-add" ? (
            <button
              onClick={() =>
                perform({
                  id: "pass",
                  label: "Pass response window",
                  kind: "pass",
                })
              }
            >
              Pass
            </button>
          ) : null}
          {session.candidates.map((id) => (
            <button
              key={id}
              onClick={() => command({ kind: "choose", node: id })}
            >
              Match {stepLabel(id)}
            </button>
          ))}
          <details>
            <summary>Hint</summary>
            <p>
              {next?.label ?? "No documented continuation from this position"}
            </p>
            <p>
              Match the required cards, resources and resolved effects—not just
              the pictured slots.
            </p>
          </details>
        </div>
      )}
      <p role="status">
        {mode === "Watch"
          ? frame.step === "start"
            ? frame.action
            : `${stepLabel(frame.step)} — ${frame.action}`
          : session.status.replace(
              /^(Back on line at |Returned to |At )[^·]+?(?= ·|$)/,
              (_, prefix: string) => `${prefix}${anchorLabel}`,
            )}
      </p>
      {error && <p role="alert">{error}</p>}
      {mode === "Play through handtraps" && bundle && (
        <HandtrapControls
          board={board}
          bundle={bundle}
          cards={allCards}
          perform={perform}
          onStart={(chosenOpening: BoardState) => {
            setOpening(chosenOpening);
            setSession(startPractice(replay, chosenOpening));
            setSelected(null);
            setInstance("");
            setError("");
          }}
          opening={replay.opening}
        />
      )}
      <div className="replay-columns">
        <ReplayBoard board={board} cards={allCards} onCard={setSelected} />
        <aside className="replay-inspector" aria-label="Effect viewer">
          <h4>{selected?.name ?? "Effect viewer"}</h4>
          <p>
            {selected?.text ??
              "Select a visible card to read its effect. Selection does not play it."}
          </p>
          <h4>Pending chain</h4>
          <ol>
            {board.chain?.map((l) => (
              <li key={l.id}>
                {l.label}
                {l.negated ? " — negated" : ""}
                {l.manual ? " — manual" : ""}
              </li>
            ))}
          </ol>
          <p>
            {board.window === "response"
              ? board.chain?.at(-1)?.kind === "search"
                ? "Search activated — before it resolves"
                : "Effect activated — before it resolves"
              : board.window === "after-add"
                ? "Card added — after resolution"
                : board.window === "resolving"
                  ? "Resolving chain — no new responses"
                  : ""}
          </p>
          <h4>Restrictions and resources</h4>
          <ul>
            {board.facts?.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </aside>
      </div>
      {mode !== "Watch" && (
        <details>
          <summary>Experiment / manual board actions</summary>
          <p>
            These edits do not certify a legal play or mark a search resolved.
          </p>
          <label>
            Card{" "}
            <select
              aria-label="Practice card"
              value={practiceOption?.value ?? ""}
              onChange={(e) =>
                setInstance(
                  practiceOptions.find(
                    (option) => option.value === e.target.value,
                  )?.card.id ?? "",
                )
              }
            >
              <option value="">Choose card</option>
              {practiceOptions.map(({ card, value }) => (
                <option key={card.id} value={value}>
                  {instanceName(card, allCards)} · {card.zone}
                </option>
              ))}
            </select>
          </label>
          <div>
            {practiceCard &&
              cardVisibility(practiceCard) === "visible" &&
              replay.edges
                .flatMap((e) => e.actions)
                .filter(
                  (a) =>
                    a.actor &&
                    replay.opening.instances?.find((i) => i.id === a.actor)
                      ?.card_id === practiceCard.card_id &&
                    a.kind !== "resolve",
                )
                .map((a) => (
                  <button
                    key={a.id}
                    onClick={() =>
                      perform(bindAction(replay, board, a, practiceCard.id))
                    }
                  >
                    Attempt: {a.label}
                  </button>
                ))}
          </div>
          <label>
            Destination{" "}
            <select
              aria-label="Destination"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
            >
              {[...fieldZones, ...pileZones, "material"].map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </label>
          <label>
            Position{" "}
            <select
              value={movePosition}
              disabled={toGraveyard}
              onChange={(e) => setPosition(e.target.value as typeof position)}
            >
              {["faceup", "attack", "defense", "set"].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          {destination === "material" && (
            <label>
              Attach to{" "}
              <select value={host} onChange={(e) => setHost(e.target.value)}>
                <option value="">Choose host</option>
                {hosts.map((i) => (
                  <option value={i.id} key={i.id}>
                    {instanceName(i, allCards)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            disabled={
              !practiceCard ||
              (destination === "material" && !hosts.some((i) => i.id === host))
            }
            onClick={() =>
              perform({
                id: "manual-move",
                label: "Manual move",
                kind: "move",
                moves: [
                  {
                    instance,
                    zone: destination,
                    position: movePosition,
                    host: destination === "material" ? host || null : null,
                  },
                ],
                manual: true,
              })
            }
          >
            Apply board edit
          </button>
        </details>
      )}
      <details>
        <summary>Move history</summary>
        <ol>
          {board.log?.map((line, i) => (
            <li key={i}>
              {line.startsWith("Manually resolved: ") ? (
                <>
                  <strong>Manually resolved</strong>
                  {line.slice("Manually resolved".length)}
                </>
              ) : (
                line
              )}
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
