import { useState } from "react";
import type { Card } from "../generated/content";
import type { BoardState, Instance } from "../generated/replay";
import { cardVisibility, fieldZones, pileZones } from "./engine";
export function instanceName(i: Instance, cards: Card[]): string {
  const visibility = cardVisibility(i);
  if (visibility === "private") return "Private card";
  if (visibility === "concealed") return "Face-down card";
  return i.card_id == null
    ? "Unspecified non-engine"
    : (cards.find((c) => c.id === i.card_id)?.name ?? `Card ${i.card_id}`);
}
export function ReplayBoard({
  board,
  cards,
  onCard,
}: {
  board: BoardState;
  cards: Card[];
  onCard: (instance: string) => void;
}) {
  const [pile, setPile] = useState("player:hand");
  const [failed, setFailed] = useState<number[]>([]);
  const tile = (i: Instance) => {
    const name = instanceName(i, cards),
      visible = cardVisibility(i) === "visible";
    const card = visible ? cards.find((c) => c.id === i.card_id) : undefined;
    return (
      <button
        className={`replay-card ${i.position === "defense" ? "defense" : ""}`}
        key={i.id}
        aria-label={`Inspect ${name}`}
        onClick={() => card && onCard(i.id)}
      >
        {card?.art && !failed.includes(card.id) ? (
          <img
            src={card.art}
            alt={name}
            onError={() => setFailed((f) => [...f, card.id])}
          />
        ) : (
          <span className="replay-placeholder">{name}</span>
        )}
        <small>{name}</small>
        {i.position === "defense" && <small>Defense</small>}
        {(board.instances ?? []).some((m) => m.host === i.id) && (
          <small>
            {board.instances!.filter((m) => m.host === i.id).length} materials
          </small>
        )}
      </button>
    );
  };
  return (
    <div className="replay-table">
      <div className="replay-field" aria-label="Yu-Gi-Oh field">
        {fieldZones.map((zone) => (
          <section
            key={zone}
            className={`replay-zone ${zone.startsWith("opponent") ? "opponent" : ""} ${zone.startsWith("emz") ? "extra-monster" : ""}`}
            data-zone={zone}
            data-testid={
              zone.includes(":m") || zone.startsWith("emz")
                ? "monster-zone"
                : zone.includes(":s")
                  ? "spell-zone"
                  : "field-zone"
            }
          >
            <span className="zone-label">
              {zone
                .replace(":m", " · Monster ")
                .replace(":s", " · Spell/Trap ")
                .replace("emz:", "Extra Monster ")}
              {/:s[15]$/.test(zone) ? " / Pendulum" : ""}
            </span>
            {(board.instances ?? []).filter((i) => i.zone === zone).map(tile)}
          </section>
        ))}
      </div>
      <div className="replay-piles">
        {pileZones.map((zone) => (
          <button
            key={zone}
            aria-pressed={pile === zone}
            onClick={() => setPile(zone)}
          >
            {zone.replace(":", " · ")} (
            {board.instances?.filter((i) => i.zone === zone).length ?? 0})
            {zone.endsWith(":deck") ? " · partial" : ""}
          </button>
        ))}
      </div>
      <section aria-label="Player hand" className="replay-hand">
        <h4>Player hand</h4>
        {(board.instances ?? [])
          .filter((i) => i.zone === "player:hand")
          .map(tile)}
      </section>
      {pile !== "player:hand" && (
        <section className="replay-hand" aria-label="Pile viewer">
          <h4>{pile.replace(":", " · ")}</h4>
          {(board.instances ?? [])
            .filter((i) => i.zone === pile)
            .map((i) =>
              cardVisibility(i) === "private" ? (
                <span key={i.id}>{instanceName(i, cards)}</span>
              ) : (
                tile(i)
              ),
            )}
        </section>
      )}
      {(board.instances ?? []).some((i) => i.zone === "material") && (
        <details>
          <summary>Attached materials</summary>
          {board
            .instances!.filter((i) => i.zone === "material")
            .map((i) => (
              <div key={i.id}>
                {tile(i)} attached to{" "}
                {instanceName(
                  board.instances!.find((h) => h.id === i.host)!,
                  cards,
                )}
              </div>
            ))}
        </details>
      )}
    </div>
  );
}
