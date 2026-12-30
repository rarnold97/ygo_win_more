# Hypergeometric Calculator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let duelists edit any guide or imported deck and see live individual and advanced combo probabilities.

**Architecture:** A lazy React route owns a versioned workspace. A browser worker loads site-hosted .NET WebAssembly and runs the pinned reference adapters and engine. A build-time catalogue joins verified artwork IDs with the local card database.

**Tech Stack:** React 19, TypeScript, Vite, npm, .NET 10 WebAssembly, CardProbability.Engine 1.1.0, uv, Vitest and Playwright.

**Spec:** [Approved design](../specs/2026-12-27-hypergeometric-calculator-design.md)

## Global Constraints

- Work on feature/hypergeometric-calculator from dc07248, isolated from concurrent changes in the main checkout. Commands below run in web unless indicated.
- Pin extern/ygo-advanced-probability-calculator-web to be0088a303abca2df5b4478fb63b1957c10c9447. Preserve its license and leave upstream sources untouched.
- All calculations and session handling stay in the browser. No TypeScript reimplementation of engine semantics. Load calculator resources only on #calculator.
- Use npm for JS and uv for typed Python. Generated private assets stay out of Git. Preserve the site's other workflows.
- Only active Main copies count. Preserve physical passcodes and authored entry IDs separately. Never mutate guide data.

## Review Focus

1. Mixed alternate artwork and split entries must preserve separate effects while combining raw odds.
2. A completed calculation from an older revision must never replace a newer result.
3. Unknown passcodes and missing faces must retain editable copies and the correct denominator.
4. Failed restores or storage writes must preserve the last usable workspace.
5. A removed combo target must remain visible and must not silently broaden success.

---

### Task 1 — Prove the C# calculation boundary

**Files:** Pin the gitlink above. Create web/engine/Calculator.targets, web/engine/Bridge.cs, web/scripts/calculator-engine.mjs, web/src/calculator/protocol.ts, web/public/calculator-worker.js and web/e2e/calculator-engine.spec.ts. Update web/package.json, .gitignore and README.md.

**Interfaces:** Export C# `string Dispatch(string json)` via JSExport. Define `Request = {revision:number, action:'opening'|'advanced'|'upgrade'|'prepare'|'import'|'export', payload:unknown}` and `Reply = {revision:number, status:'ready'|'preliminary'|'complete'|'error', payload:unknown}`. Validate action-specific DTOs. Odds rows include stable ID, numerator and denominator as decimal strings, accuracy, optional bounds and evidence.

- [ ] Write a Playwright worker test sending three copies plus 37 others, then two plus 38. Assert five-card probabilities round to 33.755% and 23.718%, zero and certainty endpoints, and exact counts sum to one.
- [ ] Run `npm run test:e2e -- calculator-engine.spec.ts` and confirm missing worker failure.
- [ ] Add `npm run calculator:engine` to verify the pinned revision and publish an isolated copy of the reference project with the site bridge compiled into its assembly via MSBuild. This gives access to internal response readers. Stage only versioned runtime assets and license. Document explicit submodule checkout despite update=none, SDK, clean build and cache invalidation.
- [ ] Load dotnet.js without starting Blazor. Use SessionService, CardEffectRegistry, CalculationSnapshot.Capture and CalculationWorkerExports for preparation, model execution and staged upgrades. Validate responses with CalculationResponseReader. Use independent OpeningHand goals per canonical identity and count range, excluding them from authored combo unions.
- [ ] Run `npm run calculator:engine && npm run test:e2e -- calculator-engine.spec.ts`. Verify the real worker returns rational results. Commit the bridge and build integration.

### Task 2 — Prepare searchable cards and full faces

**Files:** Create web/scripts/calculator-assets.mjs, web/scripts/calculator-assets.test.mjs and web/src/calculator/catalog.ts. Extend web/scripts/replay-catalog.mjs, scripts/prepare_study_faces.py, web/package.json, .gitignore and README.md.

**Interfaces:** Produce `/calculator-assets/index.json` with version, checksums and `CatalogCard[]` keyed by passcode, each carrying canonicalId, name, type, attribute, race, level, natural section, reference metadata key and face URL or explicit missing status.

- [ ] Test a verified art alias, an unrelated same-name card, a missing face and an Extra Deck card absent from upstream. Assert only verified aliases merge and corrupted checksums fail.
- [ ] Run `node --test scripts/calculator-assets.test.mjs` and confirm missing builder failure.
- [ ] Join reference metadata, generated content and full local MDPro3/Omega data by ID. Prefer scans and rendered faces, generate missing faces with uv and existing templates, trim outer empty margins, cache by inputs. Write coverage and a portable versioned package.
- [ ] Add `npm run calculator:assets` for local generation or package import using CALCULATOR_ASSETS_DIR. Provide a fixture package for tests. Require real guide coverage for release and report uncovered IDs. Keep unrelated local dev usable.
- [ ] Rerun the Node test and real preparation. Verify every passcode from all three sections of all 13 lists resolves to an image. Commit the pipeline.

### Task 3 — Build the reversible deck workspace

**Files:** Create web/src/calculator/workspace.ts and workspace.test.ts alongside it. Consume web/src/decks.ts and generated Deck, Guide and Card types.

**Interfaces:** `Workspace` contains ordered physical copies with immutable copy ID, passcode, entry ID and section, reference session data keyed by entry ID, settings and pins. `edit(state:Workspace, action:Edit):Workspace` returns an immutable revision. `fromDeck(deck:Deck, catalog:Map<number,CatalogCard>):Workspace` creates fresh settings. `toDeck(state:Workspace):Deck` restores physical order.

- [ ] Test all guide lists and YDK/YDKE round trips. Assert split aliases preserve separate targets, unknown IDs count, illegal moves fail, undo/redo restores order and last-copy removal keeps a missing requirement.
- [ ] Run `npm test -- --run src/calculator/workspace.test.ts` and see missing module failure.
- [ ] Implement add, remove, move, correct, split, reorder, activate, replace and history actions. Retain inactive definitions and restore on return. Prompt for ambiguous entries and warn on experimental counts. Use the existing deck codecs and validation.
- [ ] Rerun the focused suite to green. Commit workspace state and tests.

### Task 4 — Connect the homepage, editor and live odds

**Files:** Update web/src/navigation.ts, App.tsx and PlaybookLibrary.tsx. Create web/src/calculator/Calculator.tsx, DeckGrid.tsx, calculator.css, useCalculation.ts, useCalculation.test.tsx and web/e2e/calculator.spec.ts.

**Interfaces:** `Calculator({decks,guides}:{decks:Deck[],guides:Guide[]})` consumes generated lists. `useCalculation(workspace:Workspace, selectedId:number|null)` returns opening rows, advanced rows, status, cancel and retry for the current revision.

- [ ] Test a delayed response after replacement, failed startup, retry and cancellation. In Playwright assert the library loads no engine, then open Hypergeometric Calculator and all 13 lists, checking counts and loaded tiles.
- [ ] Run `npm test -- --run src/calculator/useCalculation.test.tsx` and `npm run test:e2e -- calculator.spec.ts`. Confirm missing hook and route.
- [ ] Add lazy #calculator and back link, grouped searchable catalogue, new deck, confirmed replacement, picker/drop/paste and export. Include variant titles and ungrouped decks exactly once. Build desktop search, dense portrait grids and odds panels with phone tabs. Add filters, preview, keyboard controls, quick +/- edits, drag, Side targeting, undo/redo and visible warnings.
- [ ] Request dealt odds first, default hand five, offer six and custom. Show exact and threshold rows, blocking impossible hands. Debounce advanced work 200 ms, terminate obsolete jobs, discard stale revisions and release workers on exit.
- [ ] Repeat both tests. Exercise a non-guide import, missing face fallback, touch and keyboard edits and narrow screens. Commit the editor.

### Task 5 — Complete advanced model editing and comparison

**Files:** Create web/src/calculator/Rules.tsx, Effects.tsx, Results.tsx, advanced.test.tsx and web/e2e/calculator-parity.spec.ts. Extend Calculator.tsx, workspace.ts, protocol.ts and Bridge.cs.

**Interfaces:** Editors receive `{workspace:Workspace, dispatch:(action:Edit)=>void}`. Submit validated drafts through prepare. Results consume typed reply rows and immutable pins.

- [ ] Compare browser results with pinned reference fixtures including the sample session, distinct-copy overlap, alternative routes, zero exclusions, group unions, search costs, priority, reveal and excavation. Assert modes, bounds, failure labels and pinned deltas. Test missing targets cannot weaken a route.
- [ ] Run `npm test -- --run src/calculator/advanced.test.tsx` and `npm run test:e2e -- calculator-parity.spec.ts` and confirm absent controls fail.
- [ ] Implement manual entries, categories, metadata overrides, group and combo CRUD, activation and ordering. Include rule-based selectors, AND, OR, ranges, minima, maxima and Any. Apply only saved drafts.
- [ ] Bind all reference effect operations, costs, removal and restrictions to the registry and custom plans. Include restore, disable, priority, provenance and model notes. Expose Progressive by default, Fast only, Exact only, No effect simulation and work/storage settings.
- [ ] Show combo, group and union rows, preliminary versus final status, evidence, accuracy and fractions. Pin snapshots with settings and compare like rows in percentage points. Support copy and file export.
- [ ] Rerun both suites against the actual engine. Commit advanced controls and parity tests.

### Task 6 — Restore, share and verify the release

**Files:** Create web/src/calculator/sessions.ts and sessions.test.ts, web/e2e/calculator-sessions.spec.ts. Extend Calculator.tsx, navigation.ts, web/package.json, web/playwright.config.ts and README.md.

**Interfaces:** `encodeWorkspace(state:Workspace):string` and `decodeWorkspace(text:string):Promise<Workspace>` use a versioned envelope and validated reference session. Use #calculator/share/<payload> for bounded local fragment links.

- [ ] Test workspace and reference round trips, malformed or oversized links, unsupported plans, quota failures, replacement recovery and restored pins. Assert invalid inputs retain previous state.
- [ ] Run `npm test -- --run src/calculator/sessions.test.ts` and observe missing codec.
- [ ] Add transactional autosave, previous draft recovery, download/upload, validated fragment sharing and reference session migration/export with explicit omissions. Offer file download when a link is too long. Keep deck data local.
- [ ] Wire npm production preparation and a Playwright preview option. Run `npm test -- --run`, `npm run build`, `npm run test:e2e` and `CALCULATOR_PREVIEW=1 npm run test:e2e -- calculator`. Require green calculator checks and document unrelated baseline failures.
- [ ] Inspect desktop and phone screenshots for visible borders, whitespace, overflow and loading shifts. Confirm real worker startup, cancellation, pins, refresh recovery and no calculator fetches on unrelated pages. Commit sessions, documentation and release verification.
