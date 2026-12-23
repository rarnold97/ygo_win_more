import { StudyCard } from "./StudyCard";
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
  return (
    <button
      type="button"
      className={`card-tile ${small ? "small" : ""} has-art`}
      onClick={() => onCard?.(card)}
      data-card-type={card.card_type}
      data-stat-kind={card.stat_kind ?? undefined}
      title={card.name}
      aria-label={`View ${card.name}`}
    >
      <StudyCard card={card} variant="tile" />
    </button>
  );
}
