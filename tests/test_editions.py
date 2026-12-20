import json
import os
import shutil
import subprocess
import sys
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
from threading import Event
from typing import Any, Literal

import pytest

from yugioh_tools.build import build_dataset
from yugioh_tools.editions import (
    MetaEdition,
    MetaIndex,
    edition_index,
    publish_edition,
    reviewed_candidate,
    content_digest,
)
from yugioh_tools.evidence import Review
from yugioh_tools.meta import MetaCandidate, prepare_meta
from yugioh_tools.models import Dataset

DAY: date = date(2026, 12, 19)
STAMP: datetime = datetime(2026, 12, 19, 18, tzinfo=UTC)
REVIEW: Review = Review(
    reviewer="Editor",
    checked=DAY,
    citations=["toon-trif-40"],
    reason="Checked timing and coverage; statistics may be unavailable.",
)


@pytest.fixture
def root(tmp_path: Path) -> Path:
    data: Path = tmp_path / "data"
    data.mkdir()
    name: str
    for name in ("cards.json", "sources.json", "decks.json"):
        shutil.copyfile(Path("data") / name, data / name)
    for name in ("research", "TCG_banlists", "guides"):
        shutil.copytree(Path("data") / name, data / name)
    (data / "research/finishes.json").write_text("[]")
    (data / "research/finishes-coverage.json").unlink(missing_ok=True)
    for name in ("sources.json", "research/advice.json", "research/releases.json"):
        path: Path = data / name
        path.write_text(path.read_text().replace("2026-12-19", "2026-12-15"))
    return data


def later_list(root: Path) -> None:
    directory: Path = root / "TCG_banlists"
    text: str = (directory / "2026-10-19.md").read_text()
    (directory / "later.md").write_text(
        text.replace("Effective date: 2026-10-19", "Effective date: 2026-12-19")
    )


def publish(
    root: Path,
    day: int,
    *,
    kind: Literal["release", "backfill", "correction"] = "release",
    revision: int = 1,
    previous: str | None = None,
    review: Review = REVIEW,
    changes: str = "Reviewed timing",
    stamp: datetime = STAMP,
) -> MetaEdition:
    return publish_edition(
        root,
        prepare_meta(root, DAY.replace(day=day)),
        revision=revision,
        kind=kind,
        previous_id=previous,
        changes=changes,
        review=review,
        published_at=stamp,
    )


def test_frozen_history(root: Path, tmp_path: Path, dataset: Dataset) -> None:
    first: MetaEdition = publish(root, 16)
    assert first.id == "2026-10-19--2026-12-16--r1"
    relative: Path = Path("meta/editions") / f"{first.id}.json"
    original: bytes = (root / relative).read_bytes() + b"\n"
    (root / relative).write_bytes(original)
    publish(root, 18)
    later_list(root)
    notes: Path = root / "research/advice.json"
    notes.write_text(
        notes.read_text()
        .replace("2026-10-19", "2026-12-19")
        .replace("2026-12-15", "2026-12-19")
    )
    newest: MetaEdition = publish(root, 19)
    site: Path = tmp_path / "site"
    old_path: Path = site / relative
    build_dataset(dataset, site, meta_root=root)
    shutil.rmtree(site)
    name: str
    for name in (
        "cards.json",
        "research/advice.json",
        "research/engines.json",
        "sources.json",
    ):
        (root / name).write_text("changed")
    build_dataset(dataset, site, meta_root=root)
    assert old_path.read_bytes() == original
    index: MetaIndex = MetaIndex.model_validate_json(
        (site / "meta/index.json").read_bytes()
    )
    assert len(index.editions) == 3 and index.current_id == newest.id
    assert not index.stale


def test_revision_policy(root: Path) -> None:
    old: MetaEdition = publish(root, 16)
    newest: MetaEdition = publish(root, 18)
    back: MetaEdition = publish(root, 19, kind="backfill")
    publish(root, 19, kind="correction", revision=2, previous=back.id)
    publish(root, 16, kind="correction", revision=2, previous=old.id)
    index: MetaIndex = edition_index(root, DAY)
    assert index.current_id == newest.id
    with pytest.raises(ValueError):
        publish(root, 18)
    predecessor: str
    for predecessor in ("../bad", old.id, "2026-10-19--2026-12-18--r2"):
        with pytest.raises(ValueError):
            publish(root, 18, kind="correction", revision=3, previous=predecessor)
    second: MetaEdition = publish(
        root, 18, kind="correction", revision=2, previous=newest.id
    )
    tenth: MetaEdition = publish(
        root, 18, kind="correction", revision=10, previous=second.id
    )
    assert edition_index(root, DAY).current_id == tenth.id
    path: Path = root / "meta/editions" / f"{second.id}.json"
    path.rename(path.with_suffix(".missing"))
    with pytest.raises(ValueError):
        edition_index(root, DAY)
    path.with_suffix(".missing").rename(path)
    path.write_text(path.read_text().replace("Reviewed timing", "Edited timing"))
    with pytest.raises(ValueError, match="digest"):
        edition_index(root, DAY)


def test_review_boundary(root: Path) -> None:
    with pytest.raises(ValueError):
        publish(root, 18, stamp=datetime.now(UTC) + timedelta(days=1))
    change: dict[str, Any]
    for change in [
        {"checked": DAY.replace(day=17)},
        {"checked": DAY.replace(day=20)},
        {"citations": ["missing"]},
        {"reviewer": " "},
        {"reason": "see /Users/editor/file"},
    ]:
        with pytest.raises(ValueError):
            publish(root, 18, review=REVIEW.model_copy(update=change))
    note: str
    for note in (
        " ",
        "file:///tmp/test",
        "see C:\\private\\notes",
        "video_transcripts/private.txt",
    ):
        with pytest.raises(ValueError):
            publish(root, 18, changes=note)
    candidate: MetaCandidate = prepare_meta(root, DAY)
    candidate.advice[0].status = "draft"
    with pytest.raises(ValueError):
        publish_edition(
            root,
            candidate,
            revision=1,
            kind="release",
            previous_id=None,
            changes="New",
            review=REVIEW,
            published_at=STAMP,
        )
    assert not edition_index(root, DAY).editions


def test_no_edition_and_stale(root: Path) -> None:
    assert edition_index(root, DAY).current_id is None
    old: MetaEdition = publish(root, 18)
    later_list(root)
    index: MetaIndex = edition_index(root, DAY)
    assert index.current_id == old.id
    assert index.stale


@pytest.fixture
def promoted(root: Path) -> Path:
    finishes: Path = root / "research/finishes.json"
    shutil.copyfile("data/sources.json", root / "sources.json")
    finishes.write_text(
        json.dumps(json.loads(Path("data/research/finishes.json").read_text())[:2])
    )
    (root / "research/finishes-coverage.json").write_text(
        json.dumps(
            {
                "effective": "2026-10-19",
                "cutoff": "2026-12-19",
                "complete": True,
                "count": 2,
                "sha256": sha256(finishes.read_bytes()).hexdigest(),
            }
        )
    )
    return finishes


def test_refresh_and_publish_failure(
    root: Path, tmp_path: Path, dataset: Dataset, promoted: Path
) -> None:
    finishes: Path = promoted
    edition: MetaEdition = publish(root, 19)
    assert edition.observations
    site: Path = tmp_path / "site"
    build_dataset(dataset, site, meta_root=root)
    previous_site: Path = site / "meta/index.json"
    before: bytes = previous_site.read_bytes()
    finishes.write_text("[]")
    with pytest.raises(ValueError):
        publish(root, 19, kind="correction", revision=2, previous=edition.id)
    assert previous_site.read_bytes() == before
    (root / "meta/editions/wrong.json").write_text(edition.model_dump_json())
    with pytest.raises(ValueError):
        build_dataset(dataset, site, meta_root=root)
    assert previous_site.read_bytes() == before


def test_destination_alias(root: Path, dataset: Dataset, tmp_path: Path) -> None:
    alias: Path = tmp_path / "alias"
    alias.symlink_to(root, target_is_directory=True)
    path: Path
    for path in (alias / "meta", root / "meta/editions", root, root.parent):
        with pytest.raises(ValueError):
            build_dataset(dataset, path, meta_root=root)
    assert (root / "cards.json").exists()


def cli(root: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "yugioh_tools", *args, "--data", str(root)],
        check=False,
        capture_output=True,
        text=True,
        timeout=30,
    )


def test_cli_review(root: Path, tmp_path: Path) -> None:
    path: Path = root / "cache/meta-candidate.json"
    command: list[str] = ["prepare-meta", "--as-of", str(DAY), "--output"]
    assert cli(root, *command, str(root / "cards.json")).returncode != 0
    result: subprocess.CompletedProcess[str] = cli(root, *command, str(path))
    assert result.returncode == 0, result.stderr
    publish_args: tuple[str, str] = ("publish-meta", str(path))
    assert cli(root, *publish_args).returncode != 0
    request: dict[str, Any] = json.loads(path.read_text())
    request.update(review=REVIEW.model_dump(mode="json"), changes="First advice only")
    path.write_text(json.dumps(dict(request, digest="0" * 64)))
    assert cli(root, *publish_args).returncode != 0
    path.write_text(json.dumps(request))
    notes: Path = root / "research/advice.json"
    original: str = notes.read_text()
    notes.write_text(original.replace("Send Veiler", "Discard Veiler"))
    assert cli(root, *publish_args).returncode != 0
    notes.write_text(original)
    result = cli(root, *publish_args)
    assert result.returncode == 0, result.stderr
    output: Path = tmp_path / "output"
    result = cli(root, "build", "--output", str(output))
    assert result.returncode == 0, result.stderr
    assert (
        json.loads((output / "meta/index.json").read_text())["current_id"]
        == "2026-10-19--2026-12-19--r1"
    )


def test_hidden_archive_metadata(root: Path) -> None:
    edition: MetaEdition = publish(root, 18)
    path: Path = root / "meta/editions" / f"{edition.id}.json"
    path.write_text(
        path.read_text().replace("{", '{"changes":"/Users/private/transcript",', 1)
    )
    with pytest.raises(ValueError):
        edition_index(root, DAY)


def test_private_review_url(root: Path) -> None:
    with pytest.raises(ValueError):
        publish(root, 18, changes="Details at http://127.0.0.1:8080/notes")


def test_output_contains_input_alias(
    root: Path, tmp_path: Path, dataset: Dataset
) -> None:
    output: Path = tmp_path / "output"
    output.mkdir()
    link: Path = output / "data"
    link.symlink_to(root, target_is_directory=True)
    with pytest.raises(ValueError):
        build_dataset(dataset, output, meta_root=link)
    assert link.is_symlink()


def test_truncated_nonempty_replacement(root: Path, promoted: Path) -> None:
    first: MetaEdition = publish(root, 19)
    rows: list[dict[str, Any]] = json.loads(promoted.read_text())
    promoted.write_text(json.dumps(rows[:1]))
    assert len(prepare_meta(root, DAY).observations) == 1
    with pytest.raises(ValueError, match="coverage"):
        publish(root, 19, kind="correction", revision=2, previous=first.id)
    assert edition_index(root, DAY).current_id == first.id
    assert len(edition_index(root, DAY).editions) == 1


@pytest.mark.parametrize(
    "change",
    [
        None,
        {"complete": False},
        {"count": 1},
        {"sha256": "0" * 64},
        {"cutoff": "2026-12-18"},
        {"effective": "2026-10-18"},
    ],
)
def test_statistical_coverage(
    root: Path, promoted: Path, change: dict[str, Any] | None
) -> None:
    coverage: Path = promoted.with_name("finishes-coverage.json")
    if change is None:
        coverage.unlink()
    else:
        coverage.write_text(json.dumps(json.loads(coverage.read_text()) | change))
    with pytest.raises(ValueError):
        publish(root, 19)


def test_reviewed_timestamp_drift(root: Path, promoted: Path) -> None:
    candidate: MetaCandidate = prepare_meta(root, DAY)
    original: datetime = candidate.observations[0].event_at
    candidate.observations[0].event_at = original.astimezone(
        timezone(timedelta(hours=1))
    )
    assert candidate == prepare_meta(root, DAY)
    with pytest.raises(ValueError, match="changed"):
        publish_edition(
            root,
            candidate,
            revision=1,
            kind="release",
            previous_id=None,
            changes="New",
            review=REVIEW,
            published_at=STAMP,
        )


def test_concurrent_corrections(root: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    initial: MetaEdition = publish(root, 18)
    ready: Event = Event()
    release: Event = Event()
    link: Callable[[str, Path], None] = os.link

    def pause_first(source: str, target: Path) -> None:
        if target.name.endswith("--r2.json"):
            ready.set()
            assert release.wait(10)
        link(source, target)

    monkeypatch.setattr(os, "link", pause_first)
    with ThreadPoolExecutor(max_workers=2) as pool:
        first: Future[MetaEdition] = pool.submit(
            publish, root, 18, kind="correction", revision=2, previous=initial.id
        )
        assert ready.wait(10)
        other: Future[MetaEdition] = pool.submit(
            publish, root, 18, kind="correction", revision=3, previous=initial.id
        )
        try:
            with pytest.raises(TimeoutError):
                other.result(timeout=0.5)
        finally:
            release.set()
        winner: MetaEdition = first.result(timeout=10)
        with pytest.raises(ValueError):
            other.result(timeout=10)
    assert edition_index(root, DAY).current_id == winner.id


def test_cli_statistical_coverage(root: Path, promoted: Path) -> None:
    path: Path = root / "cache/meta-candidate.json"
    args: tuple[str, ...] = ("prepare-meta", "--as-of", str(DAY), "--output", str(path))
    result: subprocess.CompletedProcess[str] = cli(root, *args)
    assert result.returncode == 0, result.stderr
    request: dict[str, Any] = json.loads(path.read_text())
    request.update(review=REVIEW.model_dump(mode="json"), changes="Reviewed sample")
    path.write_text(json.dumps(request))
    result = cli(root, "publish-meta", str(path))
    assert result.returncode == 0, result.stderr
    promoted.write_text(json.dumps(json.loads(promoted.read_text())[:1]))
    assert cli(root, *args).returncode != 0
    assert json.loads(path.read_text()) == request


def test_empty_is_not_zero(root: Path) -> None:
    edition: MetaEdition = publish(root, 19)
    assert edition.report is None
    assert any("unavailable" in gap.lower() for gap in edition.gaps)


def test_collection_lag_and_drift(root: Path, promoted: Path) -> None:
    editorial: date = DAY.replace(day=20)
    candidate: MetaCandidate = reviewed_candidate(root, editorial)
    assert candidate.report and candidate.report.collection_cutoff == DAY
    assert candidate.cutoff == editorial and candidate.report.sample_size == 2
    assert any("2026-12-19" in gap for gap in candidate.gaps)
    manifest: Path = promoted.with_name("finishes-coverage.json")
    original: str = manifest.read_text()
    manifest.write_text(original.replace("2026-12-19", "2026-12-20"))
    with pytest.raises(ValueError, match="coverage"):
        reviewed_candidate(root, editorial)
    manifest.write_text(original)
    promoted.write_text("[]")
    with pytest.raises(ValueError, match="coverage"):
        reviewed_candidate(root, editorial)


@pytest.mark.parametrize("end", ["2026-10-18", "2026-12-21", "2026-12-18"])
def test_window_must_match_attestation(root: Path, promoted: Path, end: str) -> None:
    window: Path = promoted.with_name("meta-window.json")
    window.write_text(window.read_text().replace("2026-12-19", end))
    with pytest.raises(ValueError, match="coverage"):
        reviewed_candidate(root, DAY.replace(day=20))


def test_late_retrieval_is_not_attested(root: Path, promoted: Path) -> None:
    records: list[dict[str, Any]] = json.loads(promoted.read_text())
    records[0]["sources"][0]["retrieved"] = "2026-12-20"
    promoted.write_text(json.dumps(records))
    manifest: Path = promoted.with_name("finishes-coverage.json")
    manifest.write_text(
        json.dumps(
            json.loads(manifest.read_text())
            | {"sha256": sha256(promoted.read_bytes()).hexdigest()}
        )
    )
    with pytest.raises(ValueError, match="coverage"):
        reviewed_candidate(root, DAY.replace(day=20))


def test_frozen_rankings_recheck(root: Path, promoted: Path) -> None:
    editorial: date = DAY.replace(day=20)
    edition: MetaEdition = publish(
        root,
        20,
        review=REVIEW.model_copy(update={"checked": editorial}),
        stamp=datetime(2026, 12, 20, tzinfo=UTC),
    )
    assert edition.report and edition.report.collection_cutoff == DAY
    assert edition.report.collection_sha256 == sha256(promoted.read_bytes()).hexdigest()
    promoted.with_name("meta-rules.json").unlink()
    promoted.with_name("meta-card-names.json").unlink()
    assert edition_index(root, editorial).current_id == edition.id
    edition.report.unranked += 1
    payload: dict[str, Any] = edition.model_dump(mode="json", exclude={"digest"})
    payload["source_version"] = content_digest(
        edition.model_dump(mode="json", include=set(MetaCandidate.model_fields))
    )
    with pytest.raises(ValueError, match="ranking"):
        MetaEdition.model_validate(dict(payload, digest=content_digest(payload)))


@pytest.mark.parametrize(
    "note",
    [
        "see data/cache/private.json",
        "javascript:alert(1)",
        "see data\\cache\\private.json",
        "see https://example.org/?file=%2FUsers%2Feditor%2Flesson.md",
        "see https://example.org/#file=/Users/editor/lesson.md",
        "see notes/lesson.md",
        "see %2FUsers%2Feditor%2Flesson",
    ],
)
def test_private_changes(root: Path, note: str) -> None:
    with pytest.raises(ValueError):
        publish(root, 18, changes=note)


def test_quarantine_requires_reconciliation(root: Path, promoted: Path) -> None:
    rows: list[dict[str, Any]] = json.loads(promoted.read_text())
    rows[0]["deck"]["extra"] = [59581480]
    promoted.write_text(json.dumps(rows))
    manifest: Path = root / "research/finishes-coverage.json"
    coverage: dict[str, Any] = json.loads(manifest.read_text())
    coverage["sha256"] = sha256(promoted.read_bytes()).hexdigest()
    manifest.write_text(json.dumps(coverage))
    with pytest.raises(ValueError, match="coverage"):
        reviewed_candidate(root, DAY)
    assert [o.id for o in prepare_meta(root, DAY).observations] == [rows[1]["id"]]
