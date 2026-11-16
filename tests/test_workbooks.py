from pathlib import Path
from openpyxl import Workbook, load_workbook
from openpyxl.worksheet.worksheet import Worksheet
import pytest
from yugioh_tools.models import Dataset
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
