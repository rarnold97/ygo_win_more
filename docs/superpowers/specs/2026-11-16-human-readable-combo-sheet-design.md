# Human-readable combo workbook sheet

Date: 2026-11-16
Status: Awaiting approval

## Intent

Add an export-only workbook sheet that lets players and external tools consume each authored combo as one readable row. Users should not need to interpret passcodes, stable graph IDs, JSON strings, or normalized relational sheets to understand the sequence.

## Goals

- Add a `Combo Guide` sheet to the XLSX export.
- Store one combo per row.
- Add sequential columns `Step 1`, `Step 2`, and so on, up to the largest step count in the exported dataset.
- Render each step as complete human-readable action text using card names rather than card IDs where card references are included.
- Include readable combo metadata: guide, combo title, variant, direction, legality/review state, starters, additional requirements, assumptions, branches, outcomes, warnings, and sources.
- Summarize branches separately without presenting tactical fallback endpoints as guaranteed complete combo routes.
- Preserve literal text safely so spreadsheet software does not execute source strings as formulas.

## Non-goals

- Do not replace or alter the normalized `Combos`, `Steps`, `Branches`, or `Outcomes` sheets.
- Do not use the friendly sheet during workbook reimport; normalized sheets remain the lossless source of truth.
- Do not flatten branches into invented linear routes.
- Do not infer missing card names, game state, or combo legality.

## Selected approach

Add a human-readable `Combo Guide` sheet alongside the existing normalized sheets. Each combo gets one row with fixed descriptive columns, dynamically sized sequential step columns, and readable branch/outcome summaries.

This was selected over separate rows per branch because duplicated shared steps could imply that tactical fallbacks are complete routes. It was selected over step-adjacent branch columns because those columns would be irregular and difficult for generic import tools to consume.

## Export and import contract

`export_workbook()` generates `Combo Guide` after the normalized sheets. Cells in this sheet contain ordinary human-readable text rather than JSON encoding. Values beginning with spreadsheet formula prefixes remain literal and cannot execute.

The sheet is derived entirely from the canonical Dataset. It has no independent authoring authority. `import_workbook()` accepts and ignores this exact optional export-only sheet while continuing to reject unknown sheets and validate every normalized sheet. Removing or editing `Combo Guide` therefore cannot alter reimported canonical content.

CSV exports retain the normalized machine-readable tables. A separate friendly CSV is not included in this change because variable `Step N` columns and spreadsheet presentation are the requested scope.

## Readable content

- Starter and card references resolve through the Dataset card catalog and display card names.
- Unresolved IDs display explicitly as `Unknown card <id>` rather than disappearing.
- Requirements combine their descriptions, counts, kinds, named cards, and exclusions where present.
- Each `Step N` cell contains the step action and, when present, useful qualifications such as costs, locks, explanations, and known zones.
- Branch summaries identify the source step, condition, target step, category, and extra requirements.
- Outcome summaries include endpoint identity, board card names, usage, and follow-up.
- Source summaries use source titles and URLs/paths where available.

## Validation

Tests will first demonstrate the missing sheet, then verify:

- One row exists per combo.
- The longest combo determines the number of `Step N` headers.
- Every canonical action appears in the corresponding readable step cell.
- Card passcodes used as references are rendered as names, with explicit unknown fallbacks.
- Branch and outcome qualifications remain visible.
- No formula cells are produced.
- Workbook export/reimport still equals the original Dataset when `Combo Guide` is present or edited.
- Unexpected additional sheets remain rejected.
