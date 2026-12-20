from datetime import date
from pathlib import Path

import pytest
from pydantic import TypeAdapter, ValidationError

from yugioh_tools import meta
from yugioh_tools.tournaments import Finish

START: date = date(2026, 10, 19)
END: date = date(2026, 12, 20)
ROWS: list[Finish] = TypeAdapter(list[Finish]).validate_json(
    Path("data/research/finishes.json").read_bytes()
)


def result(label: str, index: int, placement: int = 2) -> Finish:
    row: Finish = next(r for r in ROWS if r.provider_label == label).model_copy(
        deep=True
    )
    row.id = f"row-{index:03}"
    row.deck.player = row.id
    row.deck.event = "Regional"
    row.event_at = ROWS[0].event_at
    row.deck.event_date = row.event_at.date()
    row.placement = placement
    return row


def test_cap_after_dedup() -> None:
    labels: list[str] = [
        "Toon",
        "Angelechy",
        "Elfnote",
        "Artmage",
        "Branded",
        "Maliss",
        "Sacred Beast",
        "Unchained",
        "Raise Moon",
        "Radiant Typhoon",
        "Sky Striker",
    ]
    rows: list[Finish] = [result(labels[i % 11], i) for i in range(101)]
    report: meta.MetaReport = meta.rank_meta(rows + rows[-5:], START, END)
    assert report.sample_size == 100
    assert len(report.rows) == 10
    assert report.sample_ids == [f"row-{i:03}" for i in range(100, 0, -1)]
    assert report.unranked == 0 and report.below_top_ten == 9


def test_unranked_share() -> None:
    unknown: Finish = result("Toon", 3)
    unknown.deck.main = [i for i in unknown.deck.main if i != 45536531]
    report: meta.MetaReport = meta.rank_meta(
        [result("Ryzeal Toon", 1), result("Toon Tri-Brigade", 2), unknown], START, END
    )
    assert report.unranked == 1
    assert report.rows[0].share == 2 / 3
    assert report.rows[0].parent_id == "toon"


def test_ties_and_coverage() -> None:
    rows: list[Finish] = [
        result("Toon", 1, 1),
        result("Elfnote", 2),
        result("Angelechy", 3),
    ]
    rows[0].side_known = False
    rows[0].deck.side = []
    rows[1].deck.side = [10045474]  # Two copies already in Main.
    rows[2].deck.side = []
    rows[2].deck.event = "Other"
    report: meta.MetaReport = meta.rank_meta(rows, START, END)
    assert [(r.parent_id, r.wins, r.events) for r in report.rows] == [
        ("toon", 1, 1),
        ("angelechy", 0, 1),
        ("elfnote", 0, 1),
    ]
    assert report.event_count == 2 and report.missing_side == 1
    assert report.zone_usage["side"] == {10045474: (1, 2)}
    assert report.field_usage is None


def test_mixed_and_excluded() -> None:
    mixed: Finish = result("Angelechy Toon", 1)
    mixed.provider_label = "Toon"
    excluded: Finish = next(
        r for r in ROWS if r.id == "ygm-6b0b03a09e8b7a3a8eee6504"
    ).model_copy(deep=True)
    excluded.provider_label = "Toon"
    report: meta.MetaReport = meta.rank_meta([mixed, excluded], START, END)
    assert report.unranked == 2 and not report.rows
    assert set(report.matched_cards[mixed.id]) == {"toon", "angelechy"}
    assert excluded.id in report.exclusions


def test_rank_meta_obeys_declared_collection_end() -> None:
    late: Finish = result("Toon", 1)
    late.sources[0].retrieved = END
    report: meta.MetaReport = meta.rank_meta([late, result("Angelechy", 2)], START, END)
    assert report.sample_ids == ["row-002"]
    assert report.collection_cutoff == date(2026, 12, 19)


def test_package_requires_extra_and_preserves_evidence() -> None:
    complete: Finish = result("Ryzeal Toon", 1)
    missing: Finish = result("Ryzeal Toon", 2)
    missing.deck.extra = [i for i in missing.deck.extra if i != 7511613]
    report: meta.MetaReport = meta.rank_meta([complete, missing], START, END)
    assert report.parents == {"row-001": "toon", "row-002": None}
    assert set(report.matched_cards[complete.id]["toon"]) == {
        45536531,
        7293697,
        8633261,
        34022970,
        7511613,
    }
    assert report.rules.packages["Ryzeal Toon"].parent_id == "toon"


@pytest.mark.parametrize(
    "signals", [[45536531, 45536531], [45536531, 7293697, 45536531]]
)
def test_reject_duplicate_core_signals(signals: list[int]) -> None:
    with pytest.raises(ValidationError, match="distinct"):
        meta.Core(name="Toon", main=signals)


def test_forbidden_side_in_study_and_ranking(caplog: pytest.LogCaptureFixture) -> None:
    from yugioh_tools.build import load_dataset, project_study, StudyBundle
    from yugioh_tools.models import Dataset
    from yugioh_tools.evidence import load_evidence
    from yugioh_tools.variants import RuleSet

    root: Path = Path("data")
    dataset: Dataset = load_dataset(root)
    rules: RuleSet = RuleSet.model_validate_json(
        (root / "research/engines.json").read_bytes()
    )
    bad: Finish = next(
        r for r in ROWS if r.id == "ygm-6b240201cdbc19e385ef0bb7"
    ).model_copy(deep=True)
    bad.deck.side = [59581480]
    study: StudyBundle = project_study(
        dataset, load_evidence(root, dataset), rules, [bad]
    )
    assert not study.usage
    assert bad.id in caplog.text and "Tinia" in caplog.text
    assert meta.rank_meta([bad], START, END).sample_size == 0
