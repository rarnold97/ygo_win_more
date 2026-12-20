import json
from datetime import date
from functools import partial
from io import BytesIO
from pathlib import Path
from typing import Any
from unittest.mock import patch
from urllib.error import HTTPError

import pytest

from yugioh_tools.handtraps import active_banlist
from yugioh_tools.tournaments import (
    Finish,
    eligible_finishes as select_finishes,
    normalize_record,
    refresh_tournaments,
    zone_usage,
)
from yugioh_tools.variants import RuleSet

START: date = date(2026, 10, 19)
END: date = date(2026, 12, 19)
eligible_finishes: partial[list[Finish]] = partial(
    select_finishes, snapshot=active_banlist(Path("data"), END), cards={}
)
RULES: RuleSet = RuleSet.model_validate_json(
    Path("data/research/engines.json").read_text()
)
EVENT: dict[str, Any] = {
    "_id": "event",
    "name": "Regional",
    "format": "TCG",
    "date": "2026-10-19T00:00:00Z",
    "playerCount": 9,
    "tournamentType": {"name": "Yu-Gi-Oh! WCQ Regional"},
}
NAMES: dict[str, list[int]] = {str(i): [i] for i in range(1, 43)}
ROW: dict[str, Any] = {
    "_id": "a",
    "author": "Alice",
    "event": EVENT,
    "deckType": {"name": "Toon"},
    "url": "/regional/toon/alice/a/",
    "ocg": False,
    "genesys": False,
    "illegal": False,
    "incomplete": False,
    "tournamentPlacement": 3.5,
    "main": [{"card": {"name": str(i)}, "amount": 1} for i in range(1, 41)],
    "extra": [],
    "side": [],
}


def finish(**updates: object) -> Finish:
    return normalize_record(ROW | updates, NAMES, RULES, {})


def test_window_and_filters() -> None:
    first: Finish = finish()
    last: Finish = finish(
        _id="b", event=EVENT | {"date": "2026-12-19T23:59:59Z"}, tournamentPlacement=8
    )
    assert eligible_finishes([first, last], START, END) == [last, first]
    assert first.classification.parent_id is None
    assert not eligible_finishes([first], END, END)
    assert not eligible_finishes([last], START, START)
    change: dict[str, Any]
    for change in [
        {"event": EVENT | {"playerCount": 8}},
        {"tournamentPlacement": 9},
        {"main": None},
        {"extra": None},
        {"illegal": True},
        {"incomplete": True},
        {"ocg": None},
        {"genesys": True},
        {"event": EVENT | {"format": "Traditional"}},
        {"event": EVENT | {"tournamentType": {"name": "Other"}}},
        {"main": ROW["main"][:-1]},
        {"side": [{"card": {"name": "1"}, "amount": True}]},
    ]:
        with pytest.raises(ValueError):
            finish(**change)


def test_mirror_or_conflict() -> None:
    first: Finish = finish()
    other: Finish = finish(
        _id="b",
        author=" ALICE ",
        deckType={"name": "Different"},
        main=ROW["main"][::-1],
    )
    mirrors: list[Finish] = eligible_finishes([first, other, first], START, END)
    assert len(mirrors) == 1
    assert len(mirrors[0].sources) == 2
    assert len(first.sources) == 1
    assert (
        len(eligible_finishes([first, finish(_id="b", author="Bob")], START, END)) == 2
    )
    assert not eligible_finishes(
        [first, other, finish(_id="c", extra=[{"card": {"name": "41"}, "amount": 1}])],
        START,
        END,
    )
    assert not eligible_finishes([first, finish(author="Bob")], START, END)


def test_side_unknown() -> None:
    rows: list[Finish] = [
        finish(side=[{"card": {"name": "41"}, "amount": 3}]),
        finish(_id="b", author="Bob"),
        finish(_id="c", author="Cal", side=None),
    ]
    assert zone_usage(rows, "side")[41] == (1, 2)
    assert zone_usage(rows, "main")[1] == (3, 3)
    assert not rows[-1].side_known


@pytest.mark.parametrize(
    "failure",
    [
        b"[]",
        b"{}",
        b'[{"_id":"broken"}]',
        HTTPError("https://www.yugiohmeta.com", 503, "offline", None, None),
    ],
)
def test_refresh_failure(tmp_path: Path, failure: bytes | HTTPError) -> None:
    root: Path = tmp_path / "data"
    output: Path = root / "cache/latest.json"
    output.parent.mkdir(parents=True)
    output.write_bytes(b"prior")
    with (
        patch(
            "yugioh_tools.handtrap_usage.urlopen",
            side_effect=[
                BytesIO(json.dumps([EVENT]).encode()),
                failure if isinstance(failure, HTTPError) else BytesIO(failure),
            ],
        ),
        pytest.raises((ValueError, HTTPError)),
    ):
        refresh_tournaments(root, output, START, END, NAMES, RULES, {})
    assert output.read_bytes() == b"prior"


def test_candidate_preserves_explicit_empty_side_and_order(tmp_path: Path) -> None:
    root: Path = tmp_path / "data"
    root.mkdir(exist_ok=True)
    (root / "TCG_banlists").symlink_to(Path("data/TCG_banlists").resolve())
    output: Path = root / "cache/results.json"
    with (
        patch(
            "yugioh_tools.handtrap_usage.urlopen",
            side_effect=[BytesIO(json.dumps([r]).encode()) for r in (EVENT, ROW)],
        ),
        patch(
            "yugioh_tools.tournaments.urlopen",
            side_effect=AssertionError("No missing zones"),
        ),
    ):
        refresh_tournaments(root, output, START, END, NAMES, RULES, {})
    row: Finish = Finish.model_validate(json.loads(output.read_text())[0])
    assert row.side_known and row.deck.side == []
    assert row.deck.main == list(range(1, 41))
    assert (
        row.sources[0].url
        == "https://www.yugiohmeta.com/top-decks/regional/toon/alice/a/"
    )
    with pytest.raises(ValueError, match="cache"):
        refresh_tournaments(
            root, root / "research/finishes.json", START, END, NAMES, RULES, {}
        )


def test_missing_extra_cannot_be_silently_defaulted() -> None:
    record: dict[str, Any] = finish().model_dump()
    del record["deck"]["extra"]
    with pytest.raises(ValueError):
        Finish.model_validate(record)


def test_rendered_recovery() -> None:
    html: bytes = (
        "".join(f'<a href="/cards/{i}"></a>' for i in range(1, 41))
        + '<div class="extra-side-deck"><a href="/cards/41"></a><div class="extra-side-deck"><a href="/cards/42"></a>'
    ).encode()
    row: Finish = normalize_record(
        ROW | {"extra": None, "side": None}, NAMES, RULES, {}, rendered=html
    )
    assert row.deck.extra == [41] and row.deck.side == [42]


def test_conflicting_count_aborts_before_staging(tmp_path: Path) -> None:
    output: Path = tmp_path / "cache/output.json"
    with (
        patch(
            "yugioh_tools.handtrap_usage.urlopen",
            side_effect=[
                BytesIO(json.dumps([r]).encode())
                for r in (EVENT | {"playerCount": 10}, ROW)
            ],
        ),
        pytest.raises(ValueError),
    ):
        refresh_tournaments(tmp_path, output, START, END, NAMES, RULES, {})
    assert not output.exists()


def test_unknown_players_and_unknown_side_are_not_confirmed_mirrors() -> None:
    assert (
        len(
            eligible_finishes(
                [finish(author=None), finish(_id="b", author=None)], START, END
            )
        )
        == 2
    )
    assert (
        len(
            eligible_finishes(
                [finish(side=None), finish(_id="b", side=None)], START, END
            )
        )
        == 2
    )


def test_partial_metadata_does_not_replace_candidate(tmp_path: Path) -> None:
    output: Path = tmp_path / "cache/output.json"
    output.parent.mkdir()
    output.write_bytes(b"prior")
    partial: dict[str, Any] = ROW | {"_id": "b"}
    del partial["illegal"]
    with (
        patch(
            "yugioh_tools.handtrap_usage.urlopen",
            side_effect=[
                BytesIO(json.dumps(rows).encode()) for rows in ([EVENT], [partial, ROW])
            ],
        ),
        pytest.raises(ValueError),
    ):
        refresh_tournaments(tmp_path, output, START, END, NAMES, RULES, {})
    assert output.read_bytes() == b"prior"


@pytest.mark.parametrize("field", ["tournamentPlacement", "playerCount"])
@pytest.mark.parametrize(
    "value", [None, "9", True, 0, -1, 2.25, float("nan"), float("inf")]
)
def test_malformed_result_preserves_candidate(
    tmp_path: Path, field: str, value: object
) -> None:
    output: Path = tmp_path / "cache/output.json"
    output.parent.mkdir()
    output.write_bytes(b"prior")
    event: dict[str, Any] = EVENT | {"_id": "bad"}
    bad: dict[str, Any] = ROW | {"event": event}
    target: dict[str, Any] = event if field == "playerCount" else bad
    if value is None:
        del target[field]
    else:
        target[field] = value
    with (
        patch(
            "yugioh_tools.handtrap_usage.urlopen",
            side_effect=[
                BytesIO(json.dumps(rows).encode())
                for rows in ([EVENT, event], [ROW | {"_id": "b"}, bad])
            ],
        ),
        pytest.raises(ValueError, match=field),
    ):
        refresh_tournaments(tmp_path, output, START, END, NAMES, RULES, {})
    assert output.read_bytes() == b"prior"


def test_valid_exclusions_allow_refresh(tmp_path: Path) -> None:
    (tmp_path / "TCG_banlists").symlink_to(Path("data/TCG_banlists").resolve())
    output: Path = tmp_path / "cache/output.json"
    small: dict[str, Any] = EVENT | {"_id": "small", "playerCount": 8}
    batch: list[dict[str, Any]] = [
        ROW | {"_id": "c", "event": small},
        ROW | {"_id": "b", "tournamentPlacement": 9},
        ROW,
    ]
    with patch(
        "yugioh_tools.handtrap_usage.urlopen",
        side_effect=[
            BytesIO(json.dumps(rows).encode()) for rows in ([small, EVENT], batch)
        ],
    ):
        refresh_tournaments(tmp_path, output, START, END, NAMES, RULES, {})
    assert [r["id"] for r in json.loads(output.read_text())] == ["ygm-a"]


def test_known_side_requires_explicit_zone() -> None:
    record: dict[str, Any] = finish().model_dump()
    del record["deck"]["side"]
    with pytest.raises(ValueError):
        Finish.model_validate(record)
    record["side_known"] = False
    assert not Finish.model_validate(record).side_known


@pytest.mark.parametrize(
    "change",
    [
        {"author": "Bob"},
        {"event": EVENT | {"name": "Other"}},
        {"event": EVENT | {"date": "2026-10-20T00:00:00Z"}},
    ],
)
def test_unknown_side_provider_conflict(change: dict[str, Any]) -> None:
    first: Finish = finish(side=None)
    assert eligible_finishes([first, finish(side=None, **change)], START, END) == []


def test_unknown_side_same_provider_normalized_player_counts_once() -> None:
    rows: list[Finish] = [finish(side=None), finish(side=None, author=" ALICE ")]
    assert [r.id for r in eligible_finishes(rows, START, END)] == ["ygm-a"]


def test_dated_alias_limit_across_zones() -> None:
    from yugioh_tools.models import Card

    cards: dict[int, Card] = {
        1: Card(id=1, name="Alternate", aliases=["Perfectron Hydradrive Dragon"]),
        42: Card(id=42, name="Alternate", alias_of=1),
    }
    early: Finish = finish(side=[{"amount": 1, "card": {"name": "42"}}])
    late: Finish = finish(
        _id="b",
        event=EVENT | {"date": "2026-11-11T00:00:00Z"},
        extra=[{"amount": 1, "card": {"name": "42"}}],
    )
    assert select_finishes(
        [early, late],
        START,
        END,
        snapshot=active_banlist(Path("data"), END),
        cards=cards,
    ) == [early]
