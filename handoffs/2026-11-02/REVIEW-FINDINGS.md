# Independent review — unresolved findings

Review completed 2026-11-02 by a fresh GPT-6.1-Sol agent, read-only, session `c195bbdd-ace2-4146-9d06-f826fe0ed270`. Verdict: **Request changes**. No Critical findings. **No fixes below have been applied yet.** Paths relative to the project root; line numbers may shift with formatting.

## Important 1 — identity-safe import

`scripts/prepare_content.py:42–47` builds a single `name -> ID` dictionary from Omega’s TCG-flagged records. Duplicate exact names overwrite earlier entries. `src/yugioh_tools/research.py:79–85` then trusts that mapping.

Observed in installed Omega: Ancient Fairy Dragon 25862681 has current text; 25862701 is pre-errata. Both pass `ot & 2`. The recipe selects 25862701. There are 138 ambiguous exact names under this filter; **none of the current 91 card names is affected**.

Required: preserve candidates per name; fail for ambiguity unless a reviewed override selects an actual candidate. Do not assume TCG flag implies current version or release legality. Add synthetic/real-characterization tests, then implement resolver used in both role lookup and tournament import.

## Important 2 — deduplication not integrated

`web/src/App.tsx:193–204` counts every tournament-sourced deck. `src/yugioh_tools/build.py:94–98` serializes the original array. The correct `deduplicate_decks()` utility is not called by these paths.

Repro: add a mirrored Lou list with a new record ID and source, identical event/player/date/variant and section multisets. Validation succeeds; site reports 04 lists rather than three unique decks. Existing three records are distinct.

Required: normalize published evidence before serialization/counting, preserve merged provenance, and avoid mutating the caller. Keep original user sample outside tournament statistics. Test the actual build/serialized output, not only the utility.

## Important 3 — branch-match result not displayed

Matcher calculates `conditionalBranchIds` (`web/src/matching.ts:125–139`), but App/ComboView never consume it (`App.tsx:359–371,438–452`, `ComboView.tsx:239–251`). Structured branch requirements are also not displayed.

Repro: select Nervedo + Infinite Impermanence with no extra monster. Main route can match; Ash fallback requires another usable monster. Matcher marks it conditional, but the interface does not tell the user the selected hand lacks it. Source prose is qualified, so this is not an unconditional recovery guarantee, but the hand helper fails to expose its actual result.

Required: pass match status into route display, show unmet requirements beside relevant forks, including graph/list. Separate opponent-response conditions from material availability. No hand selected should mean unknown, not unavailable.

## Important 4 — failed build modifies published outputs

`src/yugioh_tools/build.py:94–114` writes shared artifacts before validating output-safe deck IDs.

Repro: workbook/dataset deck ID `Lou Orem` or `../lou` passes Pydantic. Build replaces content/schema/findings/workbook/CSVs, then raises on filename safety; old deck files remain, yielding an inconsistent generated directory.

Required: preflight output constraints and stage generation before replacing published files. Regression should verify an existing sentinel output is unchanged after invalid ID or injected export failure. Consider full-directory swap with rollback and needed-art cache retention.

## Minor 5 — recovery requirement added to all normal edges

`data/guides/trif-medius.json:3771–3832`, originating condition `scripts/prepare_content.py:1366–1369`.

For `delayed-medius-effect`, all continuation edges receive the spare-monster requirement meant only for its Nibiru branch. Matching Lucina + Earth reports main eligible but marks e1/e2/e3/e4 and branch1 conditional. Only branch1 should require the additional monster.

Planned executor grading: promote to Important when exposing branch status (otherwise normal continuations become falsely unavailable). Fix with finding 3 and a canonical-data regression.

## Minor 6 — SVG drops prerequisites

`web/src/diagram.ts:142–155` wraps action text and then keeps only four lines, with no overflow indicator.

Observed canonical Nervedo fallback loses “The spare monster is an extra requirement.” Regina fallback loses its warning that choosing the alternative changes the rest of the route.

Planned executor grading: Important, because a standalone exported teaching diagram omits necessary qualifications. Preserve all text with shared wrapping and dynamic node heights; update edges/image positions accordingly and test export contents.

## Minor 7 — browser imports get no specific validation findings

`web/src/decks.ts:7–15`, `DeckView.tsx:131–148,253–260`: imported deck findings are empty, and the viewer uses prebuilt reference findings by ID. Imported lists get only a generic disclaimer.

Repro:

```text
#main
94145021
94145021
94145021
94145021
#extra
!side
```

Site displays four Main cards and four Droll copies without specific size/general-copy/current-limit warnings.

Reviewer graded Minor because disclaimer avoids false legality certification. Executor should weigh against the approved requirement for separate size/copy/unknown/banlist warnings; likely fix during the same Important pass. At minimum show structural and copy warnings plus explicit unavailability of snapshot checking for imports; do not certify full legality.

## Strengths the reviewer independently verified

- Current mode excludes historical/draft/disputed routes.
- Pending Perfectron restriction is not applied early; prior status/availability stays unknown.
- Named starters and spare requirements allocate distinct copies with backtracking.
- Complete generated XLSX equals canonical Dataset on import; formula cells/orphan rows rejected.
- Three cached tournament pages reproduce ordered canonical sections; hashes match source metadata.
- Transcript hash matches.
- All 91 canonical cards resolved; corresponding local artwork exists.
- Supplied 43/15/15 sample round-trips through both codecs.
- Second database gap and n=1 cohort limitations are honestly disclosed.

## Explicit behaviors set aside by reviewer

1. Full current tournament legality/judge-certified historical execution: not claimed by this release; known Forbidden cards/empty current view are intentional.
2. Exact tactical recovery from unspecified game states: Medius/Token shorthand around `trif-medius.json:2316` is not judge-certified. Do not endorse a direct successful Token-shuffle revival. Guide warning near line161 already cautions against that assumption; clarify the abbreviated fallback or mark unresolved.
3. Unsupplied video/replays and exhaustive lesson coverage: retain manifest/gap limits.
4. Second database and representative meta statistics: documented 403 and distinct n=1 cohorts are accepted research gaps.
5. Live provider/Konami authenticity/current revalidation: review checked cached hashes, not live pages.
6. Artwork redistribution rights, full accessibility certification, cross-browser/printer export quality: separate review/testing required; do not claim certification.
7. Fresh suite/build/audit status, vendor code, agent skills: reviewer did not rerun suites or audit and did not infer correctness from counts. Executor reruns after fixes.

Use TDD for the focused fix pass and run the full suites afterward. Do not dispatch another independent review just to re-read the same package; the existing review is the planned native final review.
