# Combo Tree Legality Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task through the controller's existing dispatch workflow. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Export two concrete combo-tree examples, exercise their exact exported bytes in the native 3D engine, and prevent unchecked or illegal gameplay from being exported as engine-checked lessons.

**Architecture:** Use the existing MDPro3 `LessonDuel` and its actual core prompts as the legality authority. A package-local stdin validator replays every supported variant independently; the loopback server exposes its result to the Designer. Immediate editor feedback covers known catalog/setup errors, while incomplete or unsupported work remains explicitly saveable as a draft.

**Tech Stack:** React/TypeScript, Python/Pydantic and the existing local HTTP server, C#/MDPro3/ocgcore, installed Unity 6000.0.24f1 tooling; UV and NPM.

**Spec:** Controller dispatch quoting the user's request to add combo-tree export/native tests and prevent illegal cards, combos, sequencing and effects. Context: `docs/superpowers/plans/2026-12-26-interruption-lessons.md`, `docs/interruption-lessons.md`, and repository `AGENTS.md`. No separate new product spec exists.

## Global Constraints

- Work in `.worktrees/interruption-lessons`; preserve its existing uncommitted work and approved desktop/branch design.
- Python signatures and local variables require type annotations; use Pydantic for validation. UV manages Python; NPM manages JavaScript. No dependency additions are required.
- Reuse functions only where logic is shared; do not introduce a second rules engine or a JavaScript normal-summon counter.
- Engine validation is distinct from schema validation, publication status and historical/format banlist legality. This change does not establish current tournament legality or impose a 40-card minimum on training setups.
- Saving a draft never asserts native readiness. Preserve `changed()` recording invalidation, revision behavior and unresolved-intent workflows.
- Never silently ignore a variant, unsupported action, authored effect, target, material, cost or timing constraint to obtain a passing result.
- Only the final implementation's actual test/run results may update native readiness evidence. Existing evidence is not proof for newly exported bytes.

## Review Focus

- A legal first variant must not mask an illegal second variant; Task 1 tests aggregate failure and independent duel state.
- Editing during validation must not download an older checked snapshot as the new document; Task 3 tests stale responses.
- An offered activation must not validate arbitrary authored effect text; Task 1 binds effect identity.
- Missing native dependencies, an unsupported prompt or a crashed helper must not become success; Tasks 1–2 test fail-closed behavior.
- Offline and partial drafts must remain editable and saveable without acquiring an engine-checked label; Task 3 tests both modes.

## Status, scope and current-state map

**Status:** READY for ordered implementation. Controller reports the native probe now runs after correcting `libMonoPosixHelper` lookup; reproducible packaging remains Task 1's acceptance gate.

**Mode and artifact:** create; input is the dispatch and context plan above; output is this file.

**Objective and non-goals:** Check gameplay represented by the existing supported native runtime and verify two real exports. Do not redesign the graph, implement every card/prompt, add live prefix-based action menus, migrate lesson schema, publish all private drafts, or implement a banlist service. Unsupported gameplay must receive an honest unsupported result rather than be declared illegal or valid.

**Current-state map:**

- `web/src/lessons/Designer.tsx`: `edit`, `update`, `availableCopies`, card/effect controls and `exportDoc`; export currently calls `parseLesson` then downloads without engine checks.
- `web/src/lessons/graph.ts`: `changed` invalidates recordings; `addBranch`/`duplicateLine` manage variants. `document.ts` validates the portable contract, not Yu-Gi-Oh rules.
- `src/yugioh_tools/lessons.py`: `parse_lesson`/`LessonDocument.validate_graph` enforce structure, reachability and variant copy references while allowing incomplete drafts.
- `src/yugioh_tools/duel/practice.py`: `Practice`, `PracticeError`, package/resource checks and digest-bound native evidence. `duel/__main__.py` owns same-origin `/api/practice/launch` and existing request limits.
- `engine/mdpro3/files/Assets/Scripts/MDPro3/Duel/LessonDuel.cs`: constructs an actual duel; `Pump` exposes engine choices; `Choose`, `Retry`, `View` permit bounded guided replay. Currently rejects variant-specific setups and ambiguous same-variant continuations. Idle activation matching checks the offered description but does not compare the authored effect string.
- `engine/mdpro3/files/Assets/Tests/Editor/Lessons/LessonPracticeTests.cs`: real Lucina tutorial/Ash/Droll and Herald integration tests already exist. Extend them rather than duplicating their fixture-driving logic.
- `data/practice/tutorial-lucina-peacock.ygolesson`, `lucina-ash.ygolesson`, `lucina-droll.ygolesson`: known native examples. Existing validation evidence and `native.json` refer to existing bytes only.

**Decisions and assumptions:** Controller approved `POST /api/practice/validate` with the raw lesson document as its JSON body and `{valid: boolean, reason?: string}` response. A fixed package `validate-lesson` executable consumes JSON on stdin. Validate all variants sequentially in fresh native sessions. Keep currently unsupported variant setups/ambiguous paths unsupported in this increment; do not flatten them into apparently equivalent supported documents. An engine check does not promote `status` to `playable` or manufacture recording data. UI draft saving is an explicit separate action.

## Task ledger

### Task 1: Make native validation reproducible and authoritative

**Dependencies:** none. **Owner files:** new reproducible helper sources/build instructions under `engine/mdpro3/validator/`; modify `engine/mdpro3/files/Assets/Scripts/MDPro3/Duel/LessonDuel.cs` and `engine/mdpro3/files/Assets/Tests/Editor/Lessons/LessonPracticeTests.cs`; update `engine/mdpro3/README.md`. Private compiled artifacts belong outside tracked source.

**Interface:** `<configured-package>/validate-lesson` accepts one raw UTF-8 `.ygolesson` JSON document on stdin and emits exactly one JSON result to stdout. Diagnostics go to stderr. Success is exit 0 plus `valid:true`; a supported invalid/unsupported document returns `valid:false` and a short reason naming the variant and failing step when known. Infrastructure failure must never produce success.

- [ ] Add regression cases before implementation: valid tutorial and Ash; unknown card/script; forged activation effect; card referenced from the wrong variant; reversed/invalid action order; two normal summons without a granting effect; valid first variant followed by invalid second; independent variants each performing one legal normal summon. Assert invalid results occur without mutating sibling replay state.
- [ ] Package the working probe using installed Unity Mono and the verified MDPro3 assemblies. Preserve its corrected native-library search path, including `libMonoPosixHelper`. Use only fixed server/package configuration for assembly and data locations, never document-supplied paths. Document rebuilding after overlay changes so a stale assembly cannot silently validate new semantics.
- [ ] Parse with `LessonDocument.Parse`, preflight supported authored constraints, then construct/dispose one `LessonDuel` per variant. For each current prompt, try its offered choices using fresh `PromptId`; after a held mismatch, call `Retry` before another choice. A held mismatch must preserve state. No accepted choice, native error, unsupported path or unresolved intent produces `valid:false`.
- [ ] Bound stdin to the existing 1 MiB document limit, stdout to 64 KiB, each variant to 2,000 prompt attempts and the helper invocation to 30 seconds. Exceeding a bound reports an unavailable/incomplete check, never success. Require `View.Complete`, empty `View.Error` and the existing verified final-field outcome for every variant. The maximum document/variant limits continue to come from the portable schema.
- [ ] Close the effect loophole: match an authored activation to the exact engine description identity, not merely the copy's first offered effect. Preserve existing fixture aliases (`search`, `hand effect`, `negate activation`) only through explicit mappings to their already-supported card/effect identities; reject unknown aliases. Canonical engine description identifiers may use the existing string `effect` field, without a schema addition. Reject populated authored constraints the runtime cannot check instead of ignoring them.
- [ ] Leave normal-summon availability to the actual prompt. Add a matcher-level regression showing a second normal summon is accepted when the engine offers it; the live two-normal negative case must fail because the second choice is absent. Do not claim a live additional-summon card is supported without exercising it.
- [ ] Run the helper on both positive fixtures and the illegal mutations, and run Unity EditMode `LessonPracticeTests` plus the existing lesson suite. Expected: both baseline examples complete; every negative remains non-valid; prior Herald/Ash/Droll behavior passes. If the helper cannot reproduce the probe in a clean process, stop this dependency chain and report the concrete failure.

### Task 2: Expose bounded same-origin validation

**Dependencies:** Task 1's stdin/stdout contract. **Owner files:** `src/yugioh_tools/duel/practice.py`, `src/yugioh_tools/duel/__main__.py`, `tests/test_practice.py`.

**Interfaces:** add `ValidationResult(BaseModel)` with strict `valid: bool`, optional bounded `reason: str | None`, extra fields forbidden; `Practice.validate(self, document: bytes) -> ValidationResult`. `POST /api/practice/validate` accepts the document itself, not a path or executable argument.

- [ ] Write tests for a valid response, gameplay rejection, malformed document/result, nonzero exit even with claimed success, missing executable, timeout, foreign/missing Origin, invalid Host, oversized body, GET refusal, and concurrent requests. Assert rejected requests never spawn the helper.
- [ ] Reuse existing host/origin/JSON protections and `parse_lesson`; allow this route the document's 1 MiB limit without relaxing smaller command-route limits. Invoke the fixed configured executable with `shell=False`, bounded captured output and a deadline. Serialize validation work with an owned lock; return 409 for an already-running validation, 503 for unavailable infrastructure and 504 for timeout. Return 200 with `valid:false` for a completed negative check.
- [ ] Return only validated result fields and bounded actionable error text, never native dumps. Terminate/reap timed-out work; no cached success survives changed lesson bytes. Do not alter launch authorization or write readiness evidence from this endpoint.
- [ ] Run `uv run pytest tests/test_practice.py tests/test_duel_host.py tests/test_lesson_contract.py -q`. Expected: new boundary tests and existing launch/duel behavior pass.

### Task 3: Add honest editor feedback and checked export

**Dependencies:** Task 2 API. **Owner files:** `web/src/lessons/Designer.tsx`, `Designer.test.tsx`, `DesignerReview.test.tsx`; `studio.css` only if needed. Keep helpers local unless reused.

**Interfaces:** `exportDoc` becomes asynchronous and validates the exact serialized snapshot before calling `downloadFile`. A separate `Save draft` action preserves the current schema-only portable-save behavior. Both still produce `.ygolesson`; labels and status distinguish assurance, not filename extensions.

- [ ] Add tests before behavior changes: checked export downloads only after `valid:true`; negative/error/missing validator never downloads; repeated clicks produce one request; edit/import/undo/setup or variant changes while awaiting a response invalidate that response. Assert the downloaded bytes are the bytes submitted for validation.
- [ ] Keep card assignment limited to applicable actor/variant copies and show missing catalog/script availability immediately. Validate copy references on every affected variant; resetting actor/card resets incompatible effect fields. Known catalog effects are selectable; unknown/unresolved effects remain explicit draft intent. Catalog metadata is advisory and cannot bypass server checks. Preserve imports of unknown cards for repair as drafts.
- [ ] Keep unfinished graph editing usable. Show a concise unchecked/unsupported/invalid state and the server reason; do not label arbitrary field checks as full rules validation. Where metadata is absent, say the engine check is required rather than guessing card behavior.
- [ ] On the existing local loopback origin, POST serialized document bytes to the same-origin endpoint; disable checked export while pending. On a static/nonlocal origin, show that checked export requires the local lesson server; do not probe localhost automatically. Draft saving remains available offline and does not alter recording/status semantics.
- [ ] Test draft round-trip, unresolved effects and all new error states, then run `npm --prefix web test -- --run src/lessons/Designer.test.tsx src/lessons/DesignerReview.test.tsx src/lessons/document.test.ts` and `npm --prefix web run build`. Expected: previous editing/undo/branch tests and new gate tests pass.

### Task 4: Prove two Designer exports in the 3D engine

**Dependencies:** Tasks 1–3. **Owner files:** add export integration assertions to `web/src/lessons/Designer.test.tsx` and `tests/test_practice.py`; extend native tests only as needed; update `docs/interruption-lessons.md` with evidence. Update `data/practice/native.json` and matching `validation/<id>/<revision>.json` only for final bytes actually exercised.

**Inputs:** tutorial `tutorial-lucina-peacock.ygolesson` and interruption `lucina-ash.ygolesson`. Droll is an additional existing regression, not a substitute for either required export. Use the current separate fixtures; combining distinct setups into one native tree is outside this increment.

- [ ] Add two export regression cases that load the real documents into Designer, perform checked export, capture `downloadFile` bytes and round-trip them through the TS parser. Assert graph nodes/edges/variants, copy IDs, effects, timing and setup survive exactly. Use a real local validator in the integration run; mocked frontend responses alone do not establish legality.
- [ ] Add a tree regression with distinct variants sharing a prefix: one legal route and one illegal second-normal-summon continuation. Require aggregate rejection regardless of variant order. A document with one legal normal summon independently in each variant must not inherit a global summon count. Explicitly assert unsupported same-variant forks and variant setups are rejected rather than skipped.
- [ ] Save the two actual browser downloads under private `.superpowers/sdd/2026-12-26-combo-legality/exports/`. Parse those exact bytes with Python and C#, run the native helper against them, and feed those exact files to the staged IL2CPP app. Do not validate originals then launch regenerated approximations.
- [ ] For the tutorial, observe Lucina summoned in the center, the search selecting Power Patron, a subsequent normal summon and the two-monster final board. For Ash, observe chain link 2, no successful search addition, Lucina remaining and practice completion. Check logs for errors; exercise hold/retry and restart on at least one export. Run Droll's existing test as a regression if native sources changed.
- [ ] Record SHA-256, variant, export filename, app/build identity, observed result and local log/screenshot paths. A launched process alone is not a passing 3D run. Only update matching native evidence/manifest after all required observations pass; keep failed/unsupported work as draft.
- [ ] Final checks: `uv run pytest tests/test_practice.py tests/test_duel_host.py tests/test_lesson_contract.py tests/test_interruption_lessons.py -q`; `npm --prefix web test -- --run src/lessons`; `npm --prefix web run build`; Unity lesson EditMode suite. Report executed counts and skips, not expected counts.

## Native validation commands and local paths

All repository-relative commands run from the worktree. The controller supplied these private roots:

- Unity checkout: main workspace `.superpowers/sdd/2026-12-26-lesson-3d/build-fork`.
- Package: main workspace `.superpowers/sdd/2026-12-26-interruptions/tutorial-package`, containing `MDPro3.app`, sibling `Data` and `Art`, and the new helper.
- Compile/build staging follows `engine/mdpro3/README.md`; synchronize reviewed overlay edits into the existing checkout without overwriting unrelated work. The helper assemblies and the final IL2CPP app must contain the same reviewed legality changes.

Helper checks: `"$LESSON_PREVIEW_ROOT/validate-lesson" < data/practice/tutorial-lucina-peacock.ygolesson` and the corresponding Ash file; expect JSON `valid:true`. Use installed Unity 6000.0.24f1 with `LESSON_PREVIEW_ROOT`, `LESSON_LUCINA_FIXTURES`, and `LESSON_FIXTURES` set as documented; run `-batchmode -projectPath <checkout> -runTests -testPlatform EditMode -testFilter 'MDPro3.Lessons.Tests;PromptCodecTests;LessonPracticeTests' -testResults <private-results.xml> -logFile <private-log>`.

Start the local server with `YGOTOOLS_MDPRO3_ROOT=<package> uv run python -m yugioh_tools.duel`. Native exact-export launch uses `<package>/MDPro3.app/Contents/MacOS/MDPro3 --lesson <export-file> --lesson-data <package> -screen-fullscreen 0 -screen-width 1280 -screen-height 800 -logFile <private-log>`.

## Parallelization

Sequential native viability/effect correctness → host gate → Designer integration → exact-export/native verification. Once the Task 1 result contract is fixed, Task 2 and Task 3 may be implemented independently against that contract, but must integrate before Task 4. Native source mirror/build/test activity is exclusive; never run two Unity writers or two native sessions in the same host. Only one owner updates evidence/docs at a time.

## Risk and verification matrix

| Risk | Required proof / fallback |
|---|---|
| Validator differs from the shipped runtime | Build/assembly identity recorded; rerun exact exports in IL2CPP after native edits |
| Forged effect accepted because a card has any activation | Native effect-identity negative test; reject unsupported authored constraints |
| Illegal branch hidden by a legal sibling | Every variant independently replayed; aggregate failure and order-reversal tests |
| Unsupported setup mistaken for illegal rules | Explicit unsupported reason; draft remains saveable |
| Missing engine or stale async success permits export | Host failure tests and edit-during-validation frontend test |
| One-normal rule blocks an engine-granted exception | No handwritten counter; prompt matcher accepts offered actions; live negative proves absent choice |
| Native launch mistaken for successful play | Expected board/chain outcomes, completion, logs and exact export hashes |

No data migration is required. Rollback can remove the checked-export entry point while retaining explicit draft save; it must not retain a checked label without its validator.

## Evidence used

Read the listed Designer/graph/document, Python contract/practice/server, native LessonDuel and practice-test files; existing tutorial/Ash fixture graphs, native manifest and validation records; MDPro3 README and interruption plan/docs. Controller supplied host architecture, local checkout/package paths and the corrected working probe status. No new native runs or export verification were performed during planning.

## Open questions

None blocking the bounded implementation. General live action menus, additional native prompt families, arbitrary variant setup execution and current banlist validation require separate scoped work; this implementation reports them as unchecked/unsupported where applicable.
