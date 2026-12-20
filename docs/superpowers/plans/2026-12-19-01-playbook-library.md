# Playbook Library Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the first-guide default with a searchable library and isolate deck study sessions without breaking Medius bookmarks.

**Architecture:** Extend the existing Dataset with explicit membership and variant metadata. Keep a single hash-aware React shell and key the study subtree by guide; keep global tools independent. Use a synthetic second guide in tests until plan 02 supplies Toon.

**Tech Stack:** Python ≥3.12, uv, Pydantic 2, openpyxl, npm, Node ≥22.12, React 19, TypeScript, Vite, Vitest, Playwright.

**Spec:** [Approved design, §§1, 3 and verification](../specs/2026-12-19-playbook-library-and-meta-counter-guide-design.md) · Next: [02 Toon and evidence](2026-12-19-02-toon-and-evidence.md) then [03 Meta Counter Guide](2026-12-19-03-meta-counter-guide.md).

## Global Constraints

- TCG Advanced only. Normal builds and page visits are offline. Local selective Omega artwork stays local.
- Follow `AGENTS.md`: annotate Python signatures and locals; no guarded imports, one-use abstractions or new dependencies. Use uv from root, npm from `web/`.
- Inspect `git --no-pager --no-optional-locks status -sb` and the current diff before execution. Preserve edits to `web/src/App.tsx`, `web/package.json`, Vite and `web/src/duelingbook/`. No branch, staging, commit, merge or push without a new explicit request. Each task ends at a reviewed diff instead of a commit.
- Do not run `scripts/prepare_content.py`. Never ship transcripts, cached pages or machine-local paths. Regenerate types; do not hand-edit them.

## Review Focus

1. A workbook with two guides and the same combo ID must reimport without cross-linking steps (1).
2. Removing a mirrored deck must not orphan the guide that referenced the discarded ID (1).
3. Broken artwork and a whitespace-only search must leave usable links (2).
4. A malformed or unknown deep link must not open the first guide (2).
5. A glossary detour must preserve the hand; a different deck must not inherit it or old practice (3).

---

### Task 1: Give the dataset explicit membership

**Files:** Modify `src/yugioh_tools/models.py` (Deck, Combo, Guide, Finding, Dataset), `src/yugioh_tools/research.py:10-36`, `src/yugioh_tools/build.py:40-123`, `data/guides/trif-medius.json`, `data/sources.json`; test `tests/test_build.py`, `tests/test_models.py`, `tests/test_workbooks.py`.

**Interfaces:** Consume `load_dataset(root: Path) -> Dataset` and `import_workbook(path: Path) -> Dataset`. Produce `Guide.deck_ids: list[str] | None`, `aliases: list[str]`, `variants: list[Variant]`, `Variant(id: str, title: str, aliases: list[str], summary: str)`, `Deck.variant_id: str | None`, `Combo.variant_ids: list[str]` (empty = shared), `Finding.guide_id: str | None`. Keep human `variant` labels. Extend `deduplicate_decks(decks: list[Deck], *, redirects: dict[str, str] | None = None) -> list[Deck]`.

- [ ] **1. Pin behavior.** `test_explicit_membership` asserts `set(medius.deck_ids) == {'lou','hank','alexander','user-sample'}` and `medius.hero_cards[0] == 97556336`. `test_unknown_membership` uses `pytest.raises(ValueError, match='Unknown deck')`; reject duplicate memberships, duplicate variant IDs, invalid route tokens and unknown applicable variants. `test_mirror_membership` extends the existing mirror fixture: `assert published.guides[1].deck_ids == ['original']` and `assert dataset.guides[1].deck_ids == ['mirror']`. `test_two_guide_roundtrip` uses equal combo IDs and different steps: `assert import_workbook(path) == dataset`.
- [ ] **2. Red:** `uv run pytest -q tests/test_models.py tests/test_build.py tests/test_workbooks.py` → new attributes/validation missing.
- [ ] **3. Implement contracts.** Add fields above with backward-compatible defaults. `None` only grants implicit all-decks access for legacy single-guide input; multiple guides require explicit memberships, including `[]`. Use URL-safe IDs. Keep v1 sheets: `content_tables` already serializes additional model fields. Set Medius membership; replace absolute Omega source path in canonical data with a portable source description, retaining provenance.
- [ ] **4. Reconcile published copies.** Populate redirects during deduplication, map/de-duplicate memberships on the copied dataset and validate again before staging. Qualify combo findings by guide, not just combo ID. Do not mutate input or turn a user sample into a tournament list.
- [ ] **5. Green:** rerun step 2 → all pass. Run `uv run python -m yugioh_tools build` then `npm run types` in `web/` → exit 0; inspect `web/src/generated/content.ts` changes and `git --no-pager diff --check`.

### Task 2: Land on the library and resolve stable URLs

**Files:** Create `web/src/PlaybookLibrary.tsx`, `web/src/navigation.ts`, `web/src/navigation.test.ts`, `web/e2e/library.spec.ts`; modify `web/src/App.tsx:18-215`, `web/src/styles.css`, `web/e2e/guide.spec.ts`, `web/e2e/glossary.spec.ts`, `web/e2e/replay.spec.ts`. Preserve `web/e2e/duelingbook.spec.ts`.

**Interfaces:** Consume generated `Guide`, `Card`, `Dataset`. Produce `parseRoute(hash: string): Route`, `guideHref(id: string, section: string, variantId?: string): string`, `PlaybookLibrary({guides, cards}: {guides: Guide[]; cards: Card[]}): React.JSX.Element`. Discriminant `kind`: `library | guide | glossary | duelingbook | missing`; guide has `id, section, variantId?`. Plan 03 adds `meta`.

- [ ] **1. Pin behavior.** `it('preserves bookmarks')`: `expect(parseRoute('#combos')).toEqual({kind:'guide',id:'trif-medius',section:'combos'})`; `expect(guideHref('toon','combos','tri-brigade')).toBe('#guide/toon/combos/tri-brigade')`. `test('searches deck and variant aliases')` intercepts content with two guides and missing art: `await expect(page.getByRole('link',{name:/Toon/})).toHaveCount(1)` after `  tRi-BrIgAdE `; spaces restore both, junk yields “No matching playbooks” and Clear. `test('invalid deep link')`: `await expect(page.getByRole('link',{name:'Back to library'})).toBeVisible()` for unknown guide/section/variant and `#guide/%ZZ/overview`; no Medius fallback.
- [ ] **2. Red:** in `web/`, `npm test -- --run src/navigation.test.ts` → missing module; `PLAYWRIGHT_BROWSERS_PATH=../.cache/playwright npm run test:e2e -- library.spec.ts` → no filter.
- [ ] **3. Implement navigation.** Empty hash and `#library` open the library; accept legacy known section hashes for Medius, `#glossary` and `#duelingbook` unchanged. Validate resolved sections/variants against loaded data. Use decoded section ID for scroll targets, not the entire hash; update brand, sidebar, hero, picker and internal links consistently. Keep skip links local. Let global tools work without selecting a guide.
- [ ] **4. Render the library.** Use `hero_cards[0]` and existing artwork convention with error fallback, keyboard-visible links, labeled filter over titles/aliases/variants, clear/no matches and responsive layout. Include glossary and Toon replays links on the landing page. Avoid dead links to unpublished content. Route existing guide-only e2e starts through `/#overview`, synthetic fixture through `/#guide/other/overview`, or select the tile explicitly. Preserve legacy navigation assertions and history restoration.
- [ ] **5. Green:** rerun step 2 and `npm run build` → pass. Verify keyboard activation, reload and Back/Forward at 390×844 and desktop; `git --no-pager diff --check` → clean.

### Task 3: Isolate study state and evidence

**Files:** Modify `web/src/App.tsx`, `web/src/ComboView.tsx:55-99`, `web/src/DeckView.tsx:6-73`, `web/e2e/library.spec.ts`; create `web/src/guideScope.ts`, `web/src/guideScope.test.ts`.

**Interfaces:** Consume task 1 fields and task 2 Route. Produce `guideScope(data: Dataset, guide: Guide, findings: Finding[]): {decks: Deck[]; sources: Source[]; findings: Finding[]; tournamentCount: number}` and `ComboView` prop `guideId: string`. Keep `matchCombos(hand, deck, guide, mode, cards)` and guide+combo replay lookup intact.

- [ ] **1. Pin behavior.** `it('scopes evidence')`: `expect(medius.tournamentCount).toBe(3)` and `expect(other.decks).toEqual([])` with explicit empty membership. Assert no foreign citations or same-ID findings. `test('isolates practice and preserves glossary return')` seeds legacy `practice:<version>:<combo>`: `expect(await page.evaluate(() => localStorage.getItem('practice:toon:1:shared'))).not.toBe(oldProgress)` after switching. Assert same-guide glossary Back keeps search, hand and scroll, and switching guides clears hand, modal, comparison and replay even for identical route IDs.
- [ ] **2. Red:** `npm test -- --run src/guideScope.test.ts` and Playwright library command above → missing scope and state leakage.
- [ ] **3. Apply scope.** Compute reachable sources from guide sections, combos/steps, referenced cards and member decks. Use only member decks, guide findings and distinct tournament-sourced lists for count, comparison, matching and deck views. Render actual dates. Keep global glossary on the full catalogue. Show a real empty state with import available but no fake export. Label combined XLSX downloads “All guides”.
- [ ] **4. Preserve state boundaries.** Key study state by guide ID, not section. Keep owner mounted across same-guide tool detours, handle direct tool entry and Back/Forward independently. Use `practice:<guide>:<version>:<combo>`; read the legacy key only for Medius when the new key is absent. Leave legacy progress intact, tolerate denied storage. Re-key combo and replay on guide/route changes.
- [ ] **5. Green:** `uv run pytest -q`, `uv run python -m yugioh_tools validate`, `uv run python -m yugioh_tools build`; in `web/` run `npm test -- --run`, `npm run build`, `PLAYWRIGHT_BROWSERS_PATH=../.cache/playwright npm run test:e2e`. Require passing tests, both Lucina routes and existing glossary/replay entry points. Inspect diff for unrelated changes before plan 02.
