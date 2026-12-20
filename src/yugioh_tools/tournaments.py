"""Opt-in tournament research. Candidates never update the published library."""

import json
import logging
import re
from collections import Counter, defaultdict
from datetime import UTC, date, datetime
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Any, Literal, Self
from urllib.parse import quote
from urllib.request import urlopen

from pydantic import AwareDatetime, Field, TypeAdapter, model_validator

from yugioh_tools.handtrap_usage import TOP_EIGHT_PLACEMENTS, fetch_records
from yugioh_tools.banlists import card_restrictions, check_card_counts, normalized_name
from yugioh_tools.handtraps import active_banlist
from yugioh_tools.models import (
    BanlistEntry,
    BanlistSnapshot,
    Card,
    Deck,
    Record,
    RouteId,
    Source,
)
from yugioh_tools.research import parse_yugiohmeta_html, resolve_card_name
from yugioh_tools.variants import Classification, RuleSet, classify

log: logging.Logger = logging.getLogger(__name__)
# Reviewed against YGOPRODeck cardinfo passcodes, not Omega row order.
OVERRIDES: dict[str, int] = {
    "Blue-Eyes Toon Dragon": 53183600,
    "Brionac, Dragon of the Ice Barrier": 50321796,
    "Dark Magician": 46986414,
    "Elder Entity Norden": 17412721,
    "Firewall Dragon": 5043010,
    "Mermail Abyssteus": 22446869,
    "Mind Crush": 15800838,
    "Mind Master": 96782886,
    "Polymerization": 24094653,
    "Summon Sorceress": 61665245,
    "Temple of the Kings": 29762407,
    "Toon Mermaid": 65458948,
    "Topologic Zeroboros": 66403530,
    "Witch of the Black Forest": 78010363,
}
ALIASES: dict[str, str] = {
    "Crowley, the Gifted Magistus": "Crowley, the Gifted of Magistus",
    "Endymion, the Crescent Magistus": "Endymion, the Crescent of Magistus",
    "Zoroa, the Magistus Verethragna": "Zoroa, the Magistus Victorious Verethragna",
    "Galatea-I, the Orcust Automaton": "Galatea-i, the Orcust Automaton",
}


class Finish(Record):
    id: RouteId
    deck: Deck
    classification: Classification
    provider_label: str
    event_at: AwareDatetime
    placement: float = Field(strict=True)
    players: int = Field(strict=True, gt=8)
    region: str
    side_known: bool = Field(strict=True)
    sources: list[Source] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_finish(self) -> Self:
        self.event_at = self.event_at.astimezone(UTC)
        if (
            not {"main", "extra"} <= self.deck.model_fields_set
            or self.deck.format != "TCG Advanced"
            or self.deck.event_date != self.event_at.date()
            or self.placement not in TOP_EIGHT_PLACEMENTS
            or not 40 <= len(self.deck.main) <= 60
            or len(self.deck.extra) > 15
            or len(self.deck.side) > 15
            or (self.side_known and "side" not in self.deck.model_fields_set)
            or (not self.side_known and self.deck.side)
            or max(Counter(self.deck.main + self.deck.extra + self.deck.side).values())
            > 3
            or any(
                source.kind != "tournament"
                or source.path
                or not source.url
                or not source.url.startswith(("https://", "http://"))
                for source in self.sources
            )
        ):
            raise ValueError("Invalid Advanced tournament evidence or counts")
        return self


def tournament_cards(root: Path, catalogue: list[Card]) -> dict[int, Card]:
    cards: dict[int, Card] = {c.id: c for c in catalogue}
    path: Path = root / "research/meta-card-names.json"
    if path.exists():
        key: str
        name: str
        for key, name in json.loads(path.read_text()).items():
            cid: int = int(key)
            card: Card = cards.setdefault(cid, Card(id=cid, name=name))
            if normalized_name(name) not in {
                normalized_name(n) for n in (card.name, *card.aliases)
            }:
                raise ValueError(f"Conflicting tournament name for {cid}")
    return cards


def eligible_finishes(
    records: list[Finish],
    effective: date,
    as_of: date,
    *,
    snapshot: BanlistSnapshot,
    cards: dict[int, Card],
) -> list[Finish]:
    if snapshot.effective > effective:
        raise ValueError("Tournament window crosses banlists")
    restrictions: dict[int, list[BanlistEntry]] = card_restrictions(cards, snapshot)
    # Group by provider first. A conflicting ID invalidates both player groups,
    # including any otherwise plausible mirrors of either version.
    identities: dict[str, set[tuple]] = defaultdict(set)
    groups: dict[tuple, list[Finish]] = defaultdict(list)
    row: Finish
    for row in sorted(records, key=lambda r: (r.event_at, r.id), reverse=True):
        if (
            not effective <= row.event_at.date() <= as_of
            or row.deck.format != "TCG Advanced"
            or row.players <= 8
            or row.placement not in TOP_EIGHT_PLACEMENTS
        ):
            continue
        event: str = " ".join((row.deck.event or "").casefold().split())
        player: str = " ".join((row.deck.player or "").casefold().split())
        identity: tuple = (event, row.deck.event_date, player)
        identities[row.id].add((identity, row.side_known))
        key: tuple = (
            identity
            if row.side_known
            and event
            and player
            and not re.fullmatch(r"unknown(?: player)?(?: \d+)?|anonymous|n/a", player)
            else (row.id,)
        )
        groups[key].append(row)
    result: list[Finish] = []
    group: list[Finish]
    for group in groups.values():
        versions: set[tuple] = {
            (
                r.players,
                r.placement,
                tuple(sorted(r.deck.main)),
                tuple(sorted(r.deck.extra)),
                r.side_known,
                tuple(sorted(r.deck.side)),
            )
            for r in group
        }
        if len(versions) != 1 or any(len(identities[r.id]) != 1 for r in group):
            log.warning("Quarantined conflicting results %s", [r.id for r in group])
            continue
        row = group[0]
        deck: Deck = row.deck
        violations: list[str] = [
            finding.message
            for finding in check_card_counts(
                Counter(deck.main + deck.extra + deck.side),
                cards,
                snapshot,
                row.event_at.date(),
                row.id,
                restrictions=restrictions,
            )
            if finding.code in {"forbidden", "copy-limit"}
        ]
        if violations:
            log.warning(
                "Quarantined Advanced violations %s on %s: %s",
                [r.id for r in group],
                row.event_at.date(),
                violations,
            )
            continue
        merged: Finish = group[0].model_copy(deep=True)
        merged.sources = list(
            {(s.id, s.url): s for r in group for s in r.sources}.values()
        )
        merged.deck.sources = list(dict.fromkeys(s.id for s in merged.sources))
        result.append(merged)
    return result


def known_zone(
    records: list[Finish], zone: Literal["main", "extra", "side"]
) -> list[Finish]:
    return [r for r in records if r.side_known] if zone == "side" else records


def zone_usage(
    records: list[Finish], zone: Literal["main", "extra", "side"]
) -> dict[int, tuple[int, int]]:
    known: list[Finish] = known_zone(records, zone)
    counts: Counter[int] = Counter(
        cid for r in known for cid in set(getattr(r.deck, zone))
    )
    return {cid: (count, len(known)) for cid, count in counts.items()}


class Excluded(ValueError):
    """Reported result outside the sample, not a transport failure."""


def normalize_record(
    row: dict[str, Any],
    names: dict[str, list[int]],
    rules: RuleSet,
    memberships: dict[int, list[int]],
    *,
    rendered: bytes | None = None,
) -> Finish:
    event: dict[str, Any] = row["event"]
    queried: dict[str, Any] = row.get("queried_event", event)
    placement: Any = row.get("tournamentPlacement")
    players: Any = event.get("playerCount")
    if (
        type(placement) not in (int, float)
        or placement < 1
        or (placement != 3.5 and not placement.is_integer())
    ):
        raise ValueError("Missing or malformed tournamentPlacement")
    if any(
        type(count) is not int or count < 1
        for count in (players, queried.get("playerCount"))
    ):
        raise ValueError("Missing or malformed playerCount")
    flag: str
    for flag in ("ocg", "genesys", "illegal", "incomplete"):
        if row.get(flag) is not True and row.get(flag) is not False:
            raise ValueError(f"Missing or malformed {flag}")
        if row[flag]:
            raise Excluded(f"{flag}={row.get(flag)!r}")
    if any(
        event.get(k) != queried.get(k)
        for k in ("name", "playerCount", "tournamentType")
    ):
        raise ValueError("Event details disagree with the queried event")
    if (
        event.get("format") != "TCG"
        or event.get("tournamentType", {}).get("name")
        not in {"Yu-Gi-Oh! WCQ Regional", "Yu-Gi-Oh! Championship Series"}
        or re.search(
            r"\b(genesys|traditional|edison|goat|speed duel|ocg)\b",
            event["name"],
            re.IGNORECASE,
        )
    ):
        raise Excluded("Unverified Advanced event")
    if placement not in TOP_EIGHT_PLACEMENTS or players <= 8:
        raise Excluded("Outside top eight or insufficient field")
    at: datetime = datetime.fromisoformat(event["date"])
    if at.tzinfo is None:
        raise ValueError("Missing event time zone")
    at = at.astimezone(UTC)
    author: Any = row.get("author")
    player: str | None = author.get("username") if isinstance(author, dict) else author
    label: str = row["deckType"]["name"]
    identity: str = "ygm-" + row["_id"]
    region: str = queried.get("country") or "TCG"
    url: str = "https://www.yugiohmeta.com/top-decks" + quote(row["url"], safe="/%")
    zones: dict[str, list[int]] = {}
    zone: str
    item: dict[str, Any]
    side_known: bool = row.get("side") is not None
    for zone in ("main", "extra", "side"):
        if row.get(zone) is None:
            if zone != "side" and rendered is None:
                raise ValueError(f"Missing {zone}")
            continue
        if not isinstance(row[zone], list):
            raise TypeError(f"Malformed {zone}")
        zones[zone] = []
        for item in row[zone]:
            amount: int = item["amount"]
            if type(amount) is not int or not 1 <= amount <= 3:
                raise ValueError("Invalid amount")
            name: str = item["card"]["name"]
            name = ALIASES.get(name, re.sub(r"^Maliss ([PCQ]) ", r"Maliss <\1> ", name))
            zones[zone].extend([resolve_card_name(name, names, OVERRIDES)] * amount)
    notes: str = f"Event {event['_id']}; canonical JSON SHA-256"
    if rendered is not None:
        html: str = rendered.decode()
        notes += f"; rendered SHA-256 {sha256(rendered).hexdigest()}"
        if (
            html.count('class="extra-side-deck') == 1
            and not row.get("side")
            and {"main", "extra"} <= zones.keys()
        ):
            side_known = False
        else:
            page: Deck = parse_yugiohmeta_html(html, names, OVERRIDES)
            for zone in ("main", "extra", "side"):
                cards: list[int] = getattr(page, zone)
                if zone in zones and sorted(zones[zone]) != sorted(cards):
                    raise ValueError(f"Conflicting rendered {zone}")
                zones[zone] = cards
            side_known = True
    source: Source = Source(
        id=identity,
        title=label,
        kind="tournament",
        url=url,
        source_date=at.date(),
        retrieved=date.today(),
        sha256=sha256(
            json.dumps(row, sort_keys=True, separators=(",", ":")).encode()
        ).hexdigest(),
        notes=notes,
    )
    deck: Deck = Deck(
        id=identity,
        title=label,
        format="TCG Advanced",
        event=event["name"],
        event_date=at.date(),
        player=player,
        region=region,
        sources=[identity],
        notes="" if side_known else "Side unknown; not a complete export.",
        **zones,
    )
    return Finish(
        id=identity,
        deck=deck,
        classification=classify(deck, rules, memberships),
        provider_label=label,
        event_at=at,
        placement=placement,
        players=players,
        region=region,
        side_known=side_known,
        sources=[source],
    )


def refresh_tournaments(
    root: Path,
    output: Path,
    effective: date,
    as_of: date,
    names: dict[str, list[int]],
    rules: RuleSet,
    memberships: dict[int, list[int]],
) -> None:
    cache: Path = root.resolve() / "cache"
    if (
        cache.is_symlink()
        or not output.parent.resolve().is_relative_to(cache)
        or output.is_symlink()
        or output.suffix != ".json"
        or effective > as_of
    ):
        raise ValueError(
            "Expected a JSON candidate under data/cache and an inclusive window"
        )
    records: list[dict[str, Any]] = fetch_records(effective, as_of)
    rows: list[Finish] = []
    rejected: Counter[str] = Counter()
    remaining: int = 10
    row: dict[str, Any]
    for row in records:
        try:
            rendered: bytes | None = None
            if not row["url"].startswith("/") or ".." in row["url"]:
                raise ValueError("Invalid deck link")
            if (
                row.get("main") is None
                or row.get("extra") is None
                or row.get("side") is None
            ):
                if not remaining:
                    raise ValueError("Rendered detail budget exhausted")
                remaining -= 1
                with urlopen(
                    "https://www.yugiohmeta.com/top-decks"
                    + quote(row["url"], safe="/%"),
                    timeout=25,
                ) as response:
                    rendered = response.read()
            rows.append(
                normalize_record(row, names, rules, memberships, rendered=rendered)
            )
        except Excluded as error:
            rejected[str(error)] += 1
        except (KeyError, TypeError, AttributeError, ValueError) as error:
            raise ValueError(f"Malformed result {row['_id']}: {error}") from error
    used: set[int] = {i for r in rows for i in r.deck.main + r.deck.extra + r.deck.side}
    cards: dict[int, Card] = {
        i: Card(id=i, name=name)
        for name, ids in names.items()
        for i in ids
        if i in used
    }
    catalogue: Path = root / "cards.json"
    if catalogue.is_file():
        cards.update(
            {
                c.id: c
                for c in TypeAdapter(list[Card]).validate_json(catalogue.read_bytes())
            }
        )
    selected: list[Finish] = eligible_finishes(
        rows, effective, as_of, snapshot=active_banlist(root, as_of), cards=cards
    )
    print(
        effective,
        as_of,
        len(records),
        "records",
        dict(rejected),
        len(selected),
        "eligible",
    )
    if not selected:
        raise ValueError("No eligible finishes")
    output.parent.mkdir(parents=True, exist_ok=True)
    payload: str = "[\n" + ",\n".join(r.model_dump_json() for r in selected) + "\n]\n"
    with NamedTemporaryFile(dir=output.parent, mode="w", delete=False) as temporary:
        temporary.write(payload)
    Path(temporary.name).replace(output)
