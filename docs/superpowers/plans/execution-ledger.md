# SDD ledger — plan: docs/superpowers/plans/2026-10-28-deck-guide-generator.md

Execution: native, user approved.
Ruling: no Git repository exists; work in place and retain this ledger rather than create worktrees or commits — preserves user instructions — no Git recovery is available.
Pre-flight: Tasks 1→2/3/4/5/6 share Pydantic records; one canonical schema and generated TypeScript contract.
Pre-flight: Task 4→7 workbook/diagrams share stable step/edge IDs.
Pre-flight: Tasks 2/5→6/7 legality findings gate current recommendations; historical teaching remains accessible.
Pre-flight: Tasks 3→7 artwork packaging must be verified before rendering.
Task 1: started.

Tasks 1–4: implemented; 37 Python tests (38th alias-limit regression added; final combined run pending)  cover codecs, graphs, dated restrictions, Omega catalog, workbook roundtrip and static build. All 50 unique sample IDs resolve.
Ruling: actual sample filename is .ydk rather than attached .txt; use existing file — no user file renamed.
Task 5 investigation: duplicate Super Polymerization name was a distinct Rush Duel card, not an alias (different effect, ot=5 vs TCG ot=3). Restrict tournament name resolution to Omega’s TCG bit (ot & 2); do not map Rush effects to TCG passcodes. Added optional explicit alias contract only for reviewed true aliases; no false alias mapping shipped.
Task 5: 12 source-checked historical teaching routes, 92 cards, 3 tournament lists plus user sample. Published totals match 43/45/40 Main + 15 Extra + 15 Side. YGOPRODeck data endpoint denied 403; no bypass.

## Paused for device shutdown — 2026-11-02
Implementation is saved; DO NOT declare complete. Latest verification: Python 45 passed; Ruff F/ANN passed; TypeScript/Vitest 8 passed; Playwright 6 passed; Vite build passed with lazy ELK chunk warning; npm audit zero vulnerabilities. Full workbook equals canonical Dataset. 12 routes / 8 forks / 91 resolved cards and local images / 3 tournament lists + user sample. Nine explicit restriction/content findings are expected, not test failures.
Independent final read-only review completed (session c195bbdd-ace2-4146-9d06-f826fe0ed270). Verdict request changes: four Important and three Minor findings; NONE fixed yet. Do not dispatch another review; next is focused RED→GREEN fix pass. Full resume context and findings are in handoffs/2026-11-02/RESUME.md and REVIEW-FINDINGS.md.
Task 8: verification/review performed; review corrections and post-fix validation pending. Preserve this ledger (no Git history).

## Final review correction pass — 2026-11-16
Final: fixed identity-safe Omega/tournament resolution — `test_exact_name_resolution_rejects_ambiguity_without_reviewed_override` and `test_tournament_import_uses_identity_safe_resolution` RED→GREEN; exact names now retain candidate IDs and require a reviewed valid override for ambiguity.
Final: fixed published evidence deduplication — `test_build_deduplicates_mirrored_tournament_evidence_without_mutating_input` RED→GREEN; merged provenance is serialized without mutating canonical caller data, while unprovenanced samples remain distinct.
Final: fixed conditional branch presentation — `branch availability distinguishes material, response, and unknown state` RED→GREEN; graph and list distinguish unknown hand state, missing material, and opponent-response conditions.
Final: fixed misplaced delayed-Medius requirements — `test_delayed_medius_recovery_requirement_only_applies_to_nibiru_branch` RED→GREEN; only `branch1` carries the extra-monster requirement in canonical data and authoring recipe.
Final: fixed fail-safe static publication — invalid-filename and injected-export tests RED→GREEN; generation uses a sibling staging directory, preserves artwork, preflights filenames, and swaps only after success with rollback.
Final: fixed SVG action truncation — `diagram wraps every action line and grows nodes rather than truncating` RED→GREEN; serialized SVG retains the complete action and layout uses dynamic node heights.
Final: fixed imported-deck warnings — `imported decks report structural, copy, unknown, and snapshot limitations` RED→GREEN; browser reports section sizes, general copy overflow, unknown IDs, and explicitly states snapshot restrictions are not browser-checked.
Final: fixed abbreviated Medius/Token fallback — canonical data and authoring recipe now state that returning the Token does not revive Medius and that continuation is unresolved without another real monster/resource and unused effects.
Final: Ruling: full current legality/judge certification remains out of scope — the interface preserves explicit non-certification and current recommendations remain empty because selected historical dependencies are Forbidden — cost if wrong: a user could still need judge/card-text review beyond this tool.
Final: Ruling: unsupplied replays/exhaustive lesson coverage remain documented gaps — no unsupported route was invented — cost if wrong: omitted source material may contain additional valid lessons.
Final: Ruling: second-database/representative-meta and live revalidation remain documented evidence gaps — the denied provider was not bypassed and n=1 variant cohorts remain separate — cost if wrong: evidence is useful comparison, not representative metagame statistics.
Final: Ruling: artwork rights and full accessibility/cross-browser/printer certification are not claimed — local checks do not establish redistribution rights or broad certification — cost if wrong: publication requires separate legal and compatibility review.
Final: fixed suite 51/51 Python, 11/11 Vitest, 6/6 Playwright; Ruff F/ANN clean; Vite production build passed with known ELK chunk warning; npm audit 0 vulnerabilities; validate/build/extract-art passed with 9 expected historical-route warnings and 0 missing art; generated XLSX equals canonical Dataset.
Task 8: complete after one review correction pass; no second independent review dispatched per approved native workflow.
