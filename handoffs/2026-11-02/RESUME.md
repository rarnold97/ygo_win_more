# Resume handoff — Yugioh Tools

Saved: 2026-11-02. User needed to power down. **Stop here; resume from the review fixes, not from scaffolding.** All work is saved on disk. This folder is not a Git repository; no commits, branches, worktrees, or deployments were created.

## User intent and approved decisions

Build reusable tools that produce comprehensive competitive deck field guides from source material: structured combos, branching artwork flow diagrams, spreadsheets, a study website, and independently sourced tournament comparisons. First teaching source: `video_transcripts/trif_gaming_medius_power_patron_master_class.md`. UX inspiration: Endboard; do not copy/mix its Master Duel combos.

- User chose approach 1: canonical structured data → reusable generator → website and exports.
- Design and implementation plan approved; user chose **native execution**, not implementer subagents.
- User explicitly restricted scope to **TCG Advanced only**. Ignore Master Duel, OCG, and Traditional analysis.
- YDK and YDKE import/export required. Existing sample is actually `samples/sample_power_patron_decklist.ydk`, not the earlier attached `.txt` filename.
- Official dated banlists live as Markdown under `data/TCG_banlists/`. Database deferred.
- User authorized tool calls without conversational approval checks; editor sandbox controls may still need explicit tool-level grants.
- Do not commit/create branches unless explicitly requested. Use uv for Python, npm for JS. All Python signatures/local variables need annotations. Avoid one-use helpers merely for modularity; no import guards.

## Documents and execution memory

- Approved design: `docs/superpowers/specs/2026-10-28-deck-guide-generator-design.md`
- Approved implementation plan: `docs/superpowers/plans/2026-10-28-deck-guide-generator.md`
- Execution ledger: `docs/superpowers/plans/execution-ledger.md`
- This handoff supersedes stale early counts/statuses in that ledger.
- Independent review findings: `handoffs/2026-11-02/REVIEW-FINDINGS.md`

Relevant skill workflow: executing-plans + TDD + verification-before-completion. Native implementation is followed by ONE independent final review. **That review has already happened** (model `openai-subscribed/gpt-6.1-sol`, session `c195bbdd-ace2-4146-9d06-f826fe0ed270`). Do not pay to repeat it. Next: one focused RED→GREEN fix pass for Important findings, then full validation. Retain ledger because there is no Git history for recovery.

## What exists

### Python (`src/yugioh_tools/`)

- Pydantic canonical models with source/card/graph validation; TCG Advanced scope enforced.
- Strict YDK/YDKE codecs, duplicate/order/section preservation, shared browser fixtures.
- Markdown banlist parsing, combined copy-limit checks, delayed per-card effective dates.
- Read-only Omega SQLite catalog access (TCG flag) and selective UnityPy artwork extraction.
- Normalized XLSX/CSV exports and validated XLSX reimport with literal JSON cells/formula rejection.
- Source-specific Yugiohmeta rendered-HTML deck parser, deduplication utility and scoped usage calculations.
- CLI: `validate`, `build`, `import-workbook`, `export-schema`, `extract-art`; flags include `--dataset`, `--data`, `--output`, `--config`, `--banlist`.

### Website (`web/`)

React/TypeScript/Vite static site, dark editorial green/gold styling, local card-art hero, anchored navigation, data-driven engine panels, generic guide selection, card modal with native keyboard focus, phase-based React Flow/ELK diagrams, step list, practice progress, SVG downloads with embedded images, print/PDF, hand filtering, deck viewer/comparison/import/export, citations, and workbook/data download links.

The main app is ~438 kB uncompressed; the lazy-loaded ELK engine is ~1.42 MB and produces a known large-chunk warning. No dependency vulnerabilities in the last npm audit.

### Canonical content (`data/`)

- `cards.json`: 91 locally resolved cards.
- `sources.json`: attributed source records, hashes and transcript line ranges.
- `decks.json`: 3 tournament lists + original user sample.
- `guides/trif-medius.json`: 12 source-checked teaching routes, including explicitly labeled tactical bridge endpoints; 8 interruption forks.
- `guides/trif-coverage.json`: per-lesson extraction/defer inventory; do not claim the full course is complete.
- `research/gaps.md`: honest source/sample limitations.
- `TCG_banlists/2026-10-19.md`: full official snapshot, 256 rows (156 Forbidden / 93 Limited / 7 Semi-Limited), originally retrieved October 28. All five published columns preserved; checks use Advanced only.

**Major legality boundary:** Tinia, Crystal Wing, and Dawn Dragster are Forbidden on that list. The guide preserves Trif’s historical teaching; it does NOT silently redesign the deck or claim current tournament legality. Current recommendations are intentionally empty. Source-checked ≠ card-text-checked ≠ judge-certified.

Perfectron Hydradrive Dragon’s change is delayed until November 11, 2026. The parser does not apply that restriction early or infer prior legality from it.

### Independent evidence

All three tournament pages are TCG, event date October 25, 2026:

| Player | Variant | Main/Extra/Side |
| --- | --- | --- |
| Lou Orem | Artmage | 43/15/15 |
| Hank Henning | Power Patron Elfnote | 45/15/15 |
| Alexander Martinez | Elfnote | 40/15/15 |

Each is a distinct n=1 variant cohort, not pooled meta usage. Source URLs/hashes are in sources.json. YGOPRODeck’s public tournament page loaded, but its discovered tournament-data endpoint returned 403; do not bypass it or invent a second database sample. The sample deck has no established tournament/Trif provenance.

Cached HTML in `data/cache/{lou,hank,alexander}-page.html` supports the explicit authoring recipe. `scripts/prepare_content.py` recreates the curated first guide and imports from those caches/local Omega; **normal builds never run it or fetch sources**. Do not rerun over manual canonical edits without reviewing them.

### Artwork / generated output

- All 91 required JPEGs exist in `web/public/generated/art/`; missing-art report was empty.
- Unity bundles reside under `/Applications/YGO Omega/YGO Omega.app/Contents/Files/Bundles/arts*/.../__data`; numeric Texture2D names correspond to passcodes.
- English card metadata: `texts` joined to `datas` by id; DB at `.../Bundles/db`, opened read-only.
- Omega contains same-name Rush and pre-errata cards. Rush collision was fixed by TCG filtering, but **pre-errata ambiguity remains review finding 1**.
- `web/public/generated/combos.xlsx` fully round-trips to canonical Dataset. Matching CSVs, JSON schema/content/findings, YDK and YDKE files exist there.
- A stale Rush Super Polymerization image `120307014.jpg` created during investigation was explicitly removed; it is not a shipped card.
- Extracted artwork and transcripts are for local use; no public redistribution rights assumed.

## Last verification (before review; no review fixes applied yet)

- `uv run ruff check src tests scripts --select F,ANN`: passed.
- `uv run pytest -q`: **45 passed**.
- `uv run python -m yugioh_tools validate`: succeeded with **9 explicit restriction/content findings**, not 9 failed tests.
- `uv run python -m yugioh_tools build`: succeeded.
- `uv run python -m yugioh_tools extract-art`: **0 missing**.
- Canonical Dataset equals full XLSX reimport: confirmed.
- Browser/Python sample round trips: confirmed.
- In `web/`, `npm test -- --run`: **8 passed**.
- `npm run build`: passed TypeScript and Vite; ELK chunk warning only.
- `npm audit`: **0 vulnerabilities**, including dev dependencies after updating Vitest to 5.1.0.
- Playwright: **6 passed**. Tests cover desktop/mobile, no horizontal mobile overflow, current/historical boundaries, practice persistence, SVG embedded-image download, import errors, denied localStorage, native modal/Escape, readable phase defaults, and a second synthetic archetype.
- Screenshots: `web/test-results/desktop.png`, `flow.png`, `mobile.png`. Desktop and phase screenshots were visually inspected. No server was left running; Playwright owns/stops its test server.

The reviewer independently confirmed cached hashes, ordered tournament extraction, the 91 local images, canonical/generated equality, full workbook fidelity, sample codecs, pending restriction behavior, and concrete defects below. They did not rerun the suites.

## Resume next — do not call the project finished yet

**Reviewer verdict: request changes, no Critical findings, four Important plus three Minor.** Details and reproductions are in REVIEW-FINDINGS.md. No post-review code edits/tests have been made.

Planned grading for the single fix pass:

1. Fix Important 1: explicit identity-safe resolution of ambiguous TCG card names.
2. Fix Important 2: integrate mirror deduplication into published data/counts.
3. Fix Important 3: expose hand-specific branch availability and structured requirements.
4. Fix Important 4: preflight all output constraints and stage builds before replacing a published directory.
5. Regrade Minor 5 as Important when exposing branch status: its metadata would falsely mark normal continuation edges unavailable. Fix together with 3; add a canonical-data regression first.
6. Regrade Minor 6 as Important: SVG truncation removes prerequisites from a standalone study artifact. Preserve every action line using dynamic node heights; test first.
7. Consider Minor 7 Important against the approved import-warning requirement: imported browser decks currently show only a generic legality disclaimer, not size/copy/unknown/snapshot findings. At minimum add structural/copy/unknown warnings and a truthful note that snapshot checking is unavailable; ideally use generated Advanced snapshot data for full import restriction checks. Test before implementing.

### Suggested concrete fix design (not yet implemented)

- Identity: retain `name → candidate IDs` from TCG Omega rows; reusable resolver rejects ambiguity unless a reviewed override chooses an actual candidate. Use it for both role-name lookup and tournament parsing. Current 91 names are unaffected. Reviewer example: Ancient Fairy Dragon IDs 25862681/current and 25862701/pre-errata; dictionary currently picks old text.
- Dedupe: normalize a copied Dataset’s decks with existing `deduplicate_decks()` before publishing/counting; retain combined source IDs and keep unprovenance user sample out of statistics. Do not mutate caller data. Ensure workbook fidelity tests compare to explicitly normalized output when mirrors are supplied.
- Branch UI: `MatchResult.conditionalBranchIds` already exists. Pass the selected match only when a hand is selected; annotate forks in both graph/list, show required extra material, and distinguish card-availability from opponent-response conditions. Normal continuations need no extra recovery requirement.
- Build staging: preflight safe filenames before writes; generate all artifacts in a sibling temp directory, retain only needed cached art, and swap the complete directory only after success, with rollback on rename failure. Test invalid deck ID and an injected generation/write failure against an existing sentinel output.
- SVG: replace `.slice(0,4)` action-line truncation with full wrapping and variable node height shared by layout and export. React node height must follow the layout, and arrows must use the resulting height.
- Import warnings: backend already handles reference checks; browser imports have empty findings. Add a browser validation path and tests for 4-card Main / 4 Droll copies / unknown IDs. Do not label availability or full legality certified.

### Reviewer’s set-aside items to disposition in ledger/final report

- No full current legality or judge certification: intentionally out of scope, keep disclaimers.
- Abbreviated Medius/Token fallback (`trif-medius.json` around line 2316): do not endorse a direct successful Token-shuffle revival. Specify a legal additional-resource/Link continuation or mark it unresolved; source advice itself is not proof.
- Unsupplied video/replays and exhaustive lessons: retain coverage gaps.
- Second database / representative meta: retain evidence gaps.
- Live revalidation: existing work checks cached snapshot, not the website’s current state.
- Artwork rights, full accessibility certification, cross-browser/printer certification: no unsupported claims.
- Fresh tests/audits: executor must rerun after fixes; reviewer did not certify them.

## Commands to resume

Root working directory: `/Users/rarnold/code/side_projects/yugioh_tools`.

```sh
UV_CACHE_DIR=.cache/uv uv sync
UV_CACHE_DIR=.cache/uv uv run pytest -q
UV_CACHE_DIR=.cache/uv uv run ruff check src tests scripts --select F,ANN
UV_CACHE_DIR=.cache/uv uv run python -m yugioh_tools validate
UV_CACHE_DIR=.cache/uv uv run python -m yugioh_tools build
```

From `web/`:

```sh
npm ci --cache ../.cache/npm
npm test -- --run
npm run build
PLAYWRIGHT_BROWSERS_PATH=../.cache/playwright npm run test:e2e
npm audit
```

The browser is already installed under `.cache/playwright` on this device. If restoring elsewhere, run `PLAYWRIGHT_BROWSERS_PATH=../.cache/playwright npx playwright install chromium`. In Zed’s sandbox the bounded Playwright call needed `unsandboxed: true` because loopback binding returned EPERM; no persistent server is necessary. Network grants used PyPI/files.pythonhosted.org, registry.npmjs.org, Konami, Yugiohmeta, YGOPRODeck, and Playwright CDN/storage.googleapis.com. User asked not to be interrupted for permission questions.

## Archive

A portable local progress archive is alongside this file: `yugioh-tools-progress.tar.gz`. It excludes environments, node_modules, installed browsers, build caches and node build output, but includes first-party code/tests/config/lockfiles, canonical data/docs, supplied transcript/sample inputs, raw tournament HTML needed by the authoring recipe, and generated workbook/artwork. It is a **private local backup**, not a publication bundle; it contains supplied transcript material and third-party artwork.

After restoring elsewhere, install dependencies and adjust Omega config as needed. Normal builds work from canonical data without source HTML, transcript processing, or a live Omega database; missing art may be left as placeholders.
