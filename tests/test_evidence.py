import json
from pathlib import Path
from typing import Any

import pytest

from yugioh_tools.build import validate_dataset
from yugioh_tools.models import Combo, Dataset, Deck, Source, Variant


@pytest.fixture
def advice_data(dataset: Dataset, tmp_path: Path) -> dict[str, Any]:
    dataset.guides[0].variants = [Variant(id="tri-brigade", title="Tri-Brigade")]
    dataset.cards[0].sources.append("text")
    dataset.sources.extend(
        [
            Source(id="text", kind="card-text", title="Card text"),
            Source(
                id="product",
                kind="official",
                title="TCG product",
                url="https://www.yugioh-card.com/en/products/test/",
            ),
        ]
    )
    (tmp_path / "research").mkdir()
    (tmp_path / "research/releases.json").write_text(
        json.dumps(
            [
                {
                    "card": 1,
                    "available": "2026-10-01",
                    "region": "NA",
                    "source": "product",
                }
            ]
        )
    )
    return {
        "id": "tip",
        "opponent_id": "synthetic",
        "cards": [1],
        "citations": ["text"],
        "category": "hand-trap",
        "direction": "second",
        "window": "Main Phase",
        "trigger": "Opponent activates",
        "action": "Respond",
        "rationale": "Prevent search",
        "caveat": "Once per turn",
        "basis": "mechanic",
        "banlist": "2026-10-19",
        "valid_from": "2026-10-28",
        "region": "NA",
        "status": "reviewed",
        "review": {
            "reviewer": "Editor",
            "checked": "2026-10-28",
            "citations": ["text"],
            "reason": "Checked timing",
        },
    }


def test_advice_scope(
    dataset: Dataset, tmp_path: Path, advice_data: dict[str, Any]
) -> None:
    from yugioh_tools.evidence import Advice, load_evidence

    (tmp_path / "research/advice.json").write_text(
        json.dumps(
            [
                advice_data,
                dict(
                    advice_data,
                    id="fraktall",
                    player_guide_id="synthetic",
                    player_variant_id="tri-brigade",
                ),
            ]
        )
    )
    advice: Advice
    scoped: Advice
    advice, scoped = load_evidence(tmp_path, dataset).advice
    assert advice.player_guide_id is None
    assert scoped.player_variant_id == "tri-brigade"


def test_unknown_citation(
    dataset: Dataset, tmp_path: Path, advice_data: dict[str, Any]
) -> None:
    from yugioh_tools.evidence import load_evidence

    advice_data["review"]["citations"] = ["missing"]
    (tmp_path / "research/advice.json").write_text(json.dumps([advice_data]))
    with pytest.raises(ValueError, match="citation"):
        load_evidence(tmp_path, dataset)


def test_region_mismatch(
    dataset: Dataset, tmp_path: Path, advice_data: dict[str, Any]
) -> None:
    from yugioh_tools.evidence import load_evidence

    advice_data["region"] = "EU"
    (tmp_path / "research/advice.json").write_text(json.dumps([advice_data]))
    with pytest.raises(ValueError, match="release"):
        validate_dataset(
            dataset,
            Path("data/TCG_banlists"),
            evidence=load_evidence(tmp_path, dataset),
        )


def test_one_creator_is_not_consensus(advice_data: dict[str, Any]) -> None:
    from yugioh_tools.evidence import Advice

    with pytest.raises(ValueError, match="creator"):
        Advice(**dict(advice_data, basis="consensus", creator_ids=["trif", "trif"]))


@pytest.mark.parametrize(
    ("alias", "message"),
    [
        ("Elfnote Tinia", "Forbidden"),
        ("Perfectron Hydradrive Dragon", "pending"),
        ("Unlisted", "release"),
    ],
)
def test_current_route_requires_positive_verification(
    dataset: Dataset, alias: str, message: str
) -> None:
    dataset.cards[0].aliases = [alias]
    dataset.guides[0].combos[0].legality = "current"
    with pytest.raises(ValueError, match=message):
        validate_dataset(dataset, Path("data/TCG_banlists/2026-10-19.md"))


def test_release_and_simultaneous_copies(
    dataset: Dataset, tmp_path: Path, advice_data: dict[str, Any]
) -> None:
    from yugioh_tools.evidence import Evidence, load_evidence

    dataset.guides[0].region = "NA"
    combo: Combo = dataset.guides[0].combos[0]
    combo.legality = "current"
    dataset.cards[0].aliases = ["Monster Reborn"]
    evidence: Evidence = load_evidence(tmp_path, dataset)
    assert not validate_dataset(dataset, Path("data/TCG_banlists"), evidence=evidence)
    combo.deck_requirements = {"extra": [1], "side": [1]}
    with pytest.raises(ValueError, match="copies"):
        validate_dataset(dataset, Path("data/TCG_banlists"), evidence=evidence)


def test_cost_named_by_alias_blocks_route(
    dataset: Dataset, tmp_path: Path, advice_data: dict[str, Any]
) -> None:
    from yugioh_tools.evidence import Evidence, load_evidence
    from yugioh_tools.models import Card

    dataset.guides[0].region = "NA"
    combo: Combo = dataset.guides[0].combos[0]
    combo.legality = "current"
    dataset.cards.append(Card(id=2, name="Elfnote Tinia", aliases=["Tinia"]))
    combo.steps[0].costs = ["Discard Tinia"]
    evidence: Evidence = load_evidence(tmp_path, dataset)
    with pytest.raises(ValueError, match="Forbidden"):
        validate_dataset(dataset, Path("data/TCG_banlists"), evidence=evidence)


def test_event_deck_banlist_matches_alias(dataset: Dataset) -> None:
    from datetime import date

    from yugioh_tools.models import Deck, Finding

    dataset.cards[0].aliases = ["Elfnote Tinia"]
    dataset.decks.append(Deck(id="observed", main=[1], event_date=date(2026, 10, 26)))
    findings: list[Finding] = validate_dataset(dataset, Path("data/TCG_banlists"))
    assert "forbidden" in {f.code for f in findings if f.record_id == "observed"}


def test_standalone_checked_route_reports_missing_verification(
    dataset: Dataset,
) -> None:
    assert "unverified-release" in {
        f.code for f in validate_dataset(dataset, Path("data/TCG_banlists"))
    }
    assert dataset.guides[0].combos[0].legality == "unverified"


def test_side_copy_is_not_in_starting_hand(
    dataset: Dataset, tmp_path: Path, advice_data: dict[str, Any]
) -> None:
    from yugioh_tools.evidence import load_evidence

    dataset.cards[0].name = "Monster Reborn"
    dataset.guides[0].region = "NA"
    combo: Combo = dataset.guides[0].combos[0]
    combo.legality = "current"
    combo.deck_requirements = {"side": [1]}
    with pytest.raises(ValueError, match="copies"):
        validate_dataset(
            dataset,
            Path("data/TCG_banlists"),
            evidence=load_evidence(tmp_path, dataset),
        )


def test_multiple_limited_options_cannot_supply_three_costs(
    dataset: Dataset, tmp_path: Path, advice_data: dict[str, Any]
) -> None:
    from yugioh_tools.evidence import load_evidence
    from yugioh_tools.models import Card, Requirement

    dataset.cards[0].name = "Monster Reborn"
    dataset.cards.append(Card(id=2, name="Droll & Lock Bird"))
    dataset.guides[0].region = "NA"
    combo: Combo = dataset.guides[0].combos[0]
    combo.legality = "current"
    combo.starters = []
    combo.requirements = [Requirement(cards=[1, 2], count=3)]
    path: Path = tmp_path / "research/releases.json"
    releases: list[dict[str, Any]] = json.loads(path.read_text())
    path.write_text(json.dumps([*releases, dict(releases[0], card=2)]))
    with pytest.raises(ValueError, match="copies"):
        validate_dataset(
            dataset,
            Path("data/TCG_banlists"),
            evidence=load_evidence(tmp_path, dataset),
        )


def test_mixed_costs_check_prose_without_recounting_structured_card(
    dataset: Dataset, tmp_path: Path, advice_data: dict[str, Any]
) -> None:
    from yugioh_tools.evidence import Evidence, load_evidence
    from yugioh_tools.models import Card, Step

    dataset.cards[0].name = "Monster Reborn"
    dataset.cards[0].aliases = ["Reborn"]
    dataset.cards.append(Card(id=2, name="Elfnote Tinia"))
    dataset.guides[0].region = "NA"
    combo: Combo = dataset.guides[0].combos[0]
    combo.legality = "current"
    step: Step = combo.steps[0]
    step.cost_cards = [1]
    step.costs = ["Discard Reborn"]
    evidence: Evidence = load_evidence(tmp_path, dataset)
    assert not validate_dataset(dataset, Path("data/TCG_banlists"), evidence=evidence)
    step.costs.append("Discard Elfnote Tinia")
    with pytest.raises(ValueError, match="Forbidden: Elfnote Tinia"):
        validate_dataset(dataset, Path("data/TCG_banlists"), evidence=evidence)


@pytest.mark.parametrize(
    "use", ["board", "structured-cost", "text-cost", "target", "step-card"]
)
def test_side_copy_cannot_be_used_by_route(
    dataset: Dataset, tmp_path: Path, advice_data: dict[str, Any], use: str
) -> None:
    from yugioh_tools.evidence import Evidence, load_evidence
    from yugioh_tools.models import Step

    dataset.cards[0].name = "Monster Reborn"
    dataset.guides[0].region = "NA"
    combo: Combo = dataset.guides[0].combos[0]
    combo.legality = "current"
    combo.starters = []
    step: Step = combo.steps[0]
    step.cards = [1] if use == "step-card" else []
    step.cost_cards = [1] if use == "structured-cost" else []
    step.costs = ["Discard Monster Reborn"] if use == "text-cost" else []
    step.target_cards = [1] if use == "target" else []
    combo.outcomes[0].board = [1] if use == "board" else []
    evidence: Evidence = load_evidence(tmp_path, dataset)
    assert not validate_dataset(dataset, Path("data/TCG_banlists"), evidence=evidence)
    combo.deck_requirements = {"side": [1]}
    with pytest.raises(ValueError, match="Monster Reborn: 2 copies"):
        validate_dataset(dataset, Path("data/TCG_banlists"), evidence=evidence)


def test_variant_sample_before_cap() -> None:
    from yugioh_tools import build
    from yugioh_tools.evidence import load_evidence
    from yugioh_tools.tournaments import Finish
    from yugioh_tools.variants import RuleSet, classify

    root: Path = Path("data")
    dataset: Dataset = build.load_dataset(root)
    rows: list[Finish] = [
        Finish.model_validate(row)
        for row in json.loads((root / "research/finishes.json").read_text())
        if row["classification"]["parent_id"] == "toon"
    ]
    rules: RuleSet = RuleSet.model_validate_json(
        (root / "research/engines.json").read_text()
    )
    sample: Finish = next(
        f for f in rows if f.classification.variant_id == "tri-brigade"
    )
    cohort: list[Finish] = [
        f for f in rows if f.classification.variant_id != "tri-brigade"
    ]
    hybrid: Finish = sample.model_copy(deep=True)
    hybrid.id = "hybrid"
    hybrid.deck.player = "Hybrid player"
    example: Deck = next(d for d in dataset.decks if d.id == "trif-toon-50")
    hybrid.deck.main, hybrid.deck.extra, hybrid.deck.side = (
        example.main,
        example.extra,
        example.side,
    )
    hybrid.classification = classify(hybrid.deck, rules, {})
    assert hybrid.classification.variant_id == "yummy-tri-brigade"
    cohort.append(hybrid)
    index: int
    for index in range(101):
        copy: Finish = sample.model_copy(deep=True)
        copy.id = f"player-{index}"
        copy.deck.player = copy.id
        cohort.append(copy)
    study: build.StudyBundle = build.project_study(
        dataset, load_evidence(root, dataset), rules, cohort
    )
    toon_denominator: int = next(
        u.denominator
        for u in study.usage
        if u.variant_id == "tri-brigade" and u.zone == "main" and u.card == 45536531
    )
    assert toon_denominator == 101
    assert not any(u.variant_id in ("pure", "ftk") for u in study.usage)
    sample.classification.variant_id = "pure"
    with pytest.raises(ValueError, match="classification"):
        build.project_study(dataset, load_evidence(root, dataset), rules, [sample])


def test_study_rejects_unreachable_classification(tmp_path: Path) -> None:
    from yugioh_tools.build import StudyBundle, build_dataset, load_dataset
    from yugioh_tools.variants import Classification

    dataset: Dataset = load_dataset(Path("data"))
    study: StudyBundle = StudyBundle(
        classifications={
            "hank": Classification(
                parent_id="toon",
                variant_id="pure",
                tags=[],
                matched_cards={},
                rule_version="1",
                override=None,
            )
        }
    )
    with pytest.raises(ValueError, match="classification"):
        build_dataset(dataset, tmp_path / "out", study=study)


def test_reviewed_hybrid_cannot_change_published_rates() -> None:
    from yugioh_tools.build import StudyBundle, load_dataset, project_study
    from yugioh_tools.evidence import Evidence, load_evidence
    from yugioh_tools.tournaments import Finish
    from yugioh_tools.variants import RuleSet

    root: Path = Path("data")
    dataset: Dataset = load_dataset(root)
    evidence: Evidence = load_evidence(root, dataset)
    rules: RuleSet = RuleSet.model_validate_json(
        (root / "research/engines.json").read_text()
    )
    records: list[Finish] = [
        Finish.model_validate(r)
        for r in json.loads((root / "research/finishes.json").read_text())
    ]
    hybrid: Finish = next(r for r in records if r.id == "ygm-6b0b03a09e8b7a3a8eee6504")
    assert hybrid.classification.variant_id == "tri-brigade"
    baseline: StudyBundle = project_study(
        dataset, evidence, rules, [r for r in records if r.id != hybrid.id]
    )
    published: StudyBundle = project_study(dataset, evidence, rules, records)
    assert published.usage == baseline.usage
    assert published.samples == baseline.samples
    assert published.unresolved == {"toon": 21}
    assert {
        (r.numerator, r.denominator)
        for r in published.usage
        if r.variant_id == "tri-brigade" and r.zone == "main" and r.card == 45536531
    } == {(22, 22)}
    assert hybrid.id in evidence.study_exclusions[hybrid.id].citations
    hybrid.provider_label = "Toon"
    assert not project_study(dataset, evidence, rules, [hybrid]).usage


def test_known_empty_side_has_a_sample_but_unreported_side_does_not() -> None:
    from yugioh_tools.build import StudyBundle, load_dataset, project_study
    from yugioh_tools.evidence import Evidence, load_evidence
    from yugioh_tools.tournaments import Finish
    from yugioh_tools.variants import RuleSet

    root: Path = Path("data")
    dataset: Dataset = load_dataset(root)
    evidence: Evidence = load_evidence(root, dataset)
    rules: RuleSet = RuleSet.model_validate_json(
        (root / "research/engines.json").read_text()
    )
    record: Finish = Finish.model_validate(
        next(
            r
            for r in json.loads((root / "research/finishes.json").read_text())
            if r["id"] == "ygm-6b240201cdbc19e385ef0bb7"
        )
    )
    record.deck.side = []
    known: bool
    for known in (True, False):
        record.side_known = known
        study: StudyBundle = project_study(dataset, evidence, rules, [record])
        assert not any(r.zone == "side" for r in study.usage)
        assert {
            r.zone: r.denominator
            for r in study.samples
            if r.guide_id == "toon" and r.variant_id == "tri-brigade"
        } == {"main": 1, "extra": 1, "side": 1 if known else 0}
