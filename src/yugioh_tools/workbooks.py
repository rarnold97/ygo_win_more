import csv
import json
from pathlib import Path
from typing import Any, TextIO
from zipfile import ZipFile
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill
from yugioh_tools.models import Dataset


def content_tables(dataset: Dataset) -> dict[str, list[dict[str, Any]]]:
    data: dict[str, Any] = dataset.model_dump(mode="json")
    tables: dict[str, list[dict[str, Any]]] = {
        "Metadata": [{"schema_version": data["schema_version"]}],
        "Cards": data["cards"],
        "Sources": data["sources"],
        "Decks": data["decks"],
        "Guides": [],
        "Combos": [],
        "Steps": [],
        "Branches": [],
        "Outcomes": [],
    }
    guide: dict[str, Any]
    for guide in data["guides"]:
        combos: list[dict[str, Any]] = guide.pop("combos")
        tables["Guides"].append(guide)
        combo: dict[str, Any]
        for combo in combos:
            category: str
            for category in ("Steps", "Branches", "Outcomes"):
                records: list[dict[str, Any]] = combo.pop(category.lower())
                tables[category].extend(
                    dict(guide_id=guide["id"], combo_id=combo["id"], **record)
                    for record in records
                )
            tables["Combos"].append(dict(guide_id=guide["id"], **combo))
    return tables


def export_workbook(dataset: Dataset, path: Path) -> None:
    book: Workbook = Workbook()
    book.remove(book.active)
    name: str
    records: list[dict[str, Any]]
    for name, records in content_tables(dataset).items():
        sheet: Any = book.create_sheet(name)
        headers: list[str] = list(records[0]) if records else ["id"]
        sheet.append(headers)
        record: dict[str, Any]
        for record in records:
            sheet.append(
                [json.dumps(record.get(key), ensure_ascii=False) for key in headers]
            )
        sheet.freeze_panes = "A2"
        sheet.auto_filter.ref = sheet.dimensions
        cell: Any
        for cell in sheet[1]:
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="223B39")
        for cell in sheet[1]:
            sheet.column_dimensions[cell.column_letter].width = 35
    path.parent.mkdir(parents=True, exist_ok=True)
    book.save(path)


def import_workbook(path: Path) -> Dataset:
    if path.name.startswith("~$") or path.stat().st_size > 10 * 1024 * 1024:
        raise ValueError("Temporary or oversized workbook")
    archive: ZipFile
    with ZipFile(path) as archive:
        if sum(info.file_size for info in archive.infolist()) > 50 * 1024 * 1024:
            raise ValueError("Workbook expands beyond 50 MiB")
    book: Any = load_workbook(path, read_only=True, data_only=False)
    tables: dict[str, list[dict[str, Any]]] = {}
    sheet: Any
    for sheet in book:
        rows: Any = sheet.iter_rows()
        first: Any = next(rows, ())
        headers: list[str] = [str(cell.value) for cell in first]
        if len(headers) != len(set(headers)):
            raise ValueError("Duplicate workbook columns")
        tables[sheet.title] = []
        row: Any
        for row in rows:
            if all(cell.value is None for cell in row):
                continue
            if any(cell.data_type == "f" for cell in row):
                raise ValueError("Formula cells are not accepted")
            tables[sheet.title].append(
                {
                    key: json.loads(cell.value)
                    for key, cell in zip(headers, row, strict=True)
                    if cell.value is not None
                }
            )
    book.close()
    if set(tables) != {
        "Metadata",
        "Cards",
        "Sources",
        "Decks",
        "Guides",
        "Combos",
        "Steps",
        "Branches",
        "Outcomes",
    }:
        raise ValueError("Workbook sheets do not match schema version 1")
    data: dict[str, Any] = dict(
        tables["Metadata"][0],
        cards=tables["Cards"],
        sources=tables["Sources"],
        decks=tables["Decks"],
        guides=tables["Guides"],
    )
    consumed: dict[str, int] = {
        name: 0 for name in ("Combos", "Steps", "Branches", "Outcomes")
    }
    guide: dict[str, Any]
    for guide in data["guides"]:
        guide["combos"] = []
        combo: dict[str, Any]
        for combo in tables["Combos"]:
            if combo["guide_id"] != guide["id"]:
                continue
            consumed["Combos"] += 1
            result: dict[str, Any] = {
                key: value for key, value in combo.items() if key != "guide_id"
            }
            category: str
            for category in ("Steps", "Branches", "Outcomes"):
                result[category.lower()] = [
                    {
                        key: value
                        for key, value in record.items()
                        if key not in ("guide_id", "combo_id")
                    }
                    for record in tables[category]
                    if record["guide_id"] == guide["id"]
                    and record["combo_id"] == combo["id"]
                ]
                consumed[category] += len(result[category.lower()])
            guide["combos"].append(result)
    if any(consumed[name] != len(tables[name]) for name in consumed):
        raise ValueError("Orphan workbook rows")
    return Dataset.model_validate(data)


def export_csv(dataset: Dataset, directory: Path) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    name: str
    records: list[dict[str, Any]]
    for name, records in content_tables(dataset).items():
        headers: list[str] = list(records[0]) if records else ["id"]
        stream: TextIO
        with (directory / f"{name}.csv").open(
            "w", newline="", encoding="utf-8"
        ) as stream:
            writer: Any = csv.writer(stream)
            writer.writerow(headers)
            record: dict[str, Any]
            for record in records:
                writer.writerow(
                    [json.dumps(record.get(key), ensure_ascii=False) for key in headers]
                )
