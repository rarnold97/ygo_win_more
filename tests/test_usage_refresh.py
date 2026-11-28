import json
from datetime import date
from io import BytesIO
from pathlib import Path
from typing import Any
from unittest.mock import patch
from urllib.parse import SplitResult, parse_qs, urlsplit
from urllib.request import Request

import pytest

from yugioh_tools.build import load_dataset
from yugioh_tools.handtrap_usage import refresh_usage
from yugioh_tools.replays import (
    HandtrapEntry,
    ReplayBundle,
    UsageSnapshot,
    load_replays,
)

EFFECTIVE: date = date(2026, 10, 19)
AS_OF: date = date(2026, 11, 27)


def feed_response(rows: list[dict[str, Any]]) -> BytesIO:
    return BytesIO(json.dumps(rows).encode())


def event_row(event_id: str, day: str) -> dict[str, Any]:
    return {"_id": event_id, "format": "TCG", "date": day, "playerCount": 32}


def deck_row(deck_id: str, event: dict[str, Any]) -> dict[str, Any]:
    return {
        "_id": deck_id,
        "ocg": False,
        "genesys": False,
        "incomplete": False,
        "illegal": False,
        "event": event,
        "tournamentPlacement": 1,
        "main": [],
        "side": [],
    }


def test_failed_refresh_preserves_file(tmp_path: Path) -> None:
    (tmp_path / "handtraps").mkdir()
    path: Path = tmp_path / "handtraps/usage.json"
    path.write_text("last good snapshot")
    with (
        patch("yugioh_tools.handtrap_usage.urlopen", side_effect=OSError("offline")),
        pytest.raises(OSError),
    ):
        refresh_usage(tmp_path, [], EFFECTIVE, AS_OF)
    assert path.read_text() == "last good snapshot"


def test_previous_banlist_ranking_is_not_loaded(tmp_path: Path) -> None:
    import shutil

    shutil.copytree("data/TCG_banlists", tmp_path / "TCG_banlists")
    shutil.copytree("data/handtraps", tmp_path / "handtraps")
    p: Path = tmp_path / "handtraps/usage.json"
    data: dict[str, Any] = json.loads(p.read_text())
    data["banlist"] = "2025-01-01"
    p.write_text(json.dumps(data))
    bundle: ReplayBundle = load_replays(tmp_path, load_dataset(Path("data")))
    assert bundle.usage is None
    assert next(c for c in bundle.catalogue if c.name == "Droll & Lock Bird").limit == 1


def test_refresh_exhausts_decks_before_ordering_by_event(tmp_path: Path) -> None:
    older: dict[str, Any] = event_row("event-b", "2026-11-01T15:00:00.000Z")
    newer: dict[str, Any] = event_row("event-a", "2026-11-27T19:00:00.000Z")
    first_page: list[dict[str, Any]] = [
        deck_row(f"deck-{index:03}", older) for index in range(100, 0, -1)
    ]
    late_page: list[dict[str, Any]] = [
        {
            **deck_row("deck-000", newer),
            "created": "2026-10-01T12:00:00.000Z",
            "main": [{"card": {"name": "Ash"}, "amount": 2}],
            "side": [{"card": {"name": "Ash"}, "amount": 1}],
        }
    ]

    def response(request: Request, timeout: int) -> BytesIO:
        url: SplitResult = urlsplit(request.full_url)
        query: dict[str, list[str]] = parse_qs(url.query)
        assert request.get_header("User-agent") == "yugioh-tools/0.1"
        if url.path.endswith("/events"):
            assert query["date[$gte]"] == ["2026-10-19"]
            assert query["date[$lt]"] == ["2026-11-28"]
            assert query["format"] == ["TCG"]
            return feed_response([older, newer])
        if query.get("_id[$lt]") == ["deck-001"]:
            assert query["event[$in]"] == ["event-b,event-a"]
            assert "created[$gte]" not in query
            return feed_response(late_page)
        return feed_response(first_page)

    card: HandtrapEntry = HandtrapEntry(id=1, name="Ash", text="x")
    with patch("yugioh_tools.handtrap_usage.urlopen", side_effect=response):
        snapshot: UsageSnapshot = refresh_usage(tmp_path, [card], EFFECTIVE, AS_OF)
    assert snapshot.sample_size == 100
    assert snapshot.list_ids[:3] == ["deck-000", "deck-100", "deck-099"]
    assert snapshot.list_ids[-1] == "deck-002"
    assert snapshot.missing_side == 99
    assert snapshot.counts[0].model_dump() == {
        "id": 1,
        "main": 1,
        "side": 1,
        "either": 1,
    }
    assert (tmp_path / "handtraps/usage.json").is_file()


@pytest.mark.parametrize("exhausts", [False, True])
def test_only_a_completed_empty_refresh_clears_previous_ranking(
    tmp_path: Path, exhausts: bool
) -> None:
    output: Path = tmp_path / "handtraps/usage.json"
    output.parent.mkdir()
    output.write_text("last good")
    event: dict[str, Any] = event_row("event", "2026-11-01")
    page_count: int = 0

    def response(request: Request, timeout: int) -> BytesIO:
        nonlocal page_count
        if urlsplit(request.full_url).path.endswith("/events"):
            return feed_response([event])
        if exhausts:
            return feed_response(
                [{**deck_row("list", event), "tournamentPlacement": 32}]
            )
        start: int = 10000 - 100 * page_count
        page_count += 1
        return feed_response(
            [
                {**deck_row(f"deck-{index:05}", event), "tournamentPlacement": 32}
                for index in range(start, start - 100, -1)
            ]
        )

    with patch("yugioh_tools.handtrap_usage.urlopen", side_effect=response):
        if exhausts:
            snapshot: UsageSnapshot = refresh_usage(tmp_path, [], EFFECTIVE, AS_OF)
            assert snapshot.sample_size == 0
            assert not output.exists()
        else:
            with pytest.raises(ValueError, match="request budget"):
                refresh_usage(tmp_path, [], EFFECTIVE, AS_OF)
            assert output.read_text() == "last good"


def test_repeated_page_does_not_replace_last_snapshot(tmp_path: Path) -> None:
    output: Path = tmp_path / "handtraps/usage.json"
    output.parent.mkdir()
    output.write_text("last good")
    event: dict[str, Any] = event_row("event", "2026-11-01")
    page: list[dict[str, Any]] = [
        deck_row(f"deck-{index:03}", event) for index in range(100, 0, -1)
    ]

    def response(request: Request, timeout: int) -> BytesIO:
        return feed_response(
            [event] if urlsplit(request.full_url).path.endswith("/events") else page
        )

    with (
        patch("yugioh_tools.handtrap_usage.urlopen", side_effect=response),
        pytest.raises(ValueError, match="repeated"),
    ):
        refresh_usage(tmp_path, [], EFFECTIVE, AS_OF)
    assert output.read_text() == "last good"


def test_refresh_exhausts_event_pages_before_fetching_decks(tmp_path: Path) -> None:
    first_page: list[dict[str, Any]] = [
        event_row(f"event-{index:03}", "2026-10-19") for index in range(100, 0, -1)
    ]
    newest: dict[str, Any] = event_row("event-000", "2026-11-27")

    def response(request: Request, timeout: int) -> BytesIO:
        url: SplitResult = urlsplit(request.full_url)
        query: dict[str, list[str]] = parse_qs(url.query)
        if url.path.endswith("/events"):
            return feed_response(
                [newest] if query.get("_id[$lt]") == ["event-001"] else first_page
            )
        if "event-000" in query.get("event[$in]", [""])[0].split(","):
            return feed_response([deck_row("newest-list", newest)])
        return feed_response([])

    with patch("yugioh_tools.handtrap_usage.urlopen", side_effect=response):
        snapshot: UsageSnapshot = refresh_usage(tmp_path, [], EFFECTIVE, AS_OF)
    assert snapshot.sample_size == 1
    assert snapshot.list_ids == ["newest-list"]
    assert snapshot.dates == ["2026-11-27"]
