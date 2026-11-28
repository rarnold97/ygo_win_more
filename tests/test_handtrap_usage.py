from datetime import date
from typing import Any

import pytest

from yugioh_tools.handtrap_usage import rank_usage
from yugioh_tools.replays import HandtrapEntry, UsageSnapshot


def test_bulk_counts_and_filters() -> None:
    card: HandtrapEntry = HandtrapEntry(id=1, name="Ash", text="x")
    valid: dict[str, Any] = {
        "_id": "a",
        "ocg": False,
        "genesys": False,
        "illegal": False,
        "incomplete": False,
        "event": {"date": "2026-11-01", "format": "TCG", "playerCount": 99},
        "tournamentPlacement": 1,
        "main": [{"card": {"name": "Ash"}, "amount": 1}],
        "side": [{"card": {"name": "Ash"}, "amount": 2}],
    }
    result: UsageSnapshot = rank_usage(
        [
            valid,
            valid,
            {**valid, "_id": "b", "genesys": True},
            {**valid, "_id": "c", "event": {"date": "2026-01-01", "format": "TCG"}},
        ],
        [card],
        date(2026, 10, 19),
        date(2026, 11, 27),
    )
    assert result.sample_size == 1
    assert (
        result.counts[0].main == result.counts[0].side == result.counts[0].either == 1
    )
    missing: UsageSnapshot = rank_usage(
        [{**valid, "side": None}], [card], date(2026, 10, 19), date(2026, 11, 27)
    )
    assert missing.missing_side == 1


def test_shared_top_four_is_a_topping_result() -> None:
    record: dict[str, Any] = {
        "_id": "top4",
        "ocg": False,
        "genesys": False,
        "illegal": False,
        "incomplete": False,
        "event": {"date": "2026-11-01", "format": "TCG", "playerCount": 99},
        "tournamentPlacement": 3.5,
        "main": [],
        "side": [],
    }
    assert (
        rank_usage([record], [], date(2026, 10, 19), date(2026, 11, 27)).sample_size
        == 1
    )


@pytest.mark.parametrize(
    ("placement", "players", "expected"),
    [
        (8, 99, 1),
        (9, 99, 0),
        (99, 99, 0),
        (8, 8, 0),
        (1, None, 0),
        (7.2, 99, 0),
        (True, 99, 0),
    ],
)
def test_only_reported_top_eight_in_larger_fields_qualifies(
    placement: float, players: int | None, expected: int
) -> None:
    record: dict[str, Any] = {
        "_id": "list",
        "ocg": False,
        "genesys": False,
        "illegal": False,
        "incomplete": False,
        "event": {"date": "2026-10-19", "format": "TCG", "playerCount": players},
        "tournamentPlacement": placement,
    }
    result: UsageSnapshot = rank_usage(
        [record], [], date(2026, 10, 19), date(2026, 11, 27)
    )
    assert result.sample_size == expected
