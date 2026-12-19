import type { Card, Deck } from "./generated/content.ts";
import { notesById, type Notes } from "./glossaryNotes.ts";

export const glossaryCategories = [
  ["frequency", "Frequency"],
  ["cost", "Cost"],
  ["resource", "Resource"],
  ["disruption", "Interruption / Disruption"],
  ["continuous", "Continuous / Lingering"],
  ["other", "Other"],
] as const;
export type GlossaryRow = { card: Card; groups: string[]; notes?: Notes };

export function glossaryRows(cards: Card[], decks: Deck[]): GlossaryRow[] {
  const extra = new Set(decks.flatMap((deck) => deck.extra ?? []));
  const seen = new Set<number>();
  const rows: GlossaryRow[] = [];
  for (const card of cards) {
    if (seen.has(card.id)) continue;
    const groups = ["Elfnote", "Ars Magna", "Medius", "Power Patron"].filter((name) =>
      card.name.toLowerCase().includes(name.toLowerCase()),
    );
    if (extra.has(card.id)) groups.push("Extra Deck");
    if (groups.length) {
      seen.add(card.id);
      rows.push({ card, groups, notes: notesById[card.id] });
    }
  }
  return rows.sort((a, b) => a.card.name.localeCompare(b.card.name));
}
