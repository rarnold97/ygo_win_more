# Human-readable Combo Sheet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an export-only `Combo Guide` XLSX sheet with one readable row per combo and one column per sequential step, without weakening normalized workbook reimport.

**Architecture:** Extend the existing workbook adapter rather than creating a second export pipeline. `export_workbook()` derives a presentation table from the canonical `Dataset`; normalized sheets remain authoritative, while `import_workbook()` recognizes and ignores only the optional `Combo Guide` sheet.

**Tech Stack:** Python 3.12+, uv, Pydantic 2, openpyxl, pytest.

**Spec:** `docs/superpowers/specs/2026-11-16-human-readable-combo-sheet-design.md`

## Global Constraints

- Use uv for Python dependency and environment management.
- All Python function/class signatures and local variables require type hints.
- Do not guard imports with try blocks.
- Do not add one-use private helpers merely for modularity; readable-export logic belongs in `workbooks.py` and should be shared by tests only through public behavior.
- Keep canonical JSON and normalized workbook sheets as the single source of truth.
- The friendly sheet is export-only and must never alter imported canonical content.
- Preserve spreadsheet formula-injection protection.
- Do not commit unless the user explicitly requests it; verification is the checkpoint.

## Review Focus

1. A combo with more steps than every preceding combo must add all required `Step N` columns without truncation.
2. A dataset with no combos must still export a valid `Combo Guide` header row and round-trip through normalized sheets.
3. Unknown card IDs in readable references must render explicitly as `Unknown card <id>`, not disappear or raise.
4. Text beginning with `=`, `+`, `-`, or `@` must remain literal strings rather than formulas in the friendly sheet.
5. Editing or deleting the optional `Combo Guide` sheet must not affect canonical reimport, while an unrelated unknown sheet must still fail closed.

---

### Task 1: Export and safely ignore the human-readable combo sheet

**Files:**
- Modify: `src/yugioh_tools/workbooks.py`
- Modify: `tests/test_workbooks.py`
- Modify: `docs/content-authoring.md`

**Interfaces:**
- Consumes: canonical `Dataset`, including `Guide.combos`, `Combo.steps`, branches, outcomes, requirements, card IDs, and source IDs.
- Preserves: `content_tables(dataset: Dataset) -> dict[str, list[dict[str, Any]]]` for normalized XLSX/CSV tables.
- Preserves: `export_workbook(dataset: Dataset, path: Path) -> None` and `import_workbook(path: Path) -> Dataset`.
- Produces: optional export-only XLSX sheet named exactly `Combo Guide`; no new CSV file or canonical model field.

- [ ] **Step 1: Write failing workbook presentation tests**

Extend `test_workbook_roundtrip` or add focused tests that export a fixture containing two combos of different lengths and assert:

- `Combo Guide` exists.
- It contains exactly one data row per combo.
- Headers include fixed readable metadata and `Step 1` through the maximum fixture step count.
- The shorter combo’s unused trailing step cell is empty.
- Step cells contain complete action text and resolved card names, not raw list representations or passcode-only references.
- Branch text includes source step, condition, target step, category, and readable extra requirements.
- Outcome text includes board card names, usage, and follow-up.
- Source text includes source title and available URL/path.

Add focused tests for the Review Focus cases:

- Unknown card ID becomes `Unknown card <id>`.
- Empty-combo dataset still has a valid friendly header.
- Formula-prefix fixture strings load as string cells (`cell.data_type != "f"`) and preserve literal content.
- Editing arbitrary friendly cells does not change `import_workbook(path)` equality.
- Deleting `Combo Guide` still imports successfully.
- Adding `Unexpected Sheet` still raises `ValueError`.

- [ ] **Step 2: Run the focused tests and confirm RED**

Run:

```sh
UV_CACHE_DIR=.cache/uv uv run pytest tests/test_workbooks.py -q
```

Expected: failures because `Combo Guide` is absent and the importer currently rejects any sheet-set difference.

- [ ] **Step 3: Implement readable row derivation inside `export_workbook()`**

In `src/yugioh_tools/workbooks.py`, derive the friendly sheet directly from `dataset` after normalized sheets are written:

- Fixed columns: `Guide`, `Combo`, `Variant`, `Direction`, `Review`, `Legality`, `Starters`, `Requirements`, `Assumptions`, dynamic `Step N` columns, `Branches`, `Outcomes`, `Warnings`, `Sources`.
- Determine the maximum step count across all combos once; emit at least `Step 1` so an empty dataset has a useful stable template.
- Resolve card IDs through a local `dict[int, Card]`; unresolved values render as `Unknown card <id>`.
- Format requirements with description, count/kind, named cards, and exclusions when present.
- Format each step with action plus present cards, explanation, zone, costs, and locks; do not invent missing values.
- Format branches and outcomes as newline-separated readable summaries while preserving qualifications.
- Format citations using source titles plus URL or path when available.
- Enable wrapped text, top alignment, filters, frozen header, and practical widths for long step columns.
- Write friendly cells as explicit string cells so formula-prefix text remains literal without displaying JSON quotes or an apostrophe escape.

Do not add `Combo Guide` to `content_tables()` because CSV and normalized tables remain unchanged.

- [ ] **Step 4: Update `import_workbook()` for the exact optional sheet**

Accept either the original normalized sheet set or that set plus `Combo Guide`. Exclude `Combo Guide` before normalized JSON decoding so its plain-text cells are never parsed with `json.loads`. Continue rejecting every other extra/missing normalized sheet.

- [ ] **Step 5: Run focused tests and confirm GREEN**

Run:

```sh
UV_CACHE_DIR=.cache/uv uv run pytest tests/test_workbooks.py -q
```

Expected: all workbook tests pass, including normalized equality and formula safety.

- [ ] **Step 6: Document the dual-purpose workbook contract**

Update `docs/content-authoring.md` to explain:

- `Combo Guide` is for players and external tools.
- It uses plain readable text and dynamic `Step N` columns.
- It is derived/export-only and ignored during reimport.
- The normalized sheets remain the only editable round-trip contract.
- CSV exports remain normalized and unchanged.

- [ ] **Step 7: Run complete verification**

From the repository root:

```sh
UV_CACHE_DIR=.cache/uv uv run ruff format src tests scripts
UV_CACHE_DIR=.cache/uv uv run ruff check src tests scripts --select F,ANN
UV_CACHE_DIR=.cache/uv uv run pytest -q
UV_CACHE_DIR=.cache/uv uv run python -m yugioh_tools validate
UV_CACHE_DIR=.cache/uv uv run python -m yugioh_tools build
UV_CACHE_DIR=.cache/uv uv run python -c 'from pathlib import Path; from yugioh_tools.build import load_dataset; from yugioh_tools.workbooks import import_workbook; assert import_workbook(Path("web/public/generated/combos.xlsx")) == load_dataset(Path("data")); print("workbook equality: confirmed")'
```

Expected: Ruff passes; all Python tests pass; validation/build retain only documented historical-route warnings; generated workbook equals canonical data after the optional friendly sheet is ignored.

No commit step: the user has not authorized commits.

## Self-review

- Spec coverage: every approved readable field, dynamic step behavior, branch/outcome qualification, source resolution, formula safety, optional-sheet import behavior, and documentation requirement is assigned to Task 1.
- Step scan: this is one cohesive adapter change with one TDD/review boundary; splitting export and import would leave an intermediate workbook that cannot round-trip.
- Type consistency: existing public signatures remain unchanged; no downstream interface migration is required.
- Review focus: all five failure modes have explicit tests in Step 1.
- Proportion: one focused task is appropriate for the small approved change; no new module or dependency is introduced.
