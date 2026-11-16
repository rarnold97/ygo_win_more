# Deck Guide Generator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generate an attributable Trif-based study website, branching card-art diagrams, and round-trippable combo workbooks with deck interchange and independent tournament comparisons.

**Architecture:** Python validates canonical content and produces static data/exports. React consumes that data for navigation, diagrams, deck import, and hand filtering. Banlists remain dated Markdown snapshots, not a database.

**Tech Stack:** uv, Python 3.12+, Pydantic 2, pytest, openpyxl; npm, TypeScript, React, Vite, Vitest, Playwright, React Flow, ELK layout. Select compatible stable versions at installation and commit lockfiles only if the user later authorizes commits.

**Spec:** `docs/superpowers/specs/2026-10-28-deck-guide-generator-design.md` (read in full before execution).

## Global Constraints

- Use UV for dependency and environement management for all python code.
- Use NPM for management of all javascript code.
- All Python code for function and class signatures, as well as local variables, MUST have a type hint.
- No import guards; no one-use helper functions merely for modularity. Required framework hooks and test functions are integration points.
- No commits or new branches without explicit user authorization; task checkpoints are tests and diff review, not commits.
- Omega is read-only; no bulk asset redistribution or transcript publication.
- Target TCG as of 2026-10-28. Preserve historical teaching, exclude incompatible routes from current recommendations, and never silently redesign Trif's build.
- Banlist canonical storage is `data/TCG_banlists/*.md`; database deferred.
- Commands below run from repository root unless `web/` is specified. Bound test/build commands with terminal timeouts.

## Review Focus

1. A future-effective row must not become a current restriction (Task 2).
2. A source typo or unresolved ID must not silently select a different card (Task 3).
3. One card cannot satisfy both a named starter and a spare discard requirement (Task 6).
4. Workbook edits must not lose branches or become spreadsheet formulas (Task 4).
5. An inaccessible source or mirrored deck must not inflate statistics (Task 5).

## File map and contracts

Create `src/yugioh_tools/` with `models.py` (Pydantic contracts), `decks.py` (codecs), `banlists.py` (Markdown reader), `omega.py` (read-only catalog/art adapter), `workbooks.py` (XLSX/CSV), `research.py` (normalized evidence/statistics), and `__main__.py` (CLI orchestration). Test each in corresponding `tests/test_*.py` files.

Content: `data/sources.json`, `data/cards.json`, `data/decks.json`, `data/guides/trif-medius.json`, `data/research/gaps.md`, and `data/guides/trif-coverage.json`. Keep canonical Markdown banlists in place. Generated files go to `web/public/generated/`; downloaded raw permitted caches and extracted artwork are ignored by Git. Test-only second archetype lives in `tests/fixtures/`.

Frontend: `web/src/generated/content.ts` generated types, `web/src/decks.ts`, `web/src/matching.ts`, `web/src/App.tsx`, `web/src/ComboView.tsx`, `web/src/DeckView.tsx`, `web/src/styles.css`; adjacent `.test.ts(x)` files and `web/e2e/guide.spec.ts`.

Core model names: `Card`, `Source`, `Deck`, `Requirement`, `Step`, `Branch`, `Outcome`, `Combo`, `Guide`, `Dataset`, `Finding`, `BanlistSnapshot`, `UsageReport`. `Deck.main`, `.extra`, `.side` are ordered `list[int]`. All cross-record references use stable IDs. `Dataset` owns cards, sources, decks, and guides. Implement the spec's fields, with explicit unknown/null values rather than invented state. `Finding` has severity, code, record_id, and message. Schema errors block build; legality/content findings are reported and gate recommendations separately.

### Task 1: Validated content contract and deck interchange

**Files:** Create `pyproject.toml`, `uv.lock`, `src/yugioh_tools/{__init__,models,decks}.py`, `tests/test_models.py`, `tests/test_decks.py`, `tests/fixtures/deck-codecs.json`.

**Interfaces:** `parse_ydk(text: str) -> Deck`, `parse_ydke(text: str) -> Deck`, `to_ydk(deck: Deck) -> str`, `to_ydke(deck: Deck) -> str`; `Dataset.model_validate()` and `.model_json_schema()`.

- [ ] Write codec tests asserting the supplied sample has 43 Main, 15 Extra, 15 Side cards and both round trips preserve exact ordered arrays. Assert `ydke://AQAAAA==!!!` decodes Main `[1]`, empty Extra/Side; values 0 and 4294967295 preserve uint32 representation while unresolved IDs remain findings. Reject overflow, malformed Base64, non-four-byte payloads, missing/extra sections, and input over 1 MiB. Test comments, BOM, CRLF, `#side`, `! side`, and invalid YDK line numbers.
- [ ] Write model tests rejecting missing citations on source-checked routes, duplicate IDs, unknown graph destinations, unreachable terminals, and cycles; accept explicit unknown zone/state values and a synthetic second archetype.
- [ ] Run `uv run pytest tests/test_decks.py tests/test_models.py -q`; confirm expected missing implementation failures after dependency setup.
- [ ] Implement the models and codecs, using unsigned little-endian binary and strict Base64. Document canonical section/header behavior in module documentation; do not discard unrecognized malformed content silently.
- [ ] Rerun the same tests and require all pass. Export shared codec fixtures for browser parity.

### Task 2: Markdown banlist reader and dated legality findings

**Files:** Create `src/yugioh_tools/banlists.py`, `tests/test_banlists.py`; retain `data/TCG_banlists/2026-10-19.md`; update `docs/YDK_format.md` and `docs/YDKE_format.md` to correct verified format errors.

**Interfaces:** `read_banlist(path: Path) -> BanlistSnapshot`; `check_deck(deck: Deck, cards: dict[int, Card], snapshot: BanlistSnapshot, on_date: date) -> list[Finding]`. `BanlistSnapshot` preserves source metadata, five row columns, and per-card effective-date overrides.

- [ ] Write tests asserting snapshot totals 156/93/7 and 256 unique names. Assert Tinia is Forbidden on 2026-10-28, and two Droll copies across Main/Side violate Limited. Unknown IDs remain unresolved, not legal. Test missing metadata and ambiguous normalized card-name collisions fail closed.
- [ ] Test Perfectron's row is pending on 2026-10-28, effective on 2026-11-11; pending status without a previous verified record yields unknown availability/previous restriction, not an inferred allowance. Traditional and Advanced columns remain separate.
- [ ] Run `uv run pytest tests/test_banlists.py -q` and confirm failures.
- [ ] Implement the documented Markdown reader, including the explicit delayed-change note; reject unsupported/ambiguous future snapshot note syntax rather than ignoring it. Check combined copy counts and deck sizes independently of structural parsing. Update the format documentation with independently verified byte examples.
- [ ] Rerun tests; require all pass. Document required metadata and exception syntax for future Markdown snapshots.

### Task 3: Omega feasibility and reusable card/art import

**Files:** Create `src/yugioh_tools/omega.py`, `tests/test_omega.py`, `config.example.json`, `.gitignore`, `docs/omega-assets.md`.

**Interfaces:** `load_cards(database: Path, ids: set[int]) -> dict[int, Card]`; `export_art(bundle_root: Path, ids: set[int], destination: Path) -> list[Finding]`. Pydantic config validates local paths.

- [ ] Inspect actual SQLite schema and artwork package format read-only; record concrete findings in `docs/omega-assets.md`. Check external reference project search/art patterns and its license before reusing anything. Choose the minimal decoding dependency only after confirming the format.
- [ ] Create a small fixture database/art fixture matching observed structure. Write tests for exact IDs, missing IDs, explicit transcript aliases, missing images, and readonly access. Confirm ambiguous name resolution never chooses automatically.
- [ ] Run `uv run pytest tests/test_omega.py -q` and observe failures.
- [ ] Implement catalog/art adapters without modifying Omega. Export needed images only; missing/unsupported artwork yields diagnostics and named placeholders. If decoding is infeasible, document the blocker before investing in diagram styling.
- [ ] Rerun tests and smoke-test read-only import of the supplied sample deck against the installation; report resolved/unknown totals without claiming gameplay legality.

### Task 4: Workbook round trip and static content build

**Files:** Create `src/yugioh_tools/workbooks.py`, `src/yugioh_tools/__main__.py`, `tests/test_workbooks.py`, `tests/test_build.py`, `docs/content-authoring.md`.

**Interfaces:** `export_workbook(dataset: Dataset, path: Path) -> None`; `import_workbook(path: Path) -> Dataset`; `export_csv(dataset: Dataset, directory: Path) -> None`. CLI commands: `uv run python -m yugioh_tools validate`, `build`, `import-workbook INPUT --output OUTPUT`, and `export-schema`.

- [ ] Write tests asserting export/import equality for the canonical dataset including nested requirements, branches, and sources. Use documented JSON cells for nested fields; no repr/eval. Assert cells beginning `=`, `+`, `-`, `@` remain literal text, and CSV exports safely encode them with reversible documented escaping. Reject broken IDs and oversized workbooks; ignore Excel temporary files.
- [ ] Write build tests asserting all required outputs exist, second-archetype fixtures build without special cases, and no network request occurs. JSON schema is exported from Pydantic, not separately maintained.
- [ ] Run `uv run pytest tests/test_workbooks.py tests/test_build.py -q` and confirm failures.
- [ ] Implement normalized sheets and CSV tables using the spec's names. Add a metadata sheet for schema/version/deck/guide records needed for lossless import. CLI validates all content before replacing generated outputs; emits a findings report and never overwrites canonical data during build.
- [ ] Rerun tests and document the authoring/import/build commands and workbook cell contract.

### Task 5: Source-linked teaching and independent research

**Files:** Create `src/yugioh_tools/research.py`, `tests/test_research.py`, the content JSON files in the file map, and `data/research/gaps.md`.

**Interfaces:** `deduplicate_decks(decks: list[Deck]) -> list[Deck]`; `summarize_usage(decks: list[Deck]) -> UsageReport`. Source-specific collection stays separate from normalized analysis; manual sourced deck imports are supported.

- [ ] Write tests proving mirrored event/player/date/content lists count once and preserve both source IDs, differing lists from one event are not silently merged, empty cohorts yield no percentage, and inclusion rate differs from total-copy rate. Scope cohorts by format, banlist window, and variant before calculation. Provider statistics use a distinct report kind.
- [ ] Run `uv run pytest tests/test_research.py -q`; confirm failures, then implement and rerun to pass.
- [ ] Inventory the full transcript, mapping substantive lessons to coverage states. Resolve aliases through card text; extract the target 12 distinct routes/four interruption branches only where supported. Store citations, exact prerequisites, conflicts, outcomes, and source-check evidence. Test all extracted data through `validate`; no disputed or known-illegal route can be a current recommendation.
- [ ] Research Yugiohmeta and YGOPRODeck publicly accessible tournament records in 2026-10-19 through 2026-10-28. Target three unique relevant lists across two databases, recording access failures and sparse evidence rather than widening the cohort silently. Import supplied sample with unknown provenance unless established. No challenge bypass or invented API endpoints.
- [ ] Produce evidence-gap and coverage reports. Verify each main route against its cited transcript segment and flag card-text uncertainties; historical routes may meet teaching coverage but never current-play coverage. Run `uv run python -m yugioh_tools validate` and report remaining warnings explicitly.

### Task 6: Browser codecs, hand matching, and static shell

**Files:** Create `web/package.json`, npm lockfile, Vite/TypeScript config, `web/index.html`, `web/src/{main,App}.tsx`, `web/src/{decks,matching}.ts`, generated schema types, and corresponding tests.

**Interfaces:** `parseDeck(text: string): Deck`, `serializeDeck(deck: Deck, format: 'ydk' | 'ydke'): string`; `matchCombos(hand: number[], deck: Deck | null, guide: Guide, mode: 'current' | 'historical'): MatchResult[]`. `MatchResult` includes comboId, eligible, unmet requirements, conditional branch IDs, and missing-deck-verification flag. Generated `Guide`/`Deck` mirror Task 1 schema.

- [ ] Write Vitest tests using Task 1 codec fixtures; assert exact browser/Python parity and input bounds.
- [ ] Test duplicate starters, starter/spare overlap, excluded spare names/types, missing Extra Deck prerequisites, unknown deck, conditional extra-card branches, unsupported hands, and current exclusion of historical/disputed routes. A deck-null result is explicitly provisional, never fully verified.
- [ ] Run `npm test -- --run` in `web/` and confirm failures.
- [ ] Implement browser codecs and multiset matching with distinct-card allocation. Generate types from exported schema via an npm build script; create anchored responsive shell with variant/format/date labels, source navigation, and warnings.
- [ ] Rerun tests and `npm run build` in `web/`; require passing tests/typecheck/build.

### Task 7: Illustrated guide and practical deck tools

**Files:** Create `web/src/{ComboView,DeckView}.tsx`, `web/src/styles.css`, view tests, `web/e2e/guide.spec.ts`.

**Interfaces:** `ComboView({combo, cards, sources})`, `DeckView({decks, cards, usage})` consume generated contracts. Both use shared card detail presentation; no archetype-specific component code.

- [ ] Write tests asserting graph/step list show identical step IDs and branch labels, missing art shows names, unknown zones are not invented, filters expose conditions, and deck exports preserve loaded content.
- [ ] Write browser tests for keyboard navigation, mobile step-list default, hand filters, source links, diagram SVG download with embedded available assets, print layout, and practice state keyed by guide content version. A version change resets practice state; denied local storage does not break reading.
- [ ] Run unit/browser tests with bounded commands and confirm initial failures.
- [ ] Implement image nodes and automatic layout, pan/zoom/fit and collapsible phases. Use the same canonical actions/edges for graph and text. Add endboard usage, follow-up, engine roles, interruption notes, deck comparison, import/export controls, and denominators on usage reports. Import strings are never fetched or executed.
- [ ] Rerun tests, inspect desktop/mobile screenshots, and correct overflow, unreadable graphs, missing focus states, and print/export issues without dropping useful content.

### Task 8: Reproducible release and full verification

**Files:** Create `README.md`, `docs/source-policy.md`; update build scripts/tests as needed.

- [ ] Document `uv sync`, `npm ci` in `web/`, content validation/build, frontend build, preview instructions, source refresh, workbook import, and local Omega setup. Explain offline build versus initial dependency installation; do not add a service worker or claim offline browser availability without testing it.
- [ ] Document artwork publication review, transcript privacy, source attribution, historical/current distinction, banlist snapshot addition, and known research/content gaps.
- [ ] Run `uv run pytest -q`, `uv run python -m yugioh_tools validate`, `uv run python -m yugioh_tools build`, then `npm test -- --run`, `npm run build`, and `npm run test:e2e` in `web/`. Use a bounded test-managed server for Playwright, not an indefinite terminal server.
- [ ] Verify generated XLSX reimport equals canonical data, all graph/export IDs agree, second-archetype fixture builds, sample deck round-trips, and builds require no live source fetch. Record actual results rather than predicted success.
- [ ] Request independent code/content review, address attributable defects, and summarize delivered coverage, legality limitations, and validation. Do not commit or create a branch.

## Execution handoff

The design is approved. This implementation plan still requires user review and an execution-method choice. Recommend native execution with a final independent review: tasks share a small evolving data contract, and avoiding repeated handoffs reduces cost. Subagent-driven execution remains available for per-task independent review.
