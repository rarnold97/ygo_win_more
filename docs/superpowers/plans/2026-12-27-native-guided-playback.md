# Native guided playback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open the selected prepared game or guided lesson in standalone MDPro3.

**Architecture:** Offline tools prepare linear presentation files. The local server indexes them and resolves explicit selections. MDPro3 handles all playback.

**Tech Stack:** React, TypeScript, npm, uv, Python, SQLite, existing Unity fork.

**Spec:** docs/superpowers/specs/2026-12-27-native-guided-playback-design.md

## Global Constraints

- Keep user edits intact. Stage only task-specific changes, isolating hunks in modified files.
- Use typed Python, uv and npm per AGENTS.md. No Unity rebuild, raw JSON simulation, automatic launch or client-supplied paths.
- Preserve CLI, designer, native validation, guide notes and archival tools. Guided presentation files are not engine-certified.

## Review Focus

- A changed or removed source must invalidate its cached revision.
- A second game must never open game one.
- A crafted launch request cannot choose an executable or path.
- An offline library must distinguish connection failure from zero matches.
- A tall flowchart must open with its first node visible on a phone.

---

### Task 1: Prepare the guided lessons

**Files:** Create data/guided/*.ygolesson, data/guided/index.json and tests/test_guided_lessons.py. Read data/guides/trif-medius.json and data/practice/lucina-{ash,droll}.ygolesson.

**Interfaces:** The index contains rows with guideId, comboId and lessonId. Each lessonId names a sibling file. Use guided- plus the combo ID for the main line and guided-lucina-ash and guided-lucina-droll for responses.

- [ ] Write test_guided_routes with `assert {r["comboId"] for r in rows} == {c["id"] for c in guide["combos"]}` and `assert len({r["lessonId"] for r in rows}) == 4`. Check each linear edge, starting Lucina, piece movement, endpoint, response and material note.
- [ ] Run `uv run pytest tests/test_guided_lessons.py` and confirm missing files.
- [ ] Author four distinct draft documents following ReplayLine.cs with setup.rules duelingbook-replay-v1, one ordered variant, presentation moves, notes and provenance. Explain Finite and Corruption in text at Number 90. Prepare required Art via the existing offline artwork exporter.
- [ ] Repeat the test expecting all four documents to parse and match their lines.
- [ ] Commit the new guided data and tests as “Author Medius guided playback lines”.

### Task 2: Resolve and launch local files

**Files:** Modify src/yugioh_tools/duel/practice.py and __main__.py in the same directory. Add tests/test_guided_launch.py. Reuse web/scripts/duel-lessons.mjs package defaults.

**Interfaces:** Extend Practice.catalog() rows with optional guideId, comboId and kind (guided, replay, practice or study). Keep Practice.launch(lesson_id: str, revision: int) -> None and POST /api/practice/launch with lessonId and revision. Replay IDs follow db-{recording}-m{match}-g{game}.

- [ ] Test cache refresh with `assert cached_bytes == source.read_bytes()` after replacement, then remove the source and assert no stale launch. Test wrong revision, absent game two, mismatched file ID, traversal, origin, busy and missing package. Assert the spawned argument following --lesson identifies the requested file and --lesson-data points to its prepared data.
- [ ] Run `uv run pytest tests/test_guided_launch.py` and confirm guided rows are missing.
- [ ] Index the approved manifest and prepared replay files under LESSON_REPLAY_CACHE/lessons at startup. Store ID, revision, guide, combo, SHA-256 and bytes in guided_lessons in index.sqlite3. Refresh transactionally, fall back to checked source files if unavailable, and verify again before launch. Exclude demo and unlisted games.
- [ ] Resolve guided and replay rows to MDPRO3_REPLAY_PLAYER and prepared artwork. Keep YGOTOOLS_MDPRO3_ROOT and evidence checks for existing native practice. Reuse the guarded POST, lock and process handling. Reject invalid requests before spawning.
- [ ] Run `uv run pytest tests/test_guided_launch.py tests/test_practice.py tests/test_duel_host.py` and require passing tests.
- [ ] Commit only the server and test changes as “Resolve native playback from the local cache”.

### Task 3: Share native launch controls and fix library navigation

**Files:** Modify web/src/App.tsx, lessons/Library.tsx, lessons/Library.css, lessons/Library.test.tsx and duelingbook/Library.tsx under web/src. Add web/src/lessons/NativeLaunch.tsx and NativeLaunch.test.tsx.

**Interfaces:** Use the catalog and launch contract from Task 2. NativeLaunch takes a catalog row and displays availability, busy state and result.

- [ ] Test exact POST body with `expect(JSON.parse(init.body)).toEqual({lessonId: row.id, revision: row.revision})`. Check no POST on mount, unavailable server, no search results, separate drafts, game changes, launch failure and legacy navigation.
- [ ] Run `cd web && npm test -- --run src/lessons` and confirm missing native controls.
- [ ] Replace mounted DuelLessons sessions and Toon simulation with shared controls. Map selections by guide and combo or exact replay ID. Keep external links and show a copyable conversion command for missing games. Remove unused playback imports and demo query behavior.
- [ ] Render library and legacy route inside the site shell. Reuse site styles and show searchable per-item actions, objectives, drafts, loading, empty and error states.
- [ ] Run `cd web && npm test -- --run` and check all affected tests pass.
- [ ] Commit task hunks as “Route study and library playback to MDPro3”.

### Task 4: Set readable zoom and verify the complete flow

**Files:** Modify web/src/ComboView.tsx, README.md and docs/cli-user-manual.md. Add web/e2e/native-playback.spec.ts.

**Interfaces:** Keep ComboView props. Set the initial viewport once per route after layout, centered on its entry at zoom 1.1.

- [ ] At desktop and phone widths assert `await expect(entry).toBeInViewport()` and `expect(zoom).toBeCloseTo(1.1)`. Check pan, fit, route changes and library navigation.
- [ ] Run `cd web && npm run test:e2e -- native-playback` and confirm the previous 0.85 cap fails.
- [ ] Replace initial fitView with entry positioning. Retain fit and manual zoom controls. Document the local launcher, preparation and playback limits.
- [ ] Repeat the browser checks and run `cd web && npm run build` and `uv run pytest` from the repository root in separate shells. Record any unrelated failures.
- [ ] Open both routes through the local site, inspect native playback and process arguments, and repeat for an available Toon recording. Record fixture gaps explicitly. Never substitute demo playback for a real recording.
- [ ] Commit task hunks as “Open flowcharts at the starter and document native study”.
