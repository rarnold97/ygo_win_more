# Living Meta Counter Guide Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish a deck-independent competitive counter guide that evolves without rewriting previous editions.

**Architecture:** Consume [02 shared evidence](2026-12-19-02-toon-and-evidence.md) and [01 library](2026-12-19-01-playbook-library.md). Freeze approved material in durable append-only JSON editions, derive a small index and serve dated files through the existing staged static build. Separate tournament frequency from expert advice and mechanics.

**Tech Stack:** Python ≥3.12, uv, Pydantic 2, npm, Node ≥22.12, React 19, TypeScript, Vite, Vitest, Playwright.

**Spec:** [Approved design, §§2, 4, 5 and verification](../specs/2026-12-19-playbook-library-and-meta-counter-guide-design.md)

## Global Constraints

- TCG Advanced only. Normal builds and page visits are offline. No new server, database, background crawling, invented history or inferred win rates.
- Follow `AGENTS.md`; fully annotate Python signatures and locals, no guarded imports or one-use abstractions. Use uv at root, npm in `web/`.
- Preserve user work. Never ship raw transcripts, local paths, cached provider pages or redistributed artwork. No staging, branches, commits, merges or pushes without explicit request. End tasks at reviewed diffs.
- Current is a pointer, not a mutable edition. Keep publication time, evidence cutoff, source retrieval and banlist effective date separate.

## Review Focus

1. Two Trif lessons or conflicting ratings cannot create consensus or a definitive unexplained score (1).
2. Correction, retrospective backfill or failed refresh must not replace the wrong edition (2).
3. Updating today's names, advice, releases or rule versions must not change archived evidence (2–3).
4. Slow requests during Back/Forward must not display the wrong matchup under an edition date (3).
5. Overlapping samples, rule changes or unresolved parents must not yield misleading trend claims (4–5).

---

### Task 1: Prepare a self-contained, deck-independent candidate

**Files:** Create `src/yugioh_tools/meta.py`, `data/research/matchups.json`, `tests/test_meta.py`; update `data/research/advice.json`, `data/research/releases.json`, `data/sources.json`, `data/cards.json`.

**Interfaces:** Consume `Evidence`, `Advice`, `Review`, `Finish`, `eligible_finishes` and `zone_usage` from 02 and `active_banlist(root: Path, on_date: date) -> BanlistSnapshot`. Produce `prepare_meta(root: Path, as_of: date) -> MetaCandidate`, `Matchup(id: str, title: str, parent_id: str, variant_id: str | None, advice_ids: list[str])`, `MetaCandidate` with format, effective date, banlist digest, cutoff, region, reviewed matchups, advice, frozen cards, public citations, normalized observations, methods, gaps and optional report. The first edition can be advice-only.

- [ ] **1. Pin behavior.** `test_cross_deck_only`: `assert 'unchained-veiler' in ids and 'fraktall-impulse' not in ids`; keep opponent-variant conditions. `test_evidence_boundaries` rejects one creator as consensus, unsupported mechanics and unknown source/card IDs. `test_conflicting_ratings`: `assert rating == 'unknown'` while both attributed explanations remain. `test_no_cross_banlist_inheritance` omits expired and unreviewed carryovers. `test_public_projection` excludes raw paths and machine-local file references.
- [ ] **2. Red:** `uv run pytest -q tests/test_meta.py` → missing candidate.
- [ ] **3. Curate reusable knowledge.** Review supported general advice from both the Toon and Medius lessons in `video_transcripts/`, with precise lesson/line or timestamp citations, reviewer, date and constraints. Prioritize Unchained, Pure Toon, Toon Tri-Brigade, Elfnote and Angelechy without claiming a tournament rank. For lesson 40 record lone Veiler before Main Phase ends versus earlier pressure with multiple answers, not Veiler during End Phase. Treat Fraktall sequencing as player-specific. Distinguish official mechanics, expert opinion, observations and independent agreement. Include recognition, board, mistakes, timing and side coverage where evidenced. Preserve unsupported gaps.
- [ ] **4. Build candidate.** Restrict to reviewed advice usable without the player's particular engine, applicable banlist and region, checked releases, resolved citations and eligible observations. Require renewed applicability after banlist changes. Preserve conditions for different opposing variants, directions, windows and number of answers. Freeze minimal supporting card names/text and public reference metadata; no dynamic glossary text in historical views. Do not classify tournament popularity as advice. Use a positive allowlist of public fields.
- [ ] **5. Green:** rerun step 2 plus `uv run pytest -q tests/test_evidence.py tests/test_toon.py` → pass. Inspect cited evidence against the source material, not just the schema.

### Task 2: Publish and preserve immutable editions

**Files:** Create `src/yugioh_tools/editions.py`, `tests/test_editions.py`; modify `src/yugioh_tools/__main__.py`, `src/yugioh_tools/build.py:110-189`, `tests/test_build.py`, `README.md`. Durable output `data/meta/editions/<id>.json`; ignored working candidate `data/cache/meta-candidate.json`.

**Interfaces:** Consume task 1. Produce `MetaEdition`, `MetaIndex`, `publish_edition(root: Path, candidate: MetaCandidate, *, revision: int, kind: Literal['release','correction','backfill'], previous_id: str | None, changes: str, review: Review, published_at: datetime) -> MetaEdition`, `edition_index(root: Path, on_date: date) -> MetaIndex`. Add `build_dataset(..., meta_root: Path | None = None)` as optional keyword alongside `study`. `MetaIndex` holds `current_id: str | None`, `stale: bool`, `editions` (ID, kind, dates, revision, previous ID, changes, digest).

- [ ] **1. Pin behavior.** `test_frozen_history` publishes two cutoffs in one window and one under a later fixture banlist. Mutate working names/notes/rules, clean rebuild and assert `assert old_path.read_bytes() == original`. `test_revision_policy` checks `assert index.current_id == newest.id` after backfill or correcting an older period; reject duplicate IDs, unsafe IDs, invalid predecessor, future publication, unreviewed inputs and tampered digest. `test_refresh_and_publish_failure` asserts `assert previous_site.read_bytes() == before` for partial data and failed staging. `test_no_edition_and_stale` checks empty index and `assert index.stale` when a newer verified list applies.
- [ ] **2. Red:** `uv run pytest -q tests/test_editions.py tests/test_build.py` → missing publisher/index.
- [ ] **3. Define publication protocol.** Add `prepare-meta --as-of YYYY-MM-DD --output data/cache/meta-candidate.json` (offline) and `publish-meta data/cache/meta-candidate.json` (explicit local action). Candidate includes editable publication request fields for revision, kind, previous ID, changes, signed-off Review and digest of reviewed payload. Recompute from reviewed inputs and reject drift. Permit documented advice-only first release; never degrade a statistical edition because a fetch failed. No scheduled writes or publication in `build`/`validate`.
- [ ] **4. Freeze safely.** Use `<effective>--<as_of>--r<positive integer>` with ISO dates, schema version, UTC publication timestamp, method and source versions. Compute SHA-256 of canonical sorted-key UTF-8 JSON payload excluding its digest. Validate all internal references and review, write fully to a temporary sibling and atomically create without replacement. Corrections append a higher revision linked to the same cutoff; backfills and their corrections never become current. Reject broken chains, duplicate IDs, bad digests or filenames. Select highest applicable non-backfill lineage by effective date, cutoff and numeric revision, never publication timestamp; keep latest older link marked stale when superseded. Do not revalidate history against mutable working data.
- [ ] **5. Integrate staged build.** Emit `meta/index.json`, byte-preserved `meta/editions/<id>.json`, `meta-index-schema.json` and `meta-edition-schema.json` inside staging. Build an empty index without durable data. Standalone `--dataset` must not pick up unrelated history. Avoid changing workbook sheets or copying previous generated archive as source. Document exact refresh, prepare, author review, publish, build, backfill and correction sequence in README.
- [ ] **6. Green:** rerun step 2 and `uv run pytest -q tests/test_workbooks.py tests/test_usage_refresh.py` → pass. Exercise the CLI with fixtures under temporary `--data` and `--output`, not fake history in real data.

### Task 3: Navigate current and historical matchup advice

**Files:** Modify `web/package.json`, `web/src/navigation.ts`, `web/src/App.tsx`, `web/src/PlaybookLibrary.tsx`, `web/src/styles.css`; create `web/src/MetaGuide.tsx`, generated `web/src/generated/metaIndex.ts`, `web/src/generated/metaEdition.ts`, `web/e2e/meta.spec.ts`; test `web/src/navigation.test.ts`.

**Interfaces:** Consume `MetaIndex`, `MetaEdition` contracts from task 2. Extend `Route` with `{kind:'meta'; editionId: string; matchupId?: string}`. Produce `metaHref(editionId: string, matchupId?: string): string` and `MetaGuide({index, editionId, matchupId}: {index: MetaIndex; editionId: string; matchupId?: string}): React.JSX.Element`. Use `current` as the stable alias and concrete IDs for permanent links.

- [ ] **1. Pin behavior.** `it('links current and permanent matchups')`: `expect(metaHref('current','unchained')).toBe('#meta/current/unchained')`. Playwright `test('history is independent of the active deck')` selects Meta from `/`, switches edition, reloads and navigates Back/Forward; `await expect(page.getByText('Historical edition')).toBeVisible()` on dated older content. `test('ignores delayed editions')` delays A until after B and asserts `await expect(page.getByText('A only')).toHaveCount(0)`. Cover empty/stale index, missing file, malformed ID and unknown matchup with a recovery link and no silent substitution.
- [ ] **2. Red:** in `web/`, `npm test -- --run src/navigation.test.ts` and `PLAYWRIGHT_BROWSERS_PATH=../.cache/playwright npm run test:e2e -- meta.spec.ts` → missing entry.
- [ ] **3. Wire contracts.** Run `uv run python -m yugioh_tools build` at root. Append both existing `json2ts`-style invocations to npm types, run `npm run types`. Load index independently of guide selection, show a distinct landing entry with cutoff and format, and expose a clear unavailable state without breaking deck access. Fetch only indexed edition IDs and validate returned identity. Abort stale requests and clear previous details on navigation.
- [ ] **4. Render history and matchup pages.** Group by effective date; show cutoff, publication date, changes, revision, backfill/correction and stale badges, source links, permanent link and return to latest. Show opponent and variant, known endboards, windows, priority, rationale, side options by direction, caveats and gaps from frozen data. No selected deck needed. Keep the glossary separate. Support keyboard, mobile and print.
- [ ] **5. Green:** rerun step 2 and `npm run build` → pass. Exercise advice-only navigation with intercepted fixture data, not production backfills.

### Task 4: Compute honest rankings and comparisons

**Files:** Modify `src/yugioh_tools/meta.py`, `src/yugioh_tools/editions.py`, `data/research/engines.json`, `tests/test_meta.py`, `tests/test_editions.py`; create `tests/test_meta_rankings.py`.

**Interfaces:** Consume plan 02 `eligible_finishes` in descending time/ID order. Produce `rank_meta(records: list[Finish], effective: date, as_of: date) -> MetaReport` with `method`, `sample_ids`, `sample_size`, `unranked`, `missing_side`, `event_count`, `rows` (parent ID, finishes, wins, events, share), `zone_usage`, `exclusions`, optional separately sourced field observations. Store this as a versioned optional report in the candidate and edition. Never compute archived tables at page load.

- [ ] **1. Pin behavior.** `test_cap_after_dedup` gives 101 eligible plus mirrors: `assert report.sample_size == 100` and `assert len(report.rows) == 10`. `test_unranked_share` checks `assert report.unranked == 1` and `assert report.rows[0].share == 2/3` for two Toon variants and one unknown. `test_ties_and_coverage` checks wins then ascending stable ID, distinct events, equal timestamps, missing-side denominator, no padding and no entrant-share claim. `test_empty_is_not_zero` verifies missing report displays unavailable; preserve advice-only edition schema compatibility.
- [ ] **2. Red:** `uv run pytest -q tests/test_meta_rankings.py tests/test_editions.py` → missing report.
- [ ] **3. Compute the table.** Review cross-archetype parent signals beyond local guides; corroborate provider labels and quarantine ambiguous assignments as unresolved parents. Apply reviewed eligible sample once: TCG Advanced events with >8 players, top eight, verified window through cutoff, latest 100 after deduplication. Group one parent per finish, count placement 1 wins. Include unknowns in denominator, distinguish below-top-ten from unresolved. Use zone-specific denominator, count a card once per list. Report full field usage only with separate documented field totals. Freeze inputs, methods and rows; recheck aggregates before publication. Preserve 02's uncapped variant results.
- [ ] **4. Green:** rerun step 2 and `uv run pytest -q tests/test_tournaments.py tests/test_meta.py` → pass. Confirm old fixture bytes unchanged; regenerate Python output and npm types.

### Task 5: Expose the matrices, trends and first supported edition

**Files:** Create `web/src/CounterMatrix.tsx`, `web/src/CounterMatrix.test.tsx`; modify `web/src/MetaGuide.tsx`, `web/src/styles.css`, `web/e2e/meta.spec.ts`, `README.md`, `data/research/gaps.md`. Publish only actual reviewed data through task 2.

**Interfaces:** Consume frozen `MetaEdition` and report. Produce `CounterMatrix({edition, category}: {edition: MetaEdition; category: 'hand-trap' | 'board-breaker' | 'side'}): React.JSX.Element` and `comparable(a: MetaEdition, b: MetaEdition): boolean` for trend display and tests.

- [ ] **1. Pin behavior.** `it('keeps unknown distinct from low impact')`: `expect(screen.getByText('Unknown')).toBeVisible()` for an unsupported cell even when usage is high. `it('separates variant answers')` asserts both variant labels and no unconditional rating. `it('suppresses invalid deltas')`: `expect(comparable(a,changedRules)).toBe(false)` and likewise for overlapping IDs/windows, new banlist, missing reports or different cohort/region. `test('opens evidence with keyboard on mobile')` uses Enter, checks `await expect(page.getByText(/Main Phase/)).toBeVisible()` and `expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)` at 390×844. Check print media includes text labels and sources.
- [ ] **2. Red:** `npm test -- --run src/CounterMatrix.test.tsx` and Playwright meta command → missing matrix.
- [ ] **3. Render accessible tables and chart.** Consult `samples/meta_counter_guide_sample.png`, `samples/counter_sample_2.png`, `samples/siding_patterns_1.png`. Show ranked top-finish share, counts, wins, events, exclusions, dates and missing zones without win-rate claims. Render reviewed `preferred / situational / low impact / unknown` as text. Group conditional exceptions by variant/direction. Open exact timing, action, rationale, alternative and sources from each supported cell. Show unranked teaching entries separately. Use contained scrolling, print rules and keyboard focus return.
- [ ] **4. Compare editions honestly.** Show change notes and side-by-side snapshots, labeling overlaps, dates, cohort and rule differences. Numeric deltas only for disjoint like-for-like samples with matching format, region, banlist, cohort definition, classification and method versions. Never imply independent movement from cumulative overlapping data. Do not compute deltas from missing categories.
- [ ] **5. Green:** rerun step 2. Prepare the first real candidate using the verified cutoff, review all sources and digest, and publish explicitly only with supported evidence. If no statistics, label the reviewed first edition advice-only; if no defensible content, leave history empty and document blockers. No synthetic production history. Check clean regeneration and permanent links against published files.
- [ ] **6. Final gate:** from root run `uv run ruff check src tests scripts --select F,ANN`, `uv run pytest -q`, `uv run python -m yugioh_tools validate`, `uv run python -m yugioh_tools build`, local `uv run python -m yugioh_tools extract-art`; in `web/` run `npm test -- --run`, `npm run build`, `PLAYWRIGHT_BROWSERS_PATH=../.cache/playwright npm run test:e2e`. Require green checks, human-readable workbook round trip, original Medius replay and guide isolation, historical fixture byte stability, mobile/desktop review, and no private paths or raw content in generated data. Inspect `git --no-pager diff --check` and status; report source gaps and any unrelated failures separately.
