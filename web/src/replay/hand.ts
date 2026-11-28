import type { HandtrapEntry } from "../generated/replay";
export function validateHand(
  ids: number[],
  catalogue: HandtrapEntry[],
): string | null {
  if (ids.length > 5) return "Choose up to five handtraps";
  for (const id of ids) {
    const card = catalogue.find((c) => c.id === id);
    if (!card) return "Unknown card";
    if (ids.filter((i) => i === id).length > Math.min(3, card.limit ?? 3))
      return `${card.name}: copy limit ${card.limit ?? 3}`;
  }
  return null;
}
