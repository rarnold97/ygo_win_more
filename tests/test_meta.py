import json
from datetime import date
from pathlib import Path
from shutil import copyfile, copytree
from typing import Any

import pytest

from yugioh_tools.meta import MetaCandidate, prepare_meta

CUTOFF: date = date(2026, 12, 19)


@pytest.fixture
def root(tmp_path: Path) -> Path:
    name: str
    for name in ("cards.json", "sources.json", "decks.json"):
        copyfile(Path("data") / name, tmp_path / name)
    for name in ("research", "TCG_banlists", "guides"):
        copytree(Path("data") / name, tmp_path / name)
    return tmp_path


def test_cross_deck_only() -> None:
    result: MetaCandidate = prepare_meta(Path("data"), CUTOFF)
    ids: set[str] = {a.id for a in result.advice}
    assert "unchained-veiler" in ids and "fraktall-impulse" not in ids
    assert not any(a.player_guide_id or a.basis == "observed" for a in result.advice)
    assert result.effective == date(2026, 10, 19) and result.cutoff == CUTOFF
    assert {m.variant_id for m in result.matchups if m.parent_id == "toon"} >= {
        "pure",
        "tri-brigade",
    }
    assert all(
        ("toon-veiler" not in m.advice_ids or m.variant_id == "tri-brigade")
        for m in result.matchups
    )
    assert {"side", "hand-trap", "board-breaker"} <= {
        a.category for a in result.advice if a.rating not in (None, "unknown")
    }
    assert {a.opponent_id for a in result.advice} >= {
        "unchained",
        "toon",
        "elfnote",
        "angelechy",
    }
    assert any(
        a.id == "toon-veiler" and a.opponent_variant_id == "tri-brigade"
        for a in result.advice
    )


@pytest.mark.parametrize(
    "change",
    [
        {"basis": "consensus", "creator_ids": ["trif-gaming"] * 2},
        {"basis": "mechanic", "citations": ["toon-trif-40"], "creator_ids": []},
        {"citations": ["missing"]},
        {"cards": [99999999]},
    ],
)
def test_evidence_boundaries(root: Path, change: dict[str, Any]) -> None:
    path: Path = root / "research/advice.json"
    rows: list[dict[str, Any]] = json.loads(path.read_text())
    next(a for a in rows if a["id"] == "unchained-veiler").update(change)
    path.write_text(json.dumps(rows))
    with pytest.raises(ValueError):
        prepare_meta(root, CUTOFF)


def test_conflicting_ratings(root: Path) -> None:
    path: Path = root / "research/advice.json"
    rows: list[dict[str, Any]] = json.loads(path.read_text())
    original: dict[str, Any] = next(a for a in rows if a["id"] == "unchained-veiler")
    rows.append(
        dict(
            original,
            id="counterpoint",
            window="Before leaving Main",
            trigger="Firelord is up; only Veiler available.",
            rating="low impact",
            rationale="Other threats remain.",
        )
    )
    path.write_text(json.dumps(rows))
    path = root / "research/matchups.json"
    groups: list[dict[str, Any]] = json.loads(path.read_text())
    next(m for m in groups if "unchained-veiler" in m["advice_ids"])[
        "advice_ids"
    ].append("counterpoint")
    path.write_text(json.dumps(groups))
    result: MetaCandidate = prepare_meta(root, CUTOFF)
    claims: list[tuple[str, list[str]]] = []
    for a in result.advice:
        if a.id in ("unchained-veiler", "counterpoint"):
            rating: str | None = a.rating
            assert rating == "unknown"
            claims.append((a.rationale, a.creator_ids))
    assert claims == [
        (original["rationale"], ["trif-gaming"]),
        ("Other threats remain.", ["trif-gaming"]),
    ]


@pytest.mark.parametrize(
    "change",
    [
        {"status": "draft"},
        {"valid_from": "2026-11-01", "valid_until": "2026-12-18"},
        {"banlist": "2026-01-01"},
        {"region": "EU"},
        {"checked": "2026-10-18"},
        {"checked": "2026-12-20"},
    ],
)
def test_no_cross_banlist_inheritance(root: Path, change: dict[str, str]) -> None:
    path: Path = root / "research/advice.json"
    rows: list[dict[str, Any]] = json.loads(path.read_text())
    tip: dict[str, Any] = next(a for a in rows if a["id"] == "unchained-veiler")
    (tip["review"] if "checked" in change else tip).update(change)
    path.write_text(json.dumps(rows))
    result: MetaCandidate = prepare_meta(root, CUTOFF)
    assert result.advice and not any(a.id == tip["id"] for a in result.advice)
    assert not any(tip["id"] in m.advice_ids for m in result.matchups)


@pytest.mark.parametrize(
    "url",
    [
        "file:///tmp/private",
        "http://localhost:8080/private",
        "https://machine.local/private",
        "http://127.0.0.2/private",
        "http://[::1]/private",
        "http://127.1/private",
        "http://[::ffff:127.0.0.1]/private",
    ],
)
def test_public_projection(root: Path, url: str) -> None:
    path: Path = root / "sources.json"
    sources: list[dict[str, Any]] = json.loads(path.read_text())
    next(s for s in sources if s["id"] == "toon-trif-40").update(
        path="/Users/private", notes="private draft", url=url
    )
    path.write_text(json.dumps(sources))
    result: MetaCandidate = prepare_meta(root, CUTOFF)
    payload: str = result.model_dump_json()
    assert not any(
        word in payload
        for word in (
            "private",
            "file://",
            '"path":',
            '"art":',
            "Bundles/db",
            "video_transcripts/",
        )
    )
    assert any(s.id == "toon-trif-40" and s.start_line for s in result.citations)
    assert any(c.name == "Effect Veiler" and c.text for c in result.cards)
    assert (
        next(
            o for o in result.observations if o.id == "ygm-6b0b03a09e8b7a3a8eee6504"
        ).parent_id
        is None
    )


def test_missing_release_and_optional_sample(root: Path) -> None:
    (root / "research/finishes.json").unlink()
    path: Path = root / "research/releases.json"
    rows: list[dict[str, Any]] = json.loads(path.read_text())
    path.write_text(json.dumps([r for r in rows if r["card"] != 97268402]))
    result: MetaCandidate = prepare_meta(root, CUTOFF)
    assert not result.observations and result.report is None and result.gaps
    assert result.advice and all(97268402 not in a.cards for a in result.advice)


def test_legal_medius_pair_survives(root: Path) -> None:
    candidate: MetaCandidate = prepare_meta(root, CUTOFF)
    assert any(
        a.opponent_id == "elfnote" and {94145021, 10045474} <= set(a.cards)
        for a in candidate.advice
    )
    assert all(59581480 not in a.cards for a in candidate.advice)


def test_linking_player_line_does_not_make_it_general(root: Path) -> None:
    path: Path = root / "research/matchups.json"
    groups: list[dict[str, Any]] = json.loads(path.read_text())
    next(m for m in groups if m["parent_id"] == "unchained")["advice_ids"].append(
        "fraktall-impulse"
    )
    path.write_text(json.dumps(groups))
    candidate: MetaCandidate = prepare_meta(root, CUTOFF)
    assert all("fraktall-impulse" not in m.advice_ids for m in candidate.matchups)
    assert all(a.id != "fraktall-impulse" for a in candidate.advice)


def test_reported_inclusion_is_not_advice(root: Path) -> None:
    path: Path = root / "research/finishes.json"
    rows: list[dict[str, Any]] = json.loads(path.read_text())
    rows[0]["side_known"] = False
    rows[0]["deck"]["side"] = []
    rows[1]["sources"][0]["retrieved"] = "2026-12-20"
    path.write_text(json.dumps([rows[0], rows[0], rows[1]]))
    result: MetaCandidate = prepare_meta(root, CUTOFF)
    assert (
        len(result.observations) == 1
        and result.observations[0].legality == "unverified"
    )
    assert result.observations[0].side is None and not result.zone_usage["side"]
    assert result.zone_usage["main"][97268402] == (1, 1)
    assert rows[0]["id"] not in {s for a in result.advice for s in a.citations}


def test_distinct_imperm_windows_keep_attribution() -> None:
    candidate: MetaCandidate = prepare_meta(Path("data"), CUTOFF)
    lines: list[tuple[list[str], str]] = [
        (a.creator_ids, a.window)
        for a in candidate.advice
        if a.opponent_variant_id == "tri-brigade"
        and a.cards[0] == 10045474
        and a.rating not in (None, "unknown")
    ]
    assert {creator for creators, _ in lines for creator in creators} == {
        "yaccine",
        "trif-gaming",
    }
    assert len({window for _, window in lines}) >= 2


def test_active_list_must_be_known_at_cutoff(root: Path) -> None:
    path: Path = root / "TCG_banlists/2026-10-19.md"
    (path.parent / "older.md").write_text(
        path.read_text().replace(
            "Effective date: 2026-10-19", "Effective date: 2026-09-01"
        )
    )
    path.write_text(
        path.read_text().replace("Retrieved: 2026-10-28", "Retrieved: 2026-12-20")
    )
    with pytest.raises(ValueError, match="banlist"):
        prepare_meta(root, CUTOFF)


@pytest.mark.parametrize("field", ["retrieved", "source_date"])
def test_exclusion_cannot_import_future_evidence(root: Path, field: str) -> None:
    path: Path = root / "sources.json"
    sources: list[dict[str, Any]] = json.loads(path.read_text())
    sources.append(
        {
            "id": "future-review",
            "title": "Later review",
            "kind": "reference",
            "retrieved": "2026-12-19",
            field: "2026-12-20",
        }
    )
    path.write_text(json.dumps(sources))
    path = root / "research/study_exclusions.json"
    exclusions: dict[str, Any] = json.loads(path.read_text())
    next(iter(exclusions.values()))["citations"].append("future-review")
    path.write_text(json.dumps(exclusions))
    with pytest.raises(ValueError, match="exclusion"):
        prepare_meta(root, CUTOFF)


def test_unrelated_official_is_not_mechanical_support(root: Path) -> None:
    path: Path = root / "research/advice.json"
    rows: list[dict[str, Any]] = json.loads(path.read_text())
    tip: dict[str, Any] = next(a for a in rows if a["id"] == "toon-ogre")
    tip["citations"] = tip["review"]["citations"] = ["toon-db-97268402"]
    path.write_text(json.dumps(rows))
    with pytest.raises(ValueError, match="mechanic"):
        prepare_meta(root, CUTOFF)


@pytest.mark.parametrize(
    "field,value",
    [
        ("title", "Conflicting account"),
        ("sha256", "a" * 64),
        ("retrieved", "2026-12-18"),
        ("source_date", "2026-12-01"),
    ],
)
def test_conflicting_public_citation(root: Path, field: str, value: str) -> None:
    path: Path = root / "research/finishes.json"
    rows: list[dict[str, Any]] = json.loads(path.read_text())
    duplicate: dict[str, Any] = json.loads(json.dumps(rows[0]))
    duplicate["sources"][0][field] = value
    path.write_text(json.dumps([rows[0], duplicate]))
    with pytest.raises(ValueError, match="conflicting"):
        prepare_meta(root, CUTOFF)


@pytest.mark.parametrize(
    "field,value",
    [("target", "other-starter"), ("timing", "early-main"), ("answers", "multiple")],
)
def test_different_conditions_do_not_conflict(
    root: Path, field: str, value: str
) -> None:
    path: Path = root / "research/advice.json"
    rows: list[dict[str, Any]] = json.loads(path.read_text())
    original: dict[str, Any] = next(a for a in rows if a["id"] == "unchained-veiler")
    other: dict[str, Any] = {
        **original,
        "id": "other-line",
        "rating": "low impact",
        "comparison": {**original.get("comparison", {}), field: value},
    }
    rows.append(other)
    path.write_text(json.dumps(rows))
    path = root / "research/matchups.json"
    groups: list[dict[str, Any]] = json.loads(path.read_text())
    next(m for m in groups if m["parent_id"] == "unchained")["advice_ids"].append(
        "other-line"
    )
    path.write_text(json.dumps(groups))
    result: MetaCandidate = prepare_meta(root, CUTOFF)
    assert {
        a.id: a.rating
        for a in result.advice
        if a.id in ("unchained-veiler", "other-line")
    } == {"unchained-veiler": "preferred", "other-line": "low impact"}


def test_registry_conflict_cannot_replace_exclusion_source(root: Path) -> None:
    path: Path = root / "sources.json"
    sources: list[dict[str, Any]] = json.loads(path.read_text())
    next(s for s in sources if s["id"] == "ygm-6b0b03a09e8b7a3a8eee6504")["sha256"] = (
        "a" * 64
    )
    path.write_text(json.dumps(sources))
    with pytest.raises(ValueError, match="conflicting"):
        prepare_meta(root, CUTOFF)


def test_ruling_must_be_reviewed_for_this_interaction(root: Path) -> None:
    path: Path = root / "sources.json"
    sources: list[dict[str, Any]] = json.loads(path.read_text())
    sources.append(
        {
            "id": "ruling",
            "title": "Fixture ruling",
            "kind": "official",
            "url": "https://www.db.yugioh-card.com/yugiohdb/faq_search.action?ope=5&fid=123",
            "retrieved": "2026-12-19",
        }
    )
    path.write_text(json.dumps(sources))
    path = root / "research/advice.json"
    rows: list[dict[str, Any]] = json.loads(path.read_text())
    tip: dict[str, Any] = next(a for a in rows if a["id"] == "toon-ogre")
    tip.update(citations=["ruling"], ruling_source="ruling")
    path.write_text(json.dumps(rows))
    with pytest.raises(ValueError, match="mechanic"):
        prepare_meta(root, CUTOFF)
    tip["review"]["citations"] = ["ruling"]
    path.write_text(json.dumps(rows))
    assert any(a.id == "toon-ogre" for a in prepare_meta(root, CUTOFF).advice)
    tip["ruling_source"] = "missing"
    tip["citations"].append("toon-db-59438930")
    path.write_text(json.dumps(rows))
    with pytest.raises(ValueError, match="ruling"):
        prepare_meta(root, CUTOFF)


@pytest.mark.parametrize(('matchup', 'board', 'lesson'), [
    ('pure-toon', {7293697, 34298391, 72921536, 53094821, 65741786}, 'toon-trif-51'),
    ('toon-tri-brigade', {33781156, 99726621, 65711558, 8915275, 7293697, 34298391, 53094821}, 'toon-trif-22'),
    ('trif-medius', {4063756, 8165596, 99753860, 24092792, 37279096}, 'trif-yt-ars-magna'),
])
def test_reviewed_endboard_survives_freezing(root: Path, matchup: str, board: set[int], lesson: str) -> None:
    candidate: MetaCandidate = prepare_meta(root, date(2026, 12, 20))
    linked: set[str] = {aid for m in candidate.matchups if m.id == matchup for aid in m.advice_ids}
    assert any(a.category == 'endboard' and a.id in linked and board <= set(a.cards) and lesson in a.citations for a in candidate.advice)
    assert board <= {c.id for c in candidate.cards}


def test_frozen_meta_sample() -> None:
    candidate: MetaCandidate = prepare_meta(Path('data'), date(2026,12,20))
    assert len(candidate.observations) == 633
    assert candidate.report and candidate.report.event_count == 18
    assert candidate.report.card_names[7293697] == 'Perfect Toon World'
    assert candidate.report.rows[0].parent_id == 'toon'
    assert candidate.report.rows[0].finishes == 14
    assert candidate.report.rows[1].parent_id == 'angelechy'
    assert candidate.report.rows[1].finishes == 12
    assert all(candidate.report.parents[o.id] is None for o in candidate.observations[:100] if o.provider_label == 'Angelechy Toon')
    assert prepare_meta(Path('data'), CUTOFF).report is None
