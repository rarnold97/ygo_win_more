import itertools
import json
from collections import Counter
from pathlib import Path
from typing import Any

from yugioh_tools.build import load_dataset, validate_dataset
from yugioh_tools.decks import parse_ydk, parse_ydke, to_ydk, to_ydke
from yugioh_tools.evidence import load_evidence
from yugioh_tools.models import Combo, Dataset, Deck, Guide
from yugioh_tools.tournaments import Finish

ROOT: Path = Path("data")


def test_toon_inventory() -> None:
    guides: dict[str, Guide] = {g.id: g for g in load_dataset(ROOT).guides}
    assert "toon" in guides
    toon: Guide = guides["toon"]
    assert toon.hero_cards[0] == 45536531
    assert {v.id for v in toon.variants} == {
        "pure",
        "tri-brigade",
        "ryzeal",
        "combo-blue-eyes",
        "ftk",
        "ars-magna",
        "yummy-tri-brigade",
    }
    coverage: dict[str, Any] = json.loads(
        (ROOT / "guides/toon-coverage.json").read_text()
    )
    lesson_ids: list[int] = [row["lesson"] for row in coverage["lessons"]]
    assert len(lesson_ids) == 63 and set(lesson_ids) == set(range(1, 64))
    ranges: list[dict[str, Any]] = coverage["yaccine"]["ranges"]
    assert ranges[0]["start_line"] == 1 and ranges[-1]["end_line"] == 178
    assert all(r["start"] and r["end"] and r["status"] for r in ranges)
    assert all(
        a["end_line"] + 1 == b["start_line"] for a, b in itertools.pairwise(ranges)
    )
    assert {r.id for r in guides["trif-medius"].combos if r.legality == "current"} == {
        "lucina-to-theorealized-medius",
        "lucina-to-photon-lord",
    }


def test_toon_routes() -> None:
    dataset: Dataset = load_dataset(ROOT)
    guides: dict[str, Guide] = {g.id: g for g in dataset.guides}
    assert "toon" in guides
    toon: Guide = guides["toon"]
    assert toon.combos and any(r.starters == [14816857] for r in toon.combos)
    assert any(r.starters == [56196385] for r in toon.combos)
    route: Combo
    for route in toon.combos:
        assert route.legality == "current" and route.review == "card-text-checked"
        assert all(step.citations for step in route.steps)
        assert route.variant_ids and route.deck_targets
        if route.starters == [56196385]:
            assert route.deck_requirements["extra"] and route.deck_requirements["main"]
    coverage: dict[str, Any] = json.loads(
        (ROOT / "guides/toon-coverage.json").read_text()
    )
    for key in ("pure", "toon-to-tri", "tri-to-toon"):
        assert key in {r.id for r in toon.combos} or coverage["gaps"][key]
    assert not [
        f
        for f in validate_dataset(
            dataset, ROOT / "TCG_banlists", evidence=load_evidence(ROOT, dataset)
        )
        if f.guide_id == "toon" or f.record_id in (toon.deck_ids or [])
    ]


def test_toon_lists() -> None:
    dataset: Dataset = load_dataset(ROOT)
    guides: dict[str, Guide] = {g.id: g for g in dataset.guides}
    assert "toon" in guides
    toon: Guide = guides["toon"]
    decks: list[Deck] = [d for d in dataset.decks if d.id in (toon.deck_ids or [])]
    finishes: dict[str, Finish] = {
        row["id"]: Finish.model_validate(row)
        for row in json.loads((ROOT / "research/finishes.json").read_text())
        if row["classification"]["parent_id"] == "toon"
    }
    assert {"pure", "ryzeal", "ars-magna", "combo-blue-eyes", "tri-brigade"} <= {
        d.variant_id for d in decks
    }
    deck: Deck
    for deck in decks:
        assert 40 <= len(deck.main) <= 60 and len(deck.extra) == len(deck.side) == 15
        copies: tuple[list[int], ...] = (deck.main, deck.extra, deck.side)
        if deck.event_date:
            finish: Finish = finishes[deck.id]
            assert finish.side_known and deck.id in deck.sources
            assert copies == (finish.deck.main, finish.deck.extra, finish.deck.side)
            assert finish.classification.variant_id == deck.variant_id
        for parsed in (parse_ydk(to_ydk(deck)), parse_ydke(to_ydke(deck))):
            assert copies == (parsed.main, parsed.extra, parsed.side)
    for route in toon.combos:
        assert any(
            d.variant_id in route.variant_ids
            and Counter(route.starters + route.deck_targets) <= Counter(d.main)
            and Counter(route.deck_requirements.get("extra", [])) <= Counter(d.extra)
            for d in decks
        )


def test_published_bridges_and_kitt_package() -> None:
    dataset: Dataset = load_dataset(ROOT)
    toon: Guide = next(g for g in dataset.guides if g.id == "toon")
    routes: dict[str, Combo] = {r.id: r for r in toon.combos}
    assert routes["pure"].variant_ids == ["pure"] and routes["pure"].starters == [
        45536531
    ]
    assert routes["toon-to-tri"].starters == [45536531]
    assert routes["tri-to-toon"].starters == [87209160]
    for key in ("toon-to-tri", "tri-to-toon", "nervall", "kitt"):
        assert routes[key].variant_ids == ["tri-brigade"]
    for key in ("kitt", "nervall"):
        assert [(r.kind, r.count) for r in routes[key].requirements] == [("any", 2)]
    kitt: Combo = routes["kitt"]
    assert kitt.starters == [56196385]
    assert Counter(kitt.deck_requirements["extra"]) == Counter(
        [
            15185344,
            23656668,
            47163170,
            33781156,
            10019086,
            1769875,
            99726621,
            99726621,
            26847978,
        ]
    )
    assert Counter(kitt.deck_requirements["main"]) == Counter(
        [
            56196385,
            19304410,
            72921536,
            45536531,
            45536531,
            7293697,
            7293697,
            7293697,
            34314989,
            34298391,
            8915275,
            53094821,
        ]
    )
    for route in toon.combos:
        assert Counter(route.deck_requirements["main"]) == Counter(
            route.starters + route.deck_targets
        )
    qualifying: set[str] = {
        d.id
        for d in dataset.decks
        if d.variant_id == "tri-brigade"
        and Counter(kitt.deck_requirements["main"]) <= Counter(d.main)
        and Counter(kitt.deck_requirements["extra"]) <= Counter(d.extra)
    }
    assert "ygm-6b08fc8ea535b5f69688f289" in qualifying  # Sofia
    assert "ygm-6b240201cdbc19e385ef0bb7" not in qualifying  # New Haven
