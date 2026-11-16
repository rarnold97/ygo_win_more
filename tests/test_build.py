import json
from pathlib import Path

from pytest import MonkeyPatch

from yugioh_tools.build import build_dataset
from yugioh_tools.models import Dataset, Deck, Source
from yugioh_tools.workbooks import import_workbook


def test_static_build_other_archetype(dataset: Dataset, tmp_path: Path) -> None:
    build_dataset(dataset, tmp_path)
    assert import_workbook(tmp_path / "combos.xlsx") == dataset
    assert (
        json.loads((tmp_path / "content.json").read_text())["guides"][0]["id"]
        == "synthetic"
    )
    assert (tmp_path / "schema.json").exists()
    assert (tmp_path / "csv" / "Steps.csv").exists()


def test_build_deduplicates_mirrored_tournament_evidence_without_mutating_input(
    dataset: Dataset, tmp_path: Path
) -> None:
    from datetime import date

    dataset.sources.extend(
        [
            Source(id="one", title="Mirror one", kind="tournament"),
            Source(id="two", title="Mirror two", kind="tournament"),
        ]
    )
    first: Deck = Deck(
        id="original",
        main=[1],
        event="Regional",
        player="Alice",
        event_date=date(2026, 10, 25),
        sources=["one"],
        format="TCG Advanced",
        variant="Synthetic",
        banlist="2026-10-19",
    )
    mirror: Deck = first.model_copy(
        deep=True, update={"id": "mirror", "sources": ["two"]}
    )
    dataset.decks.extend([first, mirror])

    build_dataset(dataset, tmp_path)

    published: dict[str, object] = json.loads((tmp_path / "content.json").read_text())
    published_decks: list[dict[str, object]] = published["decks"]  # type: ignore[assignment]
    assert len(published_decks) == 1
    assert published_decks[0]["sources"] == ["one", "two"]
    assert len(dataset.decks) == 2
    assert dataset.decks[0].sources == ["one"]


def test_invalid_deck_filename_leaves_existing_output_untouched(
    dataset: Dataset, tmp_path: Path
) -> None:
    import pytest

    output: Path = tmp_path / "generated"
    output.mkdir()
    sentinel: Path = output / "sentinel.txt"
    sentinel.write_text("prior release")
    dataset.decks.append(Deck(id="../unsafe", main=[1]))

    with pytest.raises(ValueError, match="safe filename"):
        build_dataset(dataset, output)

    assert sentinel.read_text() == "prior release"
    assert sorted(path.name for path in output.iterdir()) == ["sentinel.txt"]


def test_export_failure_leaves_existing_output_untouched(
    dataset: Dataset, tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    import pytest

    from yugioh_tools import build

    output: Path = tmp_path / "generated"
    output.mkdir()
    sentinel: Path = output / "sentinel.txt"
    sentinel.write_text("prior release")

    def fail_export(dataset: Dataset, path: Path) -> None:
        raise RuntimeError("injected export failure")

    monkeypatch.setattr(build, "export_workbook", fail_export)
    with pytest.raises(RuntimeError, match="injected export failure"):
        build_dataset(dataset, output)

    assert sentinel.read_text() == "prior release"
    assert sorted(path.name for path in output.iterdir()) == ["sentinel.txt"]


def test_cli_accepts_reviewed_dataset(dataset: Dataset, tmp_path: Path) -> None:
    import subprocess
    import sys

    source: Path = tmp_path / "dataset.json"
    source.write_text(dataset.model_dump_json())
    output: Path = tmp_path / "site"
    result: subprocess.CompletedProcess[str] = subprocess.run(
        [
            sys.executable,
            "-m",
            "yugioh_tools",
            "build",
            "--dataset",
            str(source),
            "--output",
            str(output),
        ],
        capture_output=True,
        text=True,
        timeout=15,
    )
    assert result.returncode == 0, result.stderr
    assert (output / "content.json").exists()


def test_delayed_medius_recovery_requirement_only_applies_to_nibiru_branch() -> None:
    guide: dict[str, object] = json.loads(
        Path("data/guides/trif-medius.json").read_text()
    )
    combos: list[dict[str, object]] = guide["combos"]  # type: ignore[assignment]
    combo: dict[str, object] = next(
        item for item in combos if item["id"] == "delayed-medius-effect"
    )
    branches: list[dict[str, object]] = combo["branches"]  # type: ignore[assignment]
    assert all(
        not branch["requirements"] for branch in branches if branch["id"] != "branch1"
    )
    nibiru: dict[str, object] = next(
        branch for branch in branches if branch["id"] == "branch1"
    )
    assert nibiru["requirements"]


def test_snapshot_identity_and_date_must_match(dataset: Dataset) -> None:
    from datetime import date

    import pytest

    from yugioh_tools.build import validate_dataset

    dataset.guides[0].banlist = "1900-01-01"
    with pytest.raises(ValueError):
        validate_dataset(dataset, Path("data/TCG_banlists/2026-10-19.md"))
    dataset.guides[0].banlist = "2026-10-19"
    dataset.guides[0].as_of = date(2026, 10, 18)
    with pytest.raises(ValueError):
        validate_dataset(dataset, Path("data/TCG_banlists/2026-10-19.md"))
