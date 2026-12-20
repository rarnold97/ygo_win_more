import type { Card, Deck, Guide, Requirement } from "./generated/content";
export interface MatchResult {
  comboId: string;
  eligible: boolean;
  unmetRequirements: string[];
  deckWarnings: string[];
  conditionalBranchIds: string[];
  missingDeckVerification: boolean;
}

// Used for both main-route requirements and conditional branch requirements.
export function allocateRequirements(
  pool: number[],
  requirements: Requirement[],
  cards: Card[],
): number[] | null {
  if (!requirements.length) return pool;
  const [requirement, ...next] = requirements;
  const count = requirement.count || requirement.cards?.length || 0;
  const accepts = (id: number) => {
    const card = cards.find((c) => c.id === id);
    if (requirement.exclude?.includes(id)) return false;
    if (requirement.cards?.length && !requirement.cards.includes(id))
      return false;
    return (
      !requirement.kind ||
      requirement.kind === "any" ||
      (requirement.kind === "monster" && card?.card_type === "Monster") ||
      (requirement.kind === "spell-trap" &&
        ["Spell", "Trap"].includes(card?.card_type ?? "")) ||
      (requirement.kind === "power-patron" &&
        !!card?.name.includes("Power Patron"))
    );
  };
  const select = (
    remaining: number[],
    needed: number,
    start: number,
  ): number[] | null => {
    if (!needed) return allocateRequirements(remaining, next, cards);
    for (let i = start; i < remaining.length; i++)
      if (accepts(remaining[i])) {
        const result = select(
          [...remaining.slice(0, i), ...remaining.slice(i + 1)],
          needed - 1,
          i,
        );
        if (result) return result;
      }
    return null;
  };
  return select(pool, count, 0);
}
export function matchCombos(
  hand: number[],
  deck: Deck | null,
  guide: Guide,
  mode: "current" | "historical",
  cards: Card[] = [],
  variantId?: string,
): MatchResult[] {
  return (guide.combos ?? [])
    .filter(
      (c) =>
        !variantId ||
        !c.variant_ids?.length ||
        c.variant_ids.includes(variantId),
    )
    .filter(
      (c) =>
        mode === "historical" ||
        (c.legality === "current" &&
          ["source-checked", "card-text-checked"].includes(c.review ?? "")),
    )
    .map((combo) => {
      let pool = [...hand];
      const missing: string[] = [];
      for (const id of combo.starters ?? []) {
        const i = pool.indexOf(id);
        if (i < 0)
          missing.push(
            `Missing starter: ${cards.find((c) => c.id === id)?.name ?? id}`,
          );
        else pool.splice(i, 1);
      }
      const remaining = allocateRequirements(
        pool,
        combo.requirements ?? [],
        cards,
      );
      if (!remaining)
        missing.push(
          "Missing additional material/discard: " +
            (combo.requirements ?? [])
              .map((r) => r.description || r.kind)
              .join("; "),
        );
      const deckWarnings: string[] = [];
      const scope = deck?.id ? guide.deck_variant_ids?.[deck.id] : undefined;
      const recognized = guide.variants?.filter((v) =>
        scope ? scope.includes(v.id) : v.id === deck?.variant_id,
      );
      if (
        combo.variant_ids?.length &&
        recognized?.length &&
        !recognized.some((v) => combo.variant_ids!.includes(v.id))
      )
        deckWarnings.push(
          `Route not applicable to ${recognized.map((v) => v.title).join(", ")}.`,
        );
      const requiresList =
        !!combo.deck_targets?.length ||
        Object.values(combo.deck_requirements ?? {}).some((ids) => ids.length);
      if (!deck && requiresList)
        deckWarnings.push("Verify deck prerequisites against a list.");
      if (deck)
        for (const [section, required] of Object.entries(
          combo.deck_requirements ?? {},
        )) {
          const available = [
            ...(deck[section as "main" | "extra" | "side"] ?? []),
          ];
          for (const id of required) {
            const i = available.indexOf(id);
            if (i < 0)
              deckWarnings.push(
                `Missing ${section} prerequisite: ${cards.find((c) => c.id === id)?.name ?? id}`,
              );
            else available.splice(i, 1);
          }
        }
      if (deck) {
        const inDeck = [...(deck.main ?? [])];
        for (const id of hand) {
          const index = inDeck.indexOf(id);
          if (index < 0)
            deckWarnings.push(
              `Selected hand card not in Main Deck: ${cards.find((c) => c.id === id)?.name ?? id}`,
            );
          else inDeck.splice(index, 1);
        }
        for (const id of combo.deck_targets ?? []) {
          const index = inDeck.indexOf(id);
          if (index < 0)
            deckWarnings.push(
              `Required target is not remaining in Deck: ${cards.find((c) => c.id === id)?.name ?? id}`,
            );
          else inDeck.splice(index, 1);
        }
      }
      missing.push(...deckWarnings);
      const conditional = (combo.branches ?? [])
        .filter(
          (b) =>
            !allocateRequirements(remaining ?? [], b.requirements ?? [], cards),
        )
        .map((b) => b.id);
      return {
        comboId: combo.id,
        eligible:
          missing.length === 0 &&
          combo.review !== "disputed" &&
          combo.review !== "draft",
        unmetRequirements: missing,
        deckWarnings,
        conditionalBranchIds: conditional,
        missingDeckVerification: !deck || !deck.main || !deck.extra,
      };
    });
}
