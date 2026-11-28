# Authoring contract

Canonical content is validated JSON in `data/`. `uv run python -m yugioh_tools validate` checks records, citations, card references, graph integrity and banlist conflicts. `build` generates static JSON, schema, XLSX, CSV and deck files under `web/public/generated/` without network access.

`uv run python -m yugioh_tools import-workbook guide.xlsx --output reviewed-dataset.json` validates the documented workbook template and produces a complete candidate Dataset. Review/diff it before updating canonical files. It does not overwrite them automatically. Arbitrary spreadsheet layouts need mapping to this template.

## Workbook v1

Sheets: Metadata, Cards, Sources, Decks, Guides, Combos, Steps, Branches, Outcomes. Headers are field names; every data cell is JSON, including strings (`"Summon Medius"`), arrays and null. This intentionally makes the representation reversible and ensures source strings such as `=SUM(...)` are literal, not formulas. The same rule applies to CSV cells, with normal CSV quoting layered outside JSON. Decode JSON to recover the original value. Do not remove the JSON string quotation marks when editing. Increment `Guide.version` when revising study content so local practice progress resets. Formula cells, orphan records, graph errors and unsupported fields are rejected. XLSX is limited to 10 MiB compressed/50 MiB expanded. Excel temporary files are rejected.

Combos reference `guide_id`; Steps/Branches/Outcomes reference both `guide_id` and `combo_id`. Guides retain sections as JSON; deck arrays preserve order/copies. Diagrams consume precisely these canonical step/edge IDs, not a second hand-maintained narrative.

### Human-readable combo guide

The XLSX export also includes an export-only `Combo Guide` sheet for players and external tools. It contains one combo per row, ordinary readable text, resolved card names, branch/outcome summaries, and dynamic `Step 1`, `Step 2`, and later columns through the longest exported route. Formula-like source text remains a literal string rather than an executable spreadsheet formula.

`Combo Guide` is derived presentation, not an authoring source. Workbook reimport accepts and ignores this optional sheet; edits or removal do not change canonical content. Continue editing the normalized JSON-encoded sheets for lossless round trips. CSV exports remain normalized and do not include a separate friendly combo table.

## Banlist Markdown

Keep a separate dated file under `data/TCG_banlists/` with `- Effective date: YYYY-MM-DD`, `- Retrieved: YYYY-MM-DD`, and `- Official source: URL`, plus five-column card tables. Card names are code-formatted. Delayed changes use the published sentence form `- **Delayed change:** the change to CARD does not take effect ... **Month D, YYYY**`. An unrecognized delayed-change note fails validation. A future row does not establish its previous restriction or availability.

## Replay sidecars

Add the reviewed combo to the canonical guide first. Keep replay state separately in `data/replays/<guide>--<combo>.json`: it is intentionally not owned or round-tripped by XLSX/CSV. Normal builds validate cross-references and emit `replays.json` plus `replay-schema.json`; `npm run types` generates the frontend contract. A standalone `--dataset` build does not attach unrelated local sidecars.

Nodes use canonical step IDs and meaningful conditions; edges use canonical branch IDs (except the opening edge from `start` into the combo entry). Cycles, disconnected nodes and empty catch-all predicates are rejected. Actions may be finer-grained than steps: activation, resolving each chain link and successful addition must not be conflated. Test all authored paths through the TypeScript engine; Python validates structure, not a duplicate rules engine. Costs are committed at activation and do not refund when an effect is negated.

Conditions can require a card/count in a zone group, exact slot, position/material host, resolved-effect/resource fact or absence. Use a group such as `player:s` when the column is irrelevant; use an exact zone when it matters. Include semantic facts where moving a card alone must not satisfy a checkpoint. Never infer conditions or state from prose. `actor` identifies which card exposes an authored action in Practice; hints bind equivalent available copies to the action's prerequisites. The action still validates before mutation. Names, IDs and locations of private cards must not leak via the inspector or accessibility labels.

An opening instance without `card_id` is an **unspecified non-engine** card, not an invented extender: it can pay a generic discard, never a typed cost or a named-card condition. Decks/Extra Decks in the pilot are partial scenarios, not claimed complete decklists. Define provenance and a bounded endpoint; unresolved material ambiguity blocks publishing. Keep historical graphs in test fixtures, never quietly reinsert them in a current guide. See [replay evidence](replay-evidence.md).

Manual declarations preserve the label **Manually resolved** even if their resulting facts match a checkpoint. They are user assertions, not rule verification. Do not introduce an automated effect handler without tests for its activation conditions, cost, reverse chain resolution, interrupted outcome, usage/locks and full rewind.
