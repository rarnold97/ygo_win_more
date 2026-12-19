import { useState } from "react";
import type { Card } from "./generated/content";
export function CardTile({
  card,
  onCard,
  small = false,
}: {
  card: Card;
  onCard?: (card: Card) => void;
  small?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      className={`card-tile ${small ? "small" : ""} ${card.art && !failed ? "has-art" : ""}`}
      onClick={() => onCard?.(card)}
      title={card.name}
      aria-label={`View ${card.name}`}
    >
      {card.art && !failed ? (
        <img
          loading="lazy"
          src={card.art}
          alt={card.name}
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="card-placeholder">{card.name}</span>
      )}
      <span>{card.name}</span>
    </button>
  );
}
