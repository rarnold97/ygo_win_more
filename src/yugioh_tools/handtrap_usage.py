"""Bounded opt-in import of reported tournament inclusions, not draw probabilities."""

import json
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from http.client import HTTPResponse
from pathlib import Path
from typing import Any
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from yugioh_tools.banlists import normalized_name
from yugioh_tools.replays import HandtrapEntry, UsageCount, UsageSnapshot

PAGE_SIZE: int = 100
REQUEST_LIMIT: int = 40
TOP_EIGHT_PLACEMENTS: frozenset[int | float] = frozenset({1, 2, 3, 3.5, 4, 5, 6, 7, 8})


def event_timestamp(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        timestamp: datetime = datetime.fromisoformat(value)
    except ValueError:
        return None
    if timestamp.tzinfo is None:
        return timestamp.replace(tzinfo=UTC)
    return timestamp.astimezone(UTC)


def rank_usage(
    records: list[dict[str, Any]],
    catalogue: list[HandtrapEntry],
    effective: date,
    as_of: date,
) -> UsageSnapshot:
    eligible: dict[str, tuple[datetime, dict[str, Any]]] = {}
    record: dict[str, Any]
    for record in records:
        event: Any = record.get("event")
        if not isinstance(event, dict):
            continue
        timestamp: datetime | None = event_timestamp(event.get("date"))
        players: Any = event.get("playerCount")
        deck_id: Any = record.get("_id")
        placement: Any = record.get("tournamentPlacement")
        if (
            record.get("ocg") is not False
            or record.get("genesys") is not False
            or record.get("incomplete") is not False
            or record.get("illegal") is not False
            or event.get("format") != "TCG"
            or not isinstance(placement, (int, float))
            or isinstance(placement, bool)
            or placement not in TOP_EIGHT_PLACEMENTS
            or not isinstance(players, int)
            or players <= 8
            or timestamp is None
            or not effective <= timestamp.date() <= as_of
            or not isinstance(deck_id, str)
            or not deck_id
        ):
            continue
        eligible[deck_id] = (timestamp, record)
    selected_ids: list[str] = sorted(
        eligible, key=lambda deck_id: (eligible[deck_id][0], deck_id), reverse=True
    )[:100]
    selected: list[dict[str, Any]] = [eligible[deck_id][1] for deck_id in selected_ids]
    counts: list[UsageCount] = []
    card: HandtrapEntry
    for card in catalogue:
        main: int = 0
        side: int = 0
        either: int = 0
        for record in selected:
            names: dict[str, set[str]] = {
                zone: {
                    normalized_name(c["card"]["name"])
                    for c in (record.get(zone) or [])
                    if c.get("amount", 0) > 0
                }
                for zone in ("main", "side")
            }
            name: str = normalized_name(card.name)
            main += name in names["main"]
            side += name in names["side"]
            either += name in names["main"] | names["side"]
        counts.append(UsageCount(id=card.id, main=main, side=side, either=either))
    return UsageSnapshot(
        banlist=effective.isoformat(),
        retrieved=datetime.now(UTC).isoformat(),
        sample_size=len(selected),
        missing_side=sum(not r.get("side") for r in selected),
        dates=sorted(
            {eligible[deck_id][0].date().isoformat() for deck_id in selected_ids}
        ),
        list_ids=selected_ids,
        sources=[
            f"https://www.yugiohmeta.com/top-decks{r.get('url', '')}"
            if r.get("url")
            else r["_id"]
            for r in selected
        ],
        counts=counts,
    )


def fetch_feed(
    endpoint: str, filters: dict[str, str], request_budget: Iterator[int]
) -> Iterator[dict[str, Any]]:
    cursor: str | None = None
    while next(request_budget, None) is not None:
        params: dict[str, str] = filters | {"sort[_id]": "-1", "limit": str(PAGE_SIZE)}
        if cursor is not None:
            params["_id[$lt]"] = cursor
        request: Request = Request(
            f"https://www.yugiohmeta.com/api/v1/{endpoint}?{urlencode(params)}",
            headers={"User-Agent": "yugioh-tools/0.1", "Accept": "application/json"},
        )
        response: HTTPResponse
        with urlopen(request, timeout=25) as response:
            page: Any = json.load(response)
        if not isinstance(page, list) or len(page) > PAGE_SIZE:
            raise ValueError(f"Unexpected {endpoint} feed")
        row: Any
        for row in page:
            row_id: Any = row.get("_id") if isinstance(row, dict) else None
            if not isinstance(row_id, str) or not row_id:
                raise ValueError(f"Unexpected {endpoint} row ID")
            if cursor is not None and row_id >= cursor:
                raise ValueError(
                    f"{endpoint} feed returned repeated or out-of-order IDs"
                )
            cursor = row_id
            yield row
        if len(page) < PAGE_SIZE:
            return
    raise ValueError(
        f"Usage refresh request budget exhausted before finishing {endpoint}"
    )


def fetch_records(effective: date, as_of: date) -> list[dict[str, Any]]:
    request_budget: Iterator[int] = iter(range(REQUEST_LIMIT))
    events: dict[str, dict[str, Any]] = {}
    event: dict[str, Any]
    for event in fetch_feed(
        "events",
        {
            "format": "TCG",
            "date[$gte]": effective.isoformat(),
            "date[$lt]": (as_of + timedelta(days=1)).isoformat(),
        },
        request_budget,
    ):
        timestamp: datetime | None = event_timestamp(event.get("date"))
        if (
            event.get("format") != "TCG"
            or timestamp is None
            or not effective <= timestamp.date() <= as_of
        ):
            raise ValueError(
                "Events feed returned an event outside the requested TCG window"
            )
        events[event["_id"]] = event

    event_ids: list[str] = list(events)
    records: list[dict[str, Any]] = []
    offset: int
    for offset in range(0, len(event_ids), PAGE_SIZE):
        batch: list[str] = event_ids[offset : offset + PAGE_SIZE]
        batch_ids: set[str] = set(batch)
        record: dict[str, Any]
        for record in fetch_feed(
            "top-decks",
            {
                "ocg": "false",
                "genesys": "false",
                "incomplete": "false",
                "illegal": "false",
                "event[$in]": ",".join(batch),
            },
            request_budget,
        ):
            deck_event: Any = record.get("event")
            event_id: Any = (
                deck_event.get("_id") if isinstance(deck_event, dict) else None
            )
            if (
                not isinstance(event_id, str)
                or event_id not in batch_ids
                or deck_event.get("format") != "TCG"
                or event_timestamp(deck_event.get("date"))
                != event_timestamp(events[event_id]["date"])
            ):
                raise ValueError(
                    "Deck feed returned an event that does not match the requested batch"
                )
            records.append(record | {"queried_event": events[event_id]})
    return records


def refresh_usage(
    root: Path, catalogue: list[HandtrapEntry], effective: date, as_of: date
) -> UsageSnapshot:
    records: list[dict[str, Any]] = fetch_records(effective, as_of)

    snapshot: UsageSnapshot = rank_usage(records, catalogue, effective, as_of)
    destination: Path = root / "handtraps/usage.json"
    if not snapshot.sample_size:
        destination.unlink(missing_ok=True)
        return snapshot
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary: Path = destination.with_suffix(".tmp")
    temporary.write_text(snapshot.model_dump_json(indent=2))
    temporary.replace(destination)
    return snapshot
