# Interactive Combo Replays Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Ship Watch, Practice, and Play through handtraps for one real tutorial segment without changing how existing flowcharts and workbooks work.

**Architecture:** Author action sequences on edges of the existing guide graph; validate a separate replay bundle at build time. One deterministic client-side engine drives all three modes. A separate offline catalogue and usage refresh supplies the opponent-hand picker; the replay never calls a third-party site.

**Tech stack:** Existing Python 3.12+, uv, Pydantic, React/TypeScript, npm, Vitest, Playwright and pytest. No new runtime dependencies planned.

**Spec:** [Approved interactive combo replay design](../specs/2026-11-27-interactive-combo-replays-design.md)

## Global constraints

- Work on `feature/interactive-combo-replays`. No commits or branch changes unless requested. Python signatures and locals typed; follow repository DRY rules. Use generated TS contracts, not hand-edited copies.
- No universal ruling engine, random opponent, runtime DuelingBook dependency, or inference of game state from prose. Preserve source, review, legality, partial-coverage and hidden-information boundaries.
- Checkpoint conditions determine progress; exact session state determines rewind. Manual resolution is user-declared, not engine-verified. Five cards total; max three or the lower active Advanced limit.
- Scope rankings to 100 distinct eligible topping TCG Advanced lists since the latest effective list. Counts describe reported inclusions, not probabilities of drawing a card.

## Review focus

1. Rewinding through an interruption must restore the pending search and both hands, not just the field (tasks 2, 7).
2. Same-name copies and converging branches must not force the canonical copy or silently select a branch (task 3).
3. Private cards must not leak via alt text, tooltips, keyboard inspection or pile previews (task 4).
4. Missing sideboards and stale banlist samples must never be reported as certain absences or fresh data (task 6).
5. Workbook reimport, unsupported guides and absent optional art must not break ordinary guide use (tasks 1, 4, 8).

**Execution:** Native execution authorized after plan approval. Completed in the feature worktree; final verification and rulings are recorded in `.superpowers/sdd/2026-11-27-interactive-combo-replays/progress.md`. No commits were requested.

## Execution order and baseline

Implementation preflight (not part of this documentation review): target current `main`, not the original replay base. At review the feature worktree is at `b34b022` and `main` at `c1af43c`; the current guide intentionally publishes no combos. Recheck status and preserve untracked plans, catalogue and source material before any separately authorized branch synchronization. Never regenerate or restore the historical guide over the current one. Verify the Lesson 54 evidence is available before investing in launch content; if unavailable, the engine can be tested with fixtures but the tutorial cannot ship.

Tasks 1–4 form the replay path. Tasks 5–6 form the independently testable catalogue/ranking path. Task 7 joins them; task 8 verifies the integrated release. From the worktree root run `uv sync --locked`, `uv run pytest -q`, `uv run python -m yugioh_tools build`; in `web/` run `npm ci`, `npm test -- --run`, `npm run build`. Record baseline failures separately. All npm commands below run in `web/`. Each numbered task is a red/green cycle; do not proceed on a newly failing regression.

### 1. Ship the optional graph contract without changing workbook ownership

**Files:** create `src/yugioh_tools/replays.py`, `tests/test_replays.py`; modify `src/yugioh_tools/build.py`, `src/yugioh_tools/__main__.py`, `web/package.json`. Generate `web/src/generated/replay.ts` from `web/public/generated/replay-schema.json` alongside the existing content contract.

**Interfaces:** `ReplayBundle` owns `replays`, keyed by `(guide_id, combo_id)`; `load_replays(root: Path, dataset: Dataset) -> ReplayBundle` reads `data/replays/*.json`. `build_dataset` takes an optional keyword-only replay bundle; emit `replays.json` and its schema in the existing staging directory. Keep `Dataset`/workbook sheets unchanged. A standalone `--dataset` must not accidentally pick up another guide's local annotations.

- [x] Write `test_optional_bundle_and_invalid_graph`: absent directory → empty bundle; unknown combo/card/step/branch, duplicate instance, invalid slot, cycle, unreachable node or empty predicate → named validation error. `test_workbook_not_replay_authority`: an ordinary import/export still round-trips; editing a workbook never deletes sidecars.
- [x] Red: `uv run pytest tests/test_replays.py tests/test_workbooks.py -q`; confirm new assertions fail for the absent replay contract.
- [x] Define `ReplayDefinition`, `BoardState`, discriminated `ReplayAction` and `Condition` records. Keep instance ID separate from numeric card ID. Record ordered piles, controller/owner, slot, visibility/position, host/material order, usage/locks, phase, ordered chain links, activation costs, resolving cursor and post-chain events. Opening instances may represent unspecified non-engine cards without a passcode. Require explicit partial/unknown information; use step IDs for checkpoint keys, existing branch IDs for edge keys and a distinct start edge. Retain branch prerequisites, coverage label and source references. Validate graph shape in Python; verify action semantics with the TS engine (task 8), not a second rules implementation.
- [x] Green: run the same pytest command, then build content and run `npm run types`; confirm replay declarations are generated even for an empty bundle.

### 2. Deterministic board actions and Watch history

**Files:** create `web/src/replay/engine.ts`, `web/src/replay/engine.test.ts`. Consume generated `ReplayDefinition`, `ReplayAction`, `BoardState`.

**Interfaces:** `applyAction(state: BoardState, action: ReplayAction): BoardState` returns a new board or throws a descriptive rejection without changing input. `watchRoute(replay: ReplayDefinition, branchIds: string[]): WatchFrame[]` yields opening and post-action frames with source step, available choices and pause reason. Include a pending window before effect resolution; do not combine activation and resolution into one irreversible move.

- [x] `test('rewind before resolution')`: compare the entire saved pre-response board after stepping back; material order, hand, pending action and spent flags must match. `test('explicit route at fork')`: no selected branch → stop at fork; selected path → only its frames; same inputs → same frames. Occupied slot or detach from wrong host → rejection and unchanged input.
- [x] Red: `npm test -- --run src/replay/engine.test.ts`.
- [x] Implement the finite action vocabulary (move, summon/set, position, activate, resolve, attach/detach and resource/lock updates). Check references and structural constraints before committing. Test that four unspecified cards count toward hand size and can pay a generic discard; they cannot satisfy a typed cost, activate an invented effect, or bind to a named extender. Model public/hidden objects without inventing a draw. Seeking selects existing frames; previous never guesses inverse effects.
- [x] Green: rerun engine tests and check deep equality of initial and restored states.

### 3. Practice graph matching, deviations and recovery

**Files:** create `web/src/replay/practice.ts`, `web/src/replay/practice.test.ts`. Consume `applyAction` and typed graph records.

**Interfaces:** `startPractice(replay: ReplayDefinition, opening: BoardState): PracticeSession`; `advancePractice(session: PracticeSession, command: PracticeCommand): PracticeSession`. Commands: submit action, choose candidate checkpoint, undo, return to last match. Expose status, candidate IDs, hint, expected intermediate action and named anchor to UI. Store board **and** progress per history entry.

- [x] `test('rejoin by facts')`: off-line move is retained, equivalent spare copy/irrelevant slot can match, wrong required slot/material/spent effect cannot. Manually moving a card cannot set `search resolved`. A valid intermediate action is not an off-line warning.
- [x] `test('recover across a merge')`: on a labeled test-only graph, play two distinct paths into their common checkpoint; separately, two eligible matches → two choices and unchanged board; gated interruption branch cannot be chosen without its fact. Return restores actual anchor with incidental differences; Undo instead restores the preceding move and its former anchor. Initial anchor is the opening state.
- [x] Red: `npm test -- --run src/replay/practice.test.ts`.
- [x] Implement guarded downstream traversal, including recovery to the same checkpoint; evaluate predicates after completed actions, never mid-chain. On a failed condition show “Tutorial checkpoint not matched,” not “Illegal play.” At a documented stop show “No documented continuation from this position”; allow moves, recovery and Return. Bind hints to eligible live instances. Keep Watch cursor and Practice history independent. A rejected command never advances history.
- [x] Green: rerun practice and engine tests together.

### 4. Board, inspector and Watch/Practice controls

**Files:** create `web/src/replay/ReplayView.tsx`, `web/src/replay/ReplayBoard.tsx`, `web/src/replay/ReplayView.test.tsx`; modify `web/src/App.tsx`, `web/src/ComboView.tsx`, `web/src/styles.css`. Reuse `CardTile` or its existing art/text fallback convention for public cards.

**Interfaces:** `ReplayView({ replay, cards }: { replay: ReplayDefinition; cards: Card[] })`; extend with catalogue in task 7. App loads optional replay content; ComboView selects coverage by guide **and** combo. Board consumes the current frame/board, not engine internals.

- [x] Assert five Main Monster and five Spell/Trap slots per side, Pendulum labels on outer slots, two shared Extra Monster Zones, correct Field/Deck/Extra/GY/banished piles, hand, materials and face-down/defense states. Selecting visible art opens effect text without changing board. Hidden card name must not appear in rendered markup or inspector. Failed art shows readable name for visible cards only.
- [x] Assert Watch starts paused, Previous/Next navigate actions, Play stops at fork/end, Pause/restart/step seek work. Exercise off-line play with keyboard-only card/action/target selection, hint, Undo and Return. No replay record → existing list/graph/checklist only. Test switching combos cancels timers and never leaks sessions.
- [x] Red: `npm test -- --run src/replay/ReplayView.test.tsx`.
- [x] Render mode controls, named zones, hand and accessible pile viewer; put inspector beside the field on desktop and below on narrow screens. Keep action explanation distinct from card text. Use real buttons for selection, actions and route choices. Keep print/export paths unchanged.
- [x] Green: rerun new view tests and `npm test -- --run src/ComboView.test.ts`.

### 5. Offline legal catalogue and opponent-hand selection

**Files:** include `docs/yugioh-hand-traps-post-october-2026.md` verbatim from main if still absent; create `data/handtraps/catalogue.json`, `src/yugioh_tools/handtraps.py`, `tests/test_handtraps.py`, `web/src/replay/hand.ts` and `web/src/replay/hand.test.ts`. Integrate with replay bundle schema/build and existing Omega extraction, not with workbook card ownership.

**Interfaces:** `HandtrapEntry` has canonical card identity, display name, text/art reference and active copy limit. `load_handtraps(root: Path, banlist: BanlistSnapshot) -> list[HandtrapEntry]`; `validateHand(ids: number[], catalogue: HandtrapEntry[]): string | null` is shared by setup and session start. Opponent hand cards become real instances on the opening board.

- [x] Assert the dated catalogue reconciles to the checklist's 364 distinct non-forbidden names; exclusions and discussion examples are not entries. Check a Limited card caps at 1, Semi-Limited at 2, unrestricted at 3, and forbidden at 0. Fixture selection: five legal cards accepted; sixth, fourth copy, unknown ID, or second Limited copy rejected.
- [x] Red: `uv run pytest tests/test_handtraps.py -q`; `npm test -- --run src/replay/hand.test.ts`.
- [x] Normalize names with existing banlist/research tools, reconcile passcodes against Omega, explicitly review ambiguous or missing matches; do not drop cards silently. Cache reviewed text/identity for offline builds, include catalogue IDs in art extraction, keep artwork locally generated. Apply current banlist at build, not just October checklist markings. Preserve the original separately authored checklist in main.
- [x] Green: rerun both suites; build a fixture without local Omega installed and verify a visible card still has text/name.

### 6. Refresh a reproducible usage snapshot from bulk decklists

**Files:** create `src/yugioh_tools/handtrap_usage.py`, `tests/test_handtrap_usage.py`, `tests/fixtures/handtrap-usage.json`, `data/handtraps/usage.json`; extend the existing CLI and `docs/source-policy.md`.

**Interfaces:** `rank_usage(records: list[DeckUsageRecord], catalogue: list[HandtrapEntry], effective: date, as_of: date) -> UsageSnapshot`. Snapshot stores retrieval time, banlist, range, list IDs/URLs, sample size, missing-side count and per-card Main/Side/either counts. Expose `uv run python -m yugioh_tools refresh-handtrap-usage`; use a dated local snapshot in the build.

- [x] Fixture: split copies → Main 1, Side 1, either 1; duplicate list across pages → still 1. Exclude Genesys even with `ocg=false`, OCG, incomplete/illegal flags, non-topping results, and pre-banlist event uploaded later. Verify same-date ties, small samples, missing Side and failed refresh preserving last good file.
- [x] Red: `uv run pytest tests/test_handtrap_usage.py -q`.
- [x] Query the public `/api/v1/top-decks` endpoint with explicit flags, cutoff, descending result date and stable ID; validate event date/format/placement on returned records. Page until 100 verified distinct results or exhaustion; do not substitute an upload date. Use latest effective, not future, local Advanced list; record source/cutoff. Set timeout and bounded requests, stop on repeated pages/rate limit, and replace the snapshot atomically only on success. No web requests in CI tests or normal builds.
- [x] Green: rerun fixture tests. Run the opt-in refresh once for initial coverage and inspect dates, IDs and counts. Sort by distinct inclusion then name. Assert “Reported in N of M recent topping TCG lists” using the actual denominator (including M < 100), plus separate Main/Side counts. Same-list refresh failure → dated last good sample. Banlist rollover → immediately apply new eligibility/limits and discard old-format ordering even if the new sample is empty; show searchable alphabetical entries and the reason until a qualifying sample exists.

### 7. Play through handtraps: timed opponent input and manual resolution

**Files:** create `web/src/replay/HandtrapControls.tsx`, `web/src/replay/handtrap-mode.test.tsx`; extend `ReplayView.tsx`, `practice.ts` and `engine.ts`. Consume tasks 1–6; share Practice controls rather than forking the engine.

**Interfaces:** Extend `PracticeCommand` for pass, add response, resolve chain and manual declaration. Save exact state before each committed move (including both hands, activation costs, chain and progress). Distinguish costs/targets committed at activation from effects applied on resolution. Canceling an unconfirmed dialog changes nothing. Record manual outcomes with provenance, not as verified rulings.

- [x] Test **Play through handtraps** setup limits, search, usage and remaining opponent hand. Wait at windows for **Pass** or **Opponent plays handtrap**. On “Search activated — before it resolves,” automate Ash: negate the search effect, no Peacock added, no after-addition window. Before the first qualifying addition Droll is visible but disabled: “No card has been added from the Main Deck yet.” No manual override for a known contradiction.
- [x] Without Ash, verify Peacock enters hand; only after the entire chain finishes show “Card added — after resolution.” Automate Droll: Peacock stays, later Main Deck additions that turn are blocked. Show pending links in activation order, accept eligible responses until **Resolve**, then resolve last to first. No new links or progress matches while inspecting intermediate resolution frames.
- [x] For unmodeled interactions show text and **Resolve manually**: declare costs, targets, outcomes and restrictions, no automatic discard. Cancel is nonmutating; confirmed **Manually resolved** history survives a checkpoint rejoin. Test Undo and Return across activation and resolution; both restore the correct hands, chain, restrictions and progress. No scripted branch required to continue off-line.
- [x] Red: `npm test -- --run src/replay/handtrap-mode.test.tsx`.
- [x] Implement the picker, explicit response windows, automated Ash/Droll and manual declarations using the shared engine. Distinguish **blocked**, **supported**, and **manual** eligibility. Never mark the effect resolved because a card was merely selected.
- [x] Green: run all replay Vitest tests.

### 8. Author one playable tutorial and verify the release

**Files:** update `data/guides/trif-medius.json` and `data/sources.json` for a new reviewed combo; create `data/replays/trif-medius--lucina-to-theorealized-medius.json`, `web/src/replay/authored.test.ts` and `web/e2e/replay.spec.ts`. Update `web/e2e/guide.spec.ts`, `docs/content-authoring.md` and `README.md`. Keep the historical `lucina-last-resort` graph under test fixtures only; its Droll stop is not a recovery.

**Publication gate:** Verify Lesson 54 lines 299–308 in `video_transcripts/trif_gaming_medius_power_patron_master_class_post_october_banlist.md`, relevant TCG card text/release and latest effective banlist. Record citations and distinguish narrated actions from details supplied by card text. Tournament lists support inclusion only. If a cost, target, zone, timing window or board result remains materially ambiguous, leave the segment unpublished; do not substitute a historical line or weaken the release test.

- [x] Red: require the reviewed guide/sidecar pair `trif-medius/lucina-to-theorealized-medius` and traverse every authored edge from its incoming board. Use actual source step IDs from the new guide, not old historical IDs. Retain no-combo behavior coverage using an empty-guide fixture instead of expecting zero current routes once this one passes review.
- [x] Author **Lucina alone → Theorealized Medius**. Opening: Lucina plus four unspecified non-engine cards. Lucina finds Peacock; Normal Summon Peacock, skip its Level effect and make Strelitzia; Peacock searches Fortuna. Summon Fortuna to center; place Rhapsodia face-up. Link Strelitzia and Fortuna into Purification without taking the revival lock; Purification adds Theorealized Medius. Stop there. Do not port the historical Droll branch.
- [x] Assert endpoint facts: Purification on field, Rhapsodia face-up, Peacock in GY, Normal Summon spent and Purification’s search resolved adding Theorealized Medius, now in hand. Directly moving Medius must fail; unspecified-card order is irrelevant. Run the entire uninterrupted opening to this checkpoint before publication.
- [x] In Playwright, make a harmless legal deviation on the real tutorial (e.g., different non-required Spell/Trap slot for Rhapsodia after checking the line) and rejoin without snapping the board. Distinguish it from the test-only convergence case in task 3. Exercise Watch, Practice and manual interruption at desktop/narrow sizes. Explain source and coverage boundaries, sidecar authoring and usage snapshot maintenance in the author docs.
- [x] Green (root): `uv run pytest -q`; `uv run ruff check src tests scripts --select F,ANN`; `uv run python -m yugioh_tools validate`; `uv run python -m yugioh_tools build`.
- [x] Green (`web/`): `npm test -- --run`; `npm run build`; `npm run test:e2e`. Confirm a non-replay combo fixture still supports flow/list, workbook, and SVG; verify the populated tutorial using local Omega art when available. Report unavailable assets/browser prerequisites separately from passing tests.
