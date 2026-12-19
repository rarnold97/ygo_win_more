import { readFileSync } from "node:fs";
import { glossaryCategories, glossaryRows } from "../src/glossary.ts";
import { notesById } from "../src/glossaryNotes.ts";

const path = process.argv[2] ?? new URL("../public/generated/content.json", import.meta.url);
try {
  const { cards, decks } = JSON.parse(readFileSync(path, "utf8"));
  const rows = glossaryRows(cards, decks);
  const cardIds = new Set(cards.map((card) => card.id));
  const validCategories = new Set(glossaryCategories.map(([key]) => key));
  const errors = [];
  if (!rows.length) errors.push("Empty glossary roster.");
  const rosterIds = new Set(rows.map(({ card }) => card.id));
  const outside = Object.keys(notesById).filter((id) => !rosterIds.has(Number(id)));
  if (outside.length) console.warn(`Curated IDs outside glossary roster: ${outside.join(", ")}`);
  for (const id of new Set(decks.flatMap((deck) => deck.extra ?? [])))
    if (!cardIds.has(id)) errors.push(`Missing Extra Deck card ID: ${id}`);
  for (const { card, notes } of rows) {
    if (!notes || !Object.keys(notes).length) {
      errors.push(`Missing notes: ${card.id} ${card.name}`);
      continue;
    }
    if (!Array.isArray(notes.frequency) || !notes.frequency.length) errors.push(`Missing frequency: ${card.id} ${card.name}`);
    for (const [category, bullets] of Object.entries(notes)) {
      if (!validCategories.has(category)) errors.push(`Invalid category ${category}: ${card.id} ${card.name}`);
      if (!Array.isArray(bullets) || !bullets.length || bullets.some((bullet) => typeof bullet !== "string" || !bullet.trim()))
        errors.push(`Empty or invalid bullets in ${category}: ${card.id} ${card.name}`);
    }
  }
  if (errors.length) throw Error(errors.join("\n"));
  console.log(`Glossary validated: ${rows.length} cards, ${new Set(decks.flatMap((deck) => deck.extra ?? [])).size} Extra Deck IDs.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
