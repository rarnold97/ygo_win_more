from pathlib import Path
from openpyxl import Workbook, load_workbook
from openpyxl.worksheet.worksheet import Worksheet
import pytest
from yugioh_tools.models import Combo, Dataset, Source
from yugioh_tools.workbooks import export_workbook, import_workbook, export_csv


def test_workbook_roundtrip(dataset: Dataset, tmp_path: Path) -> None:
    path: Path = tmp_path / "guide.xlsx"
    export_workbook(dataset, path)
    assert import_workbook(path) == dataset
    book: Workbook = load_workbook(path)
    assert {"Combos", "Steps", "Branches", "Outcomes", "Cards", "Sources"} <= set(
        book.sheetnames
    )
    assert all(cell.data_type != "f" for sheet in book for row in sheet for cell in row)
    export_csv(dataset, tmp_path / "csv")
    assert (tmp_path / "csv" / "Steps.csv").exists()
    assert "=never execute" in (tmp_path / "csv" / "Guides.csv").read_text()


def test_human_readable_combo_guide(dataset: Dataset, tmp_path: Path) -> None:
    dataset.sources[0].url = "https://example.test/source"
    dataset.sources.append(
        Source(
            id="step-source",
            title="Step-specific source",
            kind="reference",
            path="notes/step-source.md",
        )
    )
    dataset.guides[0].combos[0].title = "=Literal combo title"
    dataset.guides[0].combos.append(
        Combo.model_validate(
            {
                "id": "long-route",
                "title": "Long route",
                "variant": "other",
                "starters": [1],
                "requirements": [
                    {
                        "cards": [1],
                        "count": 1,
                        "kind": "monster",
                        "description": "A spare body",
                    }
                ],
                "assumptions": ["Open field"],
                "entry": "a",
                "steps": [
                    {
                        "id": "a",
                        "action": "Summon the starter",
                        "cards": [1],
                        "explanation": "Begin the route.",
                        "zone": "Monster Zone",
                        "costs": ["Discard one card"],
                        "locks_added": ["Use only synthetic monsters"],
                        "citations": ["test"],
                    },
                    {
                        "id": "b",
                        "action": "Convert it into the endpoint",
                        "cards": [1],
                        "citations": ["step-source"],
                    },
                ],
                "branches": [
                    {
                        "id": "ab",
                        "source": "a",
                        "target": "b",
                        "condition": "If uninterrupted",
                        "category": "choice",
                        "requirements": [
                            {
                                "count": 1,
                                "kind": "monster",
                                "description": "Keep another monster",
                            }
                        ],
                    }
                ],
                "outcomes": [
                    {
                        "id": "main",
                        "step": "b",
                        "board": [1],
                        "usage": "Use the endpoint.",
                        "follow_up": "Recover the starter.",
                    }
                ],
                "citations": ["test"],
                "review": "source-checked",
                "legality": "unverified",
                "warnings": ["Verify the line"],
            }
        )
    )
    path: Path = tmp_path / "guide.xlsx"
    export_workbook(dataset, path)
    book: Workbook = load_workbook(path)
    sheet: Worksheet = book["Combo Guide"]
    headers: list[str] = [str(cell.value) for cell in sheet[1]]
    rows: list[dict[str, object]] = [
        dict(zip(headers, (cell.value for cell in row), strict=True))
        for row in sheet.iter_rows(min_row=2)
    ]
    assert len(rows) == 2
    assert "Step 1" in headers and "Step 2" in headers
    short: dict[str, object] = next(
        row for row in rows if row["Combo"] == "=Literal combo title"
    )
    long: dict[str, object] = next(row for row in rows if row["Combo"] == "Long route")
    assert short["Step 2"] is None
    assert "@literal" in str(short["Step 1"])
    assert "Synthetic card" in str(long["Starters"])
    assert "Summon the starter" in str(long["Step 1"])
    assert "Synthetic card" in str(long["Step 1"])
    assert "Step 1 → Step 2" in str(long["Branches"])
    assert "If uninterrupted" in str(long["Branches"])
    assert "Keep another monster" in str(long["Branches"])
    assert "Synthetic card" in str(long["Outcomes"])
    assert "Use the endpoint." in str(long["Outcomes"])
    assert "Recover the starter." in str(long["Outcomes"])
    assert "Fixture" in str(long["Sources"])
    assert "https://example.test/source" in str(long["Sources"])
    assert "Step-specific source" in str(long["Sources"])
    assert "notes/step-source.md" in str(long["Sources"])
    assert all(cell.data_type != "f" for row in sheet for cell in row)
    assert import_workbook(path) == dataset


def test_combo_guide_handles_empty_combos_and_unknown_cards(
    dataset: Dataset, tmp_path: Path
) -> None:
    unknown: Dataset = dataset.model_copy(deep=True)
    unknown.guides[0].combos[0].steps[0].cards = [999]
    unknown_path: Path = tmp_path / "unknown.xlsx"
    export_workbook(unknown, unknown_path)
    unknown_book: Workbook = load_workbook(unknown_path)
    unknown_sheet: Worksheet = unknown_book["Combo Guide"]
    step_column: int = [cell.value for cell in unknown_sheet[1]].index("Step 1") + 1
    assert "Unknown card 999" in str(unknown_sheet.cell(2, step_column).value)

    empty: Dataset = dataset.model_copy(deep=True)
    empty.guides[0].combos = []
    empty_path: Path = tmp_path / "empty.xlsx"
    export_workbook(empty, empty_path)
    empty_book: Workbook = load_workbook(empty_path)
    headers: list[object] = [cell.value for cell in empty_book["Combo Guide"][1]]
    assert "Step 1" in headers
    assert empty_book["Combo Guide"].max_row == 1


def test_combo_guide_is_optional_and_ignored_on_import(
    dataset: Dataset, tmp_path: Path
) -> None:
    path: Path = tmp_path / "guide.xlsx"
    export_workbook(dataset, path)
    book: Workbook = load_workbook(path)
    book["Combo Guide"]["A2"] = "User-edited presentation"
    book.save(path)
    assert import_workbook(path) == dataset

    book = load_workbook(path)
    del book["Combo Guide"]
    book.save(path)
    assert import_workbook(path) == dataset

    book = load_workbook(path)
    book.create_sheet("Unexpected Sheet")
    book.save(path)
    with pytest.raises(ValueError, match="sheets do not match"):
        import_workbook(path)


def test_workbook_broken_graph(dataset: Dataset, tmp_path: Path) -> None:
    path: Path = tmp_path / "guide.xlsx"
    export_workbook(dataset, path)
    book: Workbook = load_workbook(path)
    sheet: Worksheet = book["Outcomes"]
    column: int = [cell.value for cell in sheet[1]].index("step") + 1
    sheet.cell(2, column, '"missing"')
    book.save(path)
    with pytest.raises(ValueError):
        import_workbook(path)


def test_temp_workbook_rejected(tmp_path: Path) -> None:
    with pytest.raises(ValueError):
        import_workbook(tmp_path / "~$temp.xlsx")


def test_two_guide_roundtrip(dataset: Dataset, tmp_path: Path) -> None:
    dataset.guides[0].deck_ids = []
    dataset.guides.append(
        dataset.guides[0].model_copy(deep=True, update={"id": "second"})
    )
    dataset.guides[1].combos[0].steps[0].action = "Distinct second guide action"
    path: Path = tmp_path / "two-guides.xlsx"
    export_workbook(dataset, path)
    assert import_workbook(path) == dataset


def test_combined_guide_export(tmp_path: Path) -> None:
    import re

    from yugioh_tools.build import load_dataset
    from yugioh_tools.models import Guide

    dataset: Dataset = load_dataset(Path("data"))
    guides: dict[str, Guide] = {g.id: g for g in dataset.guides}
    assert "toon" in guides
    path: Path = tmp_path / "combined.xlsx"
    export_workbook(dataset, path)
    assert import_workbook(path) == dataset
    sheet: Worksheet = load_workbook(path)["Combo Guide"]
    headers: list[str] = [str(c.value) for c in sheet[1]]
    rows: dict[str, dict[str, object]] = {
        str(r[1]): dict(zip(headers, r, strict=True))
        for r in sheet.iter_rows(min_row=2, values_only=True)
    }
    names: dict[int, str] = {c.id: c.name for c in dataset.cards}
    route: Combo
    for route in guides["toon"].combos:
        row: dict[str, object] = rows[route.title]
        for cid in route.deck_targets + route.deck_requirements.get("extra", []):
            assert names[cid] in str(row["Requirements"])
        for i, step in enumerate(route.steps, 1):
            action: str = str(row[f"Step {i}"])
            assert step.action in action and not re.search(r"[0-9a-f]{64}", action)
