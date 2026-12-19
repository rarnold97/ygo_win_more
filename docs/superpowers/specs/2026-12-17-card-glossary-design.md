# Card Glossary

## Goal and scope

Give players a dedicated, searchable reference for what each engine and Extra Deck card does. Keep the original card text beside the study notes so the player can check timing and restrictions. This is not a rules engine or an addition to the replay controls.

## Page and navigation

Add **Card Glossary** to the field guide sidebar. Use a distinct, directly linkable `#glossary` view, not a section below the guide. Keep navigation to the guide's existing sections, browser history and direct loads working. Do not clear an in-progress practice session simply to consult the glossary.

Show one row per card, alphabetically. Left: name, existing local Omega artwork, available stats and complete original effect text with line breaks. Right: concise curated bullets under colored text headings. **Each populated category starts on its own line**, with spacing between groups and one bullet per point. Never run headings together or use color alone. Omit empty categories. Stack the two columns card-by-card on narrow screens.

Provide case-insensitive name search, an engine/Extra Deck filter, and a category filter. Combine filters by intersection, show the count and a clear reset. A category match retains the whole row so its related costs and restrictions stay visible. Extra Deck membership can overlap engine membership.

## Inclusion and maintenance

Use the generated guide card catalogue, not the opponent handtrap catalogue. Include names containing Elfnote (including Elfnotes), Ars Magna, Medius or Power Patron, case-insensitively, plus every Extra Deck ID across all published decklists. Deduplicate by card ID. Current baseline: 51 unique cards including 30 distinct Extra Deck IDs from four lists. Counts are acceptance examples, not limits.

**Chosen approach:** automatic membership plus curated summaries keyed by card ID. This permits accurate summaries of effects that cross categories. A keyword parser would misclassify costs, triggers and negated outcomes; a fixed manually maintained roster would drift as lists change. Keep notes separate from generated files. For a newly qualifying card without notes, show the original and an explicit pending summary, and flag missing coverage in validation. Never omit the card or fabricate a summary. Cover all current cards before release.

## Editorial order and conventions

1. **Cost** (orange): include the activation clause before a semicolon. Label targeting separately within this group as **Target**, not as a payment. Preserve which action it belongs to. Banishment paid here is not disruption.
2. **Resource** (green): adding, searching, summoning and recovery. Distinguish the player's benefit from a summon that merely triggers an effect.
3. **Interruption / Disruption** (red): negation, destruction, bouncing, shuffling away or banishing opposing cards. Preserve target restrictions and whether either side's cards can be affected. Do not label self-recycling or payment as disruption.
4. **Continuous / Lingering** (blue): persistent modifiers, protection, Quick Effect grants and temporary bonuses. State duration or face-up dependency; distinguish lingering effects from continuous ones.
5. **Other** (purple): remaining effects and restrictions. Highlight once-per-turn limits with their actual scope, not a generic card-wide limit.

Split mixed effects across groups, using short action cues to connect the cost and result. Preserve meaningful timing, optionality, quantities and exclusions. For example, for Ars Magna the Corruption and the Purification: banishing itself from hand enables the search; targeting Spells/Traps belongs to the separate removal effect. Battle protection applies to each controlled Power Patron Link Monster for its first three battle destructions through the end of the next turn.

## Acceptance

Verify complete nonempty curated coverage, valid categories, unique rows, and overlap between Extra Deck and named groups. Exercise direct linking, sidebar and back navigation, filtering and reset, original text, separate category blocks in order, and mobile layout. Spot-check mixed costs and effects against the printed text. Layout details, data file structure and component boundaries are left to the builder.