import type { Dataset, Finding, Guide } from "./generated/content";

export function guideScope(
  data: Dataset,
  guide: Guide,
  findings: Finding[],
  variant?: string,
) {
  const decks = (data.decks ?? []).filter((deck) => {
    const member =
      guide.deck_ids == null
        ? data.guides?.length === 1
        : guide.deck_ids.includes(deck.id!);
    const applicable =
      guide.deck_variant_ids?.[deck.id!] ??
      (deck.variant_id ? [deck.variant_id] : []);
    return member && (!variant || applicable.includes(variant));
  });
  const sourceIds = new Set(decks.flatMap((deck) => deck.sources ?? []));
  const cardIds = new Set(guide.hero_cards ?? []);
  for (const group of [
    ...(guide.engine_groups ?? []),
    ...(guide.pathway ?? []),
    ...(guide.sections ?? []),
  ])
    for (const id of group.cards ?? []) cardIds.add(id);
  for (const section of guide.sections ?? [])
    for (const id of section.citations ?? []) sourceIds.add(id);
  for (const deck of decks)
    for (const id of [
      ...(deck.main ?? []),
      ...(deck.extra ?? []),
      ...(deck.side ?? []),
    ])
      cardIds.add(id);
  for (const combo of guide.combos ?? []) {
    for (const id of [
      ...(combo.citations ?? []),
      ...combo.steps.flatMap((step) => step.citations ?? []),
    ])
      sourceIds.add(id);
    const requirements = [
      ...(combo.requirements ?? []),
      ...(combo.branches?.flatMap((branch) => branch.requirements ?? []) ?? []),
    ];
    for (const id of [
      ...(combo.starters ?? []),
      ...(combo.deck_targets ?? []),
      ...Object.values(combo.deck_requirements ?? {}).flat(),
      ...requirements.flatMap((req) => [
        ...(req.cards ?? []),
        ...(req.exclude ?? []),
      ]),
      ...combo.steps.flatMap((step) => step.cards ?? []),
      ...combo.outcomes.flatMap((outcome) => outcome.board ?? []),
    ])
      cardIds.add(id);
  }
  for (const card of data.cards ?? [])
    if (cardIds.has(card.id))
      for (const id of card.sources ?? []) sourceIds.add(id);
  const sources = (data.sources ?? []).filter((source) =>
    sourceIds.has(source.id),
  );
  const tournaments = new Set(
    sources
      .filter((source) => source.kind === "tournament")
      .map((source) => source.id),
  );
  const memberIds = new Set(decks.map((deck) => deck.id));
  return {
    decks,
    sources,
    findings: findings.filter((f) =>
      f.guide_id == null ? memberIds.has(f.record_id) : f.guide_id === guide.id,
    ),
    tournamentCount: decks.filter((deck) =>
      deck.sources?.some((id) => tournaments.has(id)),
    ).length,
  };
}
