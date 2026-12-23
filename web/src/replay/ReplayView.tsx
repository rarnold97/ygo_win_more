import { useEffect, useState } from "react";
import type { Card } from "../generated/content";
import type { ReplayBundle, ReplayDefinition } from "../generated/replay";
import { ReplayBoard } from "./ReplayBoard";
import { cardVisibility, watchRoute } from "./engine";

export function ReplayView({
  replay,
  cards,
  bundle,
}: {
  replay: ReplayDefinition;
  cards: Card[];
  bundle?: ReplayBundle;
}) {
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [route, setRoute] = useState<string[]>([]);
  const [selectedId, setSelected] = useState<string | null>(null);
  const frames = watchRoute(replay, route);
  const frame = frames[Math.min(cursor, frames.length - 1)];
  const board = frame.board;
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
  const stepLabel = (id: string) => {
    if (id === "start") return "Opening position";
    const labels = replay.edges
      .find((e) => e.target === id)
      ?.actions.filter((a) => a.kind !== "resolve")
      .map((a) => a.label)
      .join("; ");
    return labels ? `${id} · ${labels}` : id;
  };
  useEffect(() => {
    if (selectedId && !selected) setSelected(null);
  }, [selectedId, selected]);
  useEffect(() => {
    if (!playing) return;
    if (cursor >= frames.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setCursor((c) => c + 1), 1200);
    return () => clearTimeout(timer);
  }, [playing, cursor, frames.length]);
  return (
    <section className="replay-workspace" aria-label="Interactive combo replay">
      <header>
        <h3>{replay.title}</h3>
        <p>{replay.coverage}</p>
      </header>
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
      <p role="status">
        {frame.step === "start"
          ? frame.action
          : `${stepLabel(frame.step)} — ${frame.action}`}
      </p>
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
