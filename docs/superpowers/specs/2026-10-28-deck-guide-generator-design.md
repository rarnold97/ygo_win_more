# Reusable competitive deck guide generator

Date: 2026-10-28
Status: Approved by user, with Markdown banlist storage amendment

## Intent and decisions

Reduce the research needed to learn a competitive deck by turning attributable source material into a practical study website, combo spreadsheet, and illustrated branching combo diagrams. The first guide teaches Trif Gaming's Medius / Elfnote / Ars Magna / Power Patron build. Tournament evidence must supplement, not silently replace, his teaching. Other archetypes and variants must use the same generator.

The user selected approach 1 below, requested diverse tournament sources and YDK/YDKE support, and declined browser mockups. The user approved the design and requested dated official TCG banlist snapshots in `data/TCG_banlists/` as Markdown; a banlist database is deferred.

## Approaches considered

1. **Shared structured content → reusable generator → interactive site and exports (selected).** Keeps diagrams, spreadsheets, and website synchronized; supports new archetypes. Requires explicit content extraction and review.
2. **Bespoke Trif website first.** Faster isolated presentation, but duplicates content and postpones reuse.
3. **Automated research platform first.** Broad collection and statistics first, but delays useful guides and increases external-access complexity.

## First-release scope

Deliver a locally built, responsive website with a substantive first guide and a repeatable content workflow. No account, hosted service, or paid API is required. Initial content is extracted and reviewed by the coding agent from the supplied transcript and researched sources; runtime software does not claim to autonomously understand arbitrary transcripts or prove combo legality.

Include:
- Deck identity, engine roles, gameplan, sequencing rules, locks, and common mistakes.
- Combo library with starter requirements, costs, deck prerequisites, conditions, branches, endboards, opponent-turn usage, and follow-up.
- Card-art diagrams, step-by-step reading mode, and printable/downloadable diagrams.
- Opening-hand filtering against authored routes, not a general-purpose solver.
- Going-first and going-second guidance; sourced branches for Droll, Fuwalos, Purulia, Nibiru, and targeted negation where the material supports them.
- Deck viewer, variant comparison, YDK/YDKE import/export, source links, and scoped card-usage evidence.
- An XLSX combo workbook and CSV tables generated from the same canonical data as the website.

The first release does not include full top-ten meta matrices, automatic pricing, three statistically optimized decks per archetype, a duel simulator, a universal combo solver, or automated video transcription. These remain future work from AGENTS.md, not discarded requirements. Do not present a partial first release as the entire tournament-preparation platform.

## Format and source boundaries

Proposed default: target TCG constructed tournament preparation as of 2026-10-28, anchored to the official banlist effective on that date. Use tournament results from that banlist window through the snapshot date. Preserve Trif's original build and lesson context as attributed teaching; do not silently modernize it. If the original build is not legal in the target snapshot, label it historical/unverified as appropriate, exclude its incompatible routes from current-format recommendations, and explain the conflict. Creating a replacement competitive build is a separate scope decision, not an automatic rewrite. The first release may therefore contain historical teaching alongside current legal tournament comparisons; disclose this prominently rather than claim a fully current tournament-ready guide. This snapshot policy is part of the approved design. Do not assume a banlist date or card legality from the transcript, Omega, or the Master Duel reference. Research the applicable official list and card availability before assigning a verified format snapshot. If unavailable, label legality unverified and do not advertise the list as tournament-legal.

Each guide and deck records format, variant, source date, retrieval date, event information where available, and banlist reference/status. Scope amendment: the user explicitly limited this release to TCG Advanced only. Ignore Master Duel, OCG, and Traditional analysis entirely; no selectable alternate formats or mixed-format statistics. Source classifications distinguish creator advice, tournament evidence, card text, official rulings, and builder inference.

The Endboard Artmage page is a UX reference, not a source of interchangeable combo steps for Trif's variant. The supplied sample YDK remains an independent imported deck until its identity is established from resolved cards. Do not invent provenance for it.

Use the supplied transcript as the main teaching source, with stable lesson identifiers, line ranges, and content hashes for citations. Write concise original summaries; keep the full supplied transcript local rather than bundling it into a publishable site. Preserve conflicts between sources and flag them for review instead of averaging them into an unsupported recommendation.

### Banlist storage amendment

Use `data/TCG_banlists/2026-10-19.md`, downloaded from Konami on 2026-10-28, as the current official snapshot. Keep future lists in separate dated Markdown files with source URL, retrieval date, effective date, all published columns, and any per-card delayed effective dates. No banlist database in v1. The published Perfectron Hydradrive Dragon change applies on 2026-11-11, not 2026-10-19; before then, do not infer legality from that future row. Confirmed restrictions affecting the transcript include Forbidden Elfnote Tinia, Crystal Wing Synchro Dragon, and F.A. Dawn Dragster. Preserve these routes as historical teaching and exclude them from current-format recommendations.

## Architecture

- **Python managed by uv:** source normalization, Omega access, Pydantic content/config validation, dataset validation, and workbook/CSV generation.
- **TypeScript + React + Vite managed by npm:** static browser application, deck import/export, hand filtering, card search, diagrams, and local practice progress.
- **Structured JSON content:** source records, cards, decks, guide sections, and combo graphs stored separately from presentation. Pydantic models define canonical content constraints; export a schema and frontend types to prevent divergent contracts.
- **Static output:** generated card catalog subset, guide data, downloadable workbook/CSV, decks, and permitted artwork. Browsing requires no Python server and never accesses the Omega installation directly.

Use a graph-rendering library with image nodes and automatic layout if it materially reduces diagram complexity. Exact libraries and file organization are left to the implementation plan. No dependency installation or application scaffolding occurs before design approval. Follow project typing rules, avoid import guards, and do not introduce one-use helpers merely to split code into layers. Framework-required entry points/components are necessary integration points; reusable logic should have actual reuse.

## Canonical content contract

**Card:** stable passcode, official/localized name, source text, aliases used in transcripts, type/attribute/level information when available, artwork reference, resolution status, and provenance. Unknown IDs survive import; unknown names require explicit mapping and are never silently fuzzy-matched to a different card.

**Deck:** ordered Main/Extra/Side passcode arrays, source and event metadata, variant tags, format snapshot, and validation findings. Derive counts without losing copies or order.

**Combo:** stable ID, variant and compatible deck requirements, title, starter multiset, additional material/discard requirements, turn direction, assumptions, graph entry, source citations, review status, and terminal outcomes.

**Step:** stable ID, action, cards involved, source/destination zones where known, costs, effect use, locks introduced/removed, summon count where established, explanation, citation, and optional state snapshot. Separate a summon event from number of monsters summoned. Track unknown state explicitly rather than render invented positions or precise counts.

**Branch edge:** source/target step, human-readable condition, condition category (choice, interruption, additional card, or prerequisite), and any extra requirements. The graph must have valid references, reachable terminals, and no unintended cycles. Repeated-turn follow-up is linked as another route rather than an unbounded loop.

**Outcome:** board, backrow, hand/GY/banished resources where known, remaining effects, locks, recovery, and interruption ordering. Do not equate a count of effects with guaranteed independent interruptions.

Review states: draft, source-checked, card-text-checked, disputed. Card-text-checked means a documented manual check, not simulation or judge certification. Missing citations, unresolved required card identities, and broken graphs block promotion out of draft. Disputed routes are visible only with clear warnings and are excluded from default hand recommendations.

## Website experience

A deck guide has anchored sections: Overview, Engines, Combos, Playing Through Interaction, Using Your Endboard, Going Second, Decklists, and Sources. Persistent navigation and search avoid a single overwhelming wall of prose.

The combo library filters by variant, starter, direction, and supported interruption. Users can select a starting hand with copy counts. Matching is multiset-based and checks known required deck cards and explicit spare-card constraints. Results are labeled authored routes matching the hand, not optimal plays. Missing prerequisites are explained; unsupported hands return no known route rather than fabricate one. Branches requiring extra cards remain conditional until those requirements are met. Fully automatic arbitrary game-state matching is out of scope.

Each combo opens a card-art graph with labeled arrows and choice points plus a synchronized accessible step list. The step panel shows the action, rationale, relevant card text, locks/costs, source, and known resources. Only source-supported zone placement is rendered as exact. Large routes use collapsible phases, pan/zoom, and a fit control; mobile defaults to the step list. No essential information is hover-only or color-only.

Endboard cards link to practical usage and ordering. Practice checkmarks are stored locally and reset when the content version changes. They never imply mastery or legality validation. The site is a preparation tool, not advice to use electronic assistance during sanctioned play.

Diagrams support SVG export with embedded available artwork and a print view suitable for PDF. Local artwork permission is not assumed to grant public redistribution rights; publication requires a separate asset-rights review. Missing artwork falls back to named cards without breaking exports.

## Spreadsheet relationship

The canonical combo graph is the single source of truth. Generate XLSX sheets for Combos, Steps, Branches, Outcomes, Cards, and Sources, plus matching CSV tables. Every row carries stable IDs; branch destinations reference step IDs. This normalized workbook preserves branches instead of pretending every combo is linear.

The spreadsheet and graphics must represent identical step IDs, edges, and outcomes, meeting the requested spreadsheet-based visual workflow without separately hand-authoring diagrams. Support reimport of this documented workbook template to update combo data, followed by validation before regeneration. Arbitrary third-party spreadsheet layout inference is not part of v1; existing spreadsheets can be mapped to this template without recreating their combo content. Prevent formula injection in exported user/source strings and preserve unknown fields only through documented schema extensions.

## Deck interchange

YDK accepts #main, #extra, !side, and documented #side/whitespace variants, ignores recognized comments, and reports malformed lines with line numbers. IDs are decimal passcodes, not strings required to be eight characters long. Enforce unsigned 32-bit bounds for interchange; card resolution and deck legality are separate checks. Export canonical #main/#extra/!side headers.

YDKE uses exactly three standard Base64 sections, little-endian unsigned 32-bit IDs, exclamation separators, and the final exclamation. Empty sections encode to an empty string, not ==. Reject malformed Base64, invalid section counts, and byte lengths not divisible by four. Generate known fixtures independently of the example arithmetic in the supplied document.

Structural import can succeed for an illegal deck; show size, copy-limit, unknown-card, and banlist warnings separately. Preserve section ordering and duplicates through YDK ↔ internal model ↔ YDKE round trips. Frontend and Python interoperability checks share fixtures if both implement codecs. Bound input size and do not execute or fetch pasted deck strings.

## Omega and research ingestion

Read the existing Omega SQLite database read-only. Inspect its schema and actual artwork packaging before choosing extraction code; existence of arts0 does not prove individual image files. Export only cards needed by the guide/decks, plus a searchable local catalog if practical. Record the database snapshot identity. Leave the installation untouched; configuration supplies paths. Missing cards/artwork produce explicit diagnostics and placeholders, with no silent network fallback.

For independent evidence, investigate Yugiohmeta and YGOPRODeck tournament listings. Prefer documented APIs/downloads and publicly accessible pages; respect access restrictions and rate limits. Cache permitted source snapshots and retrieval metadata. Keep adapters source-specific and normalized records source-neutral. A manual YDK/YDKE import with a source URL is the fallback when a site does not expose machine-readable data. Do not bypass challenges or report uncollected results.

Target at least three independently sourced tournament lists across two databases where accessible and relevant. Deduplicate mirrored lists using event/player/date plus deck content, retaining all provenance. If evidence is unavailable or insufficient, ship an explicit evidence-gap report and clearly labeled available comparisons, not invented statistics or a blocker to the core guide.

Usage reports include format, variant cohort, time window, filters, unique deck count, coverage limitations, and calculation method. Compute inclusion rate as decks containing the card / decks in the selected cohort; report copy distributions separately. Provider-reported statistics remain separate from locally computed samples and retain their own denominator/date if available. Top-placing-list usage is not total tournament participation or win rate. Cross-variant comparisons never silently pool distinct builds.

## Content delivery and acceptance

Inventory every substantive transcript lesson and classify it as extracted, reviewed, intentionally deferred, or unresolved. Replays and videos mentioned but not supplied are unavailable sources, not inferred evidence. This coverage manifest defines the actual completeness of the guide.

Minimum first-release target: 12 distinct source-supported routes spanning Elfnote, Medius/Ars Magna, Power Patron, and mixed/awkward hands; at least four explicit sourced interruption branches; endboard usage and follow-up for each main route. Include supported guidance for the five interruption categories listed above, using strategy notes instead of fabricated complete routes when necessary. Minor starter renamings do not count as distinct routes. If the sources cannot substantiate the target, document the shortfall rather than pad the guide. Every published main route must be source-checked; unresolved legal interactions stay marked and out of recommendations.

Acceptance checks:
1. The supplied sample imports, resolves cards or flags unknown IDs, and round-trips through both formats without changing section contents.
2. A second small synthetic archetype fixture renders using the same generator with no archetype-specific UI logic.
3. Workbook export/reimport preserves graph IDs, branches, requirements, and outcomes; malformed references fail clearly.
4. Diagram, workbook, and step list use identical canonical actions and edges.
5. Hand matching handles duplicate starters, constrained spares, missing deck prerequisites, conditional branches, and no-match cases.
6. A clean build validates schema and graph integrity, then generates a browsable site and exports without fetching live sources.
7. Browser checks cover mobile/desktop navigation, keyboard access, missing art, import errors, diagram export, and practice-state persistence.
8. Research outputs identify provenance, duplicates, sample scope, and access gaps; no unsupported legality or statistical claims appear.
9. Automated tests cover codecs, validation, matching, statistics, workbook fidelity, and representative UI flows. Manual gameplay/content review remains explicitly distinct from software tests.

## Remaining builder decisions and risks

The implementation plan chooses exact dependency versions, layout mechanics, cache paths, and commands after inspecting local tools and packages. It must include a feasibility checkpoint for Omega artwork decoding and source access before expensive presentation work. No secrets are needed for v1; any later external AI or paid service requires an explicit privacy/cost decision.

Primary risks are transcript naming errors, missing visual context, competing format/card versions, conditional combo legality, inaccessible source sites, and copyrighted asset distribution. Preserve evidence and uncertainty rather than conceal these behind polished visuals. Do not commit files or create a branch without the user's explicit request.
