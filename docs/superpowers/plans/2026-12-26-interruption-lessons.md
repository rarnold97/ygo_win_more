# Interruption Lessons Implementation Plan

> **For agentic workers:** Use the controller's assigned execution workflow, or `superpowers:executing-plans`, task by task. Steps use checkbox syntax. Do not dispatch additional agents without controller authorization.

**Goal:** Review every supplied lesson, attempt a `.ygolesson` for every distinct interruption scenario, and offer a concise local selector for drills that actually run in native 3D MDPro3.

**Architecture:** Keep source coverage and private teaching drafts separate from the published lesson library. Add a small native-launch catalog to the existing loopback server and a selector in the existing lesson-library page. Reuse the installed preview and its argument-based launcher; classify unsupported drills honestly instead of broadening the engine speculatively.

**Tech Stack:** Existing Python/Pydantic/UV, React/TypeScript/NPM, `.ygolesson` v1, MDPro3 Unity 6000.0.24f1 and its native ocgcore.

**Spec:** Controller dispatch of 2026-12-26: deep dive all lessons; try creating a lesson per interruption in notes; launch from the site in native 3D MDPro3; test some live. No separate approved feature spec was supplied.

## Added scope from the user

- Put combo tutorials alongside the interruption library, prioritizing Medius Elfnote. Teach the opening sequence from lesson 54 on the native field, and retain longer routes as step-by-step study files where the engine cannot replay the whole sequence. Identify those limits in the picker.
- Give each lesson attempt 24 hours of real time. Restarting starts a new attempt, retrying a held move continues the current attempt and completion stops the clock. Keep ordinary MDPro3 duels unchanged. Test the 60-second and full-day boundaries and inspect the live display.
- Build and stage an isolated Mac package with the updated player, then test the website against it. Leave the installed main preview untouched.

## Global Constraints

- Work in `.worktrees/interruption-lessons`, based on local `main` at `f65de63`. Preserve unrelated work and existing browser lessons.
- Source notes and replay lists are private local inputs. Read them from the main workspace; do not copy complete transcripts into public assets or claim linked-only replay contents were inspected.
- All new authored documents remain `status: "draft"`, `recording: null` unless the existing full recording and desktop verification requirements are actually met. Native success is separate evidence, not publication approval.
- Do not weaken `lesson_index.generate_lessons`, history pins, hashes, desktop validation, missing-card checks, or published revision immutability. Do not add these drafts to `data/lessons/library.json` or the public generated index.
- Native invocation is user-triggered and local-only. No arbitrary executable, URL, command, data root, or lesson path may come from an HTTP request.
- No new dependencies, protocol registration, redistribution of game data/art, or overwrite of the installed app. Prefer existing functions; create helpers only when reused. Python signatures and locals require type hints.

## Review Focus

1. A note describes timing but omits setup/targets: retain an unresolved draft and a precise gap, not a fabricated complete duel (Tasks 1–2).
2. A structurally valid document uses unsupported native prompts: show it as blocked and preserve the engine error; parsing is not readiness (Task 2).
3. Remote or malformed requests attempt native launch: reject through existing Host/Origin/body rules and strict request validation (Task 3).
4. A verified draft changes after its run: digest mismatch disables launch until rechecked (Tasks 2–3).
5. The app is absent, already active, or exits on launch: give short actionable feedback; do not claim practice completed or terminate an existing game (Tasks 3–4).

## Current-state map

- `data/guides/trif-coverage.json`: 56 recorded entries; `toon-coverage.json`: 63 lessons plus Yaccine/gaps. These are starting inventories, not proof every passage was reviewed. `trif-medius.json` and `toon.json` contain 2 and 8 teaching routes respectively.
- `data/duel/{lucina-ash,lucina-droll,lucina-medius}.json`, `setup.json`, and `src/yugioh_tools/duel/{lessons,session}.py`: existing browser-engine lesson format. Ash prevents Lucina's add; Droll follows the Peacock add. These are explicitly synthetic training setups, not reconstructed Lesson 54 hands. They cannot simply be renamed `.ygolesson`.
- `src/yugioh_tools/lessons.py`: `LessonDocument`, `Node.unresolved`, `parse_lesson` own the interchange format. `src/yugioh_tools/lesson_index.py`: `generate_lessons` owns public publication gates.
- `web/src/lessons/Library.tsx`: published catalog and `ygolesson://` links; `web/src/App.tsx` routes `#lesson-library` and the older `#lessons`. The installed native preview uses CLI arguments, not a demonstrated registered protocol handler.
- `src/yugioh_tools/duel/__main__.py`: `DuelServer` binds only `127.0.0.1`; `DuelHandler.check_origin` enforces exact Host and same-origin POST; `do_POST` already validates bounded JSON. `main()` serves `web/dist` on port 8765.
- `engine/mdpro3/files/Assets/Scripts/MDPro3/Duel/LessonDuel.cs`: `Restart`/`Pump` support a narrow summon/Herald-negation path. Opponent timing is summon-based; card selection assumes summon materials; completion assumes opponent activation was negated. Ash and Droll need more than content conversion to run here.
- `engine/mdpro3/examples/herald-nibiru.ygolesson`: draft baseline with early, late, and uninterrupted variants. `engine/mdpro3/files/Assets/Tests/Editor/Lessons/LessonPracticeTests.cs` checks native completion and field state. Source mirror is the main workspace's `.worktrees/mdpro3-engine`.
- Installed `/Volumes/OSCOO-MD200/Applications/MDPro3 Lessons 3D/Lesson.command` invokes `MDPro3.app/Contents/MacOS/MDPro3 --lesson <absolute-file> --lesson-data <package-root>` with window/log arguments. Main workspace `.superpowers/sdd/2026-12-26-lesson-3d/build-preview.sh` is a private staging helper, not necessary for content-only work.

## Decisions and assumptions

- “Per interruption” means each distinct decision/window/outcome described in a lesson, not every occurrence of a card name. Repeated discussion can cite one scenario; different timings retain distinct scenario IDs or variants.
- “All lessons” covers all local course files listed in Task 1, including post-banlist updates and Yaccine. Include non-interruption lesson dispositions so omissions are visible. Preserve historical context; do not infer current legality.
- Initially use only capabilities demonstrated by the installed engine. Attempt all content conversions; unsupported mechanics remain visible drafts. The existing Herald/Nibiru routes are the achievable live baseline, explicitly labeled synthetic. New note-derived readiness requires new native evidence.
- Local catalog records may say `ready`, `draft`, or `blocked`; these are launch-readiness labels, not `LessonDocument.status` or publication state. This is an additive private catalog, removable without migration.
- Full support for arbitrary lesson actions and automatic verified recording is outside this pass. If the controller requires new Ash/Droll native completion in this pass, obtain a bounded engine plan using observed prompts before dispatching engine edits.

## Task ledger

### Task 1: Audit notes and produce complete interruption coverage

**Depends on:** none. **Owner files:** create `data/practice/coverage.json` and `docs/interruption-lessons.md`; create `tests/test_interruption_lessons.py` for structural coverage checks.

**Inputs:** Read main-workspace `video_transcripts/elfnote_ars_magna_patron/{trif_gaming_medius_power_patron_master_class.md,trif_gaming_medius_power_patron_master_class_post_october_banlist.md,trif_gaming_post_banlist_yt_transcript.md}`, `video_transcripts/toon/{trif_gaming_toon_master_class.md,yaccine_toon_tri_brigade_combos_video_yt.md}`, and `db_replays/toon_vs_meta.md`. Compare guide coverage, guide routes, `docs/replay-evidence.md`, and existing duel lessons.

**Produces:** coverage version 1 with source IDs/digests and lesson rows containing source ID, lesson label, line range, disposition, scenario IDs, and explanation. Each scenario records stable ID, interruption card/window, intended outcome, source references, setup facts, and unresolved facts. Exact scenario count is an audit result, not guessed here.

- [ ] Read each lesson in full; record a disposition even when it contains no executable interruption. Search results are navigation, not evidence of completeness.
- [ ] Distinguish source claims, checked card text, synthetic teaching choices, and observed engine outcomes. Mark replay URLs as linked-only unless contents are actually available; no automatic external fetch is required.
- [ ] Record representative priorities: existing Lucina/Ash and post-add Droll, note-derived Nibiru windows, and Toon disruption cases present in the notes. Do not invent a scenario merely to fill a category.
- [ ] Add checks for unique source/scenario IDs, valid inclusive line ranges, every lesson disposition, and valid scenario references. Test a missing lesson row and duplicate scenario ID as failures. Document source files unavailable in a fresh checkout rather than silently passing a fake exhaustive audit.
- [ ] Run `uv run pytest tests/test_interruption_lessons.py -q`; inspect coverage against both existing guide inventories and the actual note headings. Report counts and any inaccessible source in `docs/interruption-lessons.md`.

### Task 2: Author drafts and establish native readiness evidence

**Depends on:** Task 1. **Owner files:** create `data/practice/library.json`, live `data/practice/<scenario-id>.ygolesson`, unverified `data/practice/{toon,medius}/<scenario-id>.ygolesson`, and `data/practice/validation/<scenario-id>/1.json`; extend `tests/test_interruption_lessons.py` and `docs/interruption-lessons.md`.

**Interfaces:** The private manifest has version 1 and entries `{id, revision, title, deck, interaction, source_refs, readiness, reason, sha256}`; `source_refs` resolve to Task 1 coverage; readiness is `draft|ready|blocked`. The controller requires live files at `data/practice/<id>.ygolesson` and unverified files under `data/practice/toon/` or `data/practice/medius/`. The deck field is `toon|medius|baseline`; derive paths from validated ID/deck/readiness, never an arbitrary manifest path. Revision stays inside the document and evidence record. The synthetic baseline is a separate root-level file. Readiness evidence records matching ID/revision/digest, engine/package identity, tested variants, outcome, and private log/evidence references. Every ready entry must have successful evidence for every offered variant.

- [ ] Author one bounded v1 document per scenario; merge duplicate discussions through references. Include explicit windows, copies, costs/targets/materials, and alternatives only where supported by evidence. Unknown instructions belong in `Node.unresolved`; if even a coherent setup cannot be stated, use an explicitly unresolved teaching draft instead of fabricated facts.
- [ ] Translate existing Lucina/Ash, Droll, and uninterrupted source decisions semantically; preserve synthetic setup disclosures and opening/deck distinctions. Do not convert the old decision protocol mechanically into purported verified recordings.
- [ ] Include a separately labeled copy of the existing Herald/Nibiru baseline for local launch; do not count it as a new source-derived scenario. Its three variants exercise the current native boundary.
- [ ] Validate every document with `parse_lesson`. Test that every coverage scenario maps to a draft, every manifest digest matches bytes, unresolved drafts cannot be ready, and ready entries have matching native evidence. Parse success alone must leave readiness draft.
- [ ] Attempt plausible supported candidates in the installed preview, one at a time, using the existing CLI. Record unsupported action/prompt or missing resource errors as blocked with exact reasons. Ash/Droll are expected blockers with this engine; do not relabel them ready because the older browser implementation works.
- [ ] Verify the baseline's early/late/uninterrupted outcomes and a wrong-choice hold/retry. Prefer source-derived candidates when they fit the proven action subset, but do not substitute a different mechanic and claim source fidelity.
- [ ] Run `uv run pytest tests/test_interruption_lessons.py tests/test_lesson_contract.py tests/test_lesson_index.py -q`. No public index/history/validation files change.

### Task 3: Add the local native catalog and launch bridge

**Depends on:** Task 2 manifest contract. **Owner files:** create `src/yugioh_tools/native_lessons.py`, `tests/test_native_lessons.py`; modify `src/yugioh_tools/duel/__main__.py` and `tests/test_duel_host.py`; update local-use instructions in `docs/interruption-lessons.md`.

**Interfaces:** Pydantic models validate manifest/evidence and strict `NativeLaunchRequest {lessonId: Slug, revision: int >= 1}`. `NativeLessons(root: Path, package: Path | None)` exposes `catalog() -> dict[str, object]` and `launch(lesson_id: str, revision: int) -> int`; keeps one owned `subprocess.Popen` handle and a lock. Use typed methods because the catalog is consumed by both GET and launch. Initialize once on `DuelServer`; package comes only from server startup environment `YGOTOOLS_MDPRO3_ROOT`.

- [ ] Test GET `/api/native-lessons` and POST `/api/native-lessons/launch` before implementation. GET returns version, sanitized readiness/summary rows and availability; no absolute source/package paths. POST takes only ID/revision, rechecks current manifest, file digest, readiness evidence and app resources, then responds 202 `{status:"launched", lessonId, revision}` after process creation. This acknowledges dispatch only.
- [ ] Add both routes under existing exact-loopback Host/Origin and bounded JSON handling. Unknown ID returns 404; invalid/extra fields 400; blocked/stale draft or already active owned process 409; missing app/data or spawn error 503. Reuse existing error response conventions.
- [ ] Validate ID/revision with Pydantic, launch only `<root>/<id>.ygolesson` for ready entries with matching document revision; unverified deck-subdirectory drafts are never launchable from HTTP, reject symlinked/escaped lesson and evidence paths, bound lesson size to existing 1 MiB limit, and call `parse_lesson` again. Fail closed for changed bytes/evidence. The client never sends paths or executable flags.
- [ ] Spawn the fixed executable beneath the configured package using an argument list and `shell=False`, with `--lesson`, `--lesson-data`, and the existing window arguments. Put logs under local `.cache/native-lessons/`, outside static assets. Check executable/Data/Art existence. Do not kill an existing app or launch a second owned process while the first is active.
- [ ] Cover foreign/missing Origin, invalid Host, GET launch attempts, path-like ID, extra request fields, symlink escape, digest drift, missing package, spawn failure and concurrent/double launch. Mock Popen in HTTP tests; assert exact argv and that rejected cases do not spawn.
- [ ] Run `uv run pytest tests/test_native_lessons.py tests/test_duel_host.py tests/test_interruption_lessons.py tests/test_lesson_index.py -q`. Publication behavior and older duel endpoints must remain unchanged.

### Task 4: Add the concise native selector and verify live

**Depends on:** Tasks 2–3. **Owner files:** create `web/src/lessons/NativeLessons.tsx`, `web/src/lessons/NativeLessons.test.tsx`; modify `web/src/lessons/Library.tsx` and `Library.css`; update `docs/interruption-lessons.md` with results.

**Interfaces:** `NativeLessons(): React.JSX.Element` requests the Task 3 catalog only from the page's own `http://127.0.0.1` origin. Render one short selector with title/interaction/readiness, a short reason/details area, and an explicit `Open in MDPro3` button. Show local drafts separately from the existing published library within that page.

- [ ] Add frontend tests for ready launch, blocked/draft selection, empty inventory, absent local bridge, pending launch, 409/503 errors and one-request double-click behavior. The POST sends only ID/revision with JSON and browser-provided Origin.
- [ ] On a public/static origin do not probe localhost or offer automatic launch. Show a short instruction to open the local lesson server. No auto-launch on load/selection; disable the button while dispatching. Successful copy says the launch was requested, not that the lesson passed.
- [ ] Preserve existing published download/protocol links and library tests. Keep long provenance/gap analysis in expandable details or the documentation; show concise titles and actionable blocked reasons in the selector.
- [ ] Run `npm --prefix web test -- --run src/lessons/NativeLessons.test.tsx src/lessons/Library.test.tsx` and `npm --prefix web run build`. Run normal `uv run python -m yugioh_tools build` first only if required generated content is missing; do not rerun the authoring/import recipe over curated data.
- [ ] Start `YGOTOOLS_MDPRO3_ROOT='/Volumes/OSCOO-MD200/Applications/MDPro3 Lessons 3D' uv run python -m yugioh_tools.duel`, then open `http://127.0.0.1:8765/#lesson-library`. Use the selector to launch the baseline, exercise early/late/uninterrupted routes, hold/retry and restart, and verify the native 3D field, visible cards, expected final outcome and absence of engine errors. Attempt at least one new source-derived draft when its capability precheck permits; report a blocker honestly when none qualify.
- [ ] Record exact lesson digests, variant, observed outcome, app identity, logs/screenshots and what was not tested. Validate a disabled unsupported draft from the site as well. Do not promote publication status or claim all interruptions are executable.

## Parallelization

Sequential for inventory → content/readiness → launch bridge → end-to-end UI verification. After the private manifest and HTTP contracts are fixed, backend Task 3 and frontend Task 4 component work can run separately; only one writer owns `docs/interruption-lessons.md` at a time. App execution and any Unity project/build activity are exclusive. No parallel writers to source mirror and committed overlay.

## Risk and verification matrix

| Risk | Proof / rollback |
|---|---|
| Incomplete note review or invented replay detail | Per-lesson coverage and line references; explicit linked-only rows; source digest review |
| Schema-valid but impossible/native-unsupported drill | Engine attempt evidence separate from parsing; blocked reasons; baseline regression |
| Accidental draft publication | Existing contract/index regression tests; inspect absence of public manifest/history changes |
| Website launches arbitrary processes/files | Strict same-origin host tests, slug/revision-only request, fixed executable and root, mocked argv assertions |
| Stale validation enables changed draft | Digest mismatch test and launch-time recheck; retain draft until rerun |
| UI reports success with no native practice | Manual 3D observations and logs; distinguish process dispatch from completed practice |
| Local resources missing in a checkout | Explicit server-side package setting and unavailable state; no downloads or embedded app data |

Rollback is additive: remove/disable the native selector/routes and private draft catalog; published lesson files and the installed app remain intact. No migration is required.

## Evidence used and open questions

Inspected guide/duel inventories and sample data, `docs/replay-evidence.md`, transcript paths and interruption excerpts, the root replay URL list, Python lesson/publication/server implementations, the React library/routes/package scripts, native `LessonDuel`/practice tests, example document, README, installed launcher and private build helper. The full source audit and new live outcomes are deliverables, not completed planning evidence. No external sites were contacted.

**Open questions:** none blocking the scoped content audit/private selector/baseline verification. A requirement to complete new unsupported Ash/Droll mechanics natively, rather than produce and attempt honest drafts, requires controller-directed engine planning with observed prompt traces before implementation.
