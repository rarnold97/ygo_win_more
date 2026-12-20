import re
from collections import Counter
from collections.abc import Mapping
from datetime import date
from urllib.parse import unquote

from yugioh_tools.models import Deck, UsageReport, UsageRow


def deduplicate_decks(
    decks: list[Deck], *, redirects: dict[str, str] | None = None
) -> list[Deck]:
    unique: dict[tuple, Deck] = {}
    deck: Deck
    index: int
    for index, deck in enumerate(decks):
        # Without event/player/date provenance identical lists cannot prove a mirror.
        key: tuple = (
            (
                " ".join(deck.event.casefold().split()),
                " ".join(deck.player.casefold().split()),
                deck.event_date,
                deck.format,
                tuple(sorted(deck.main)),
                tuple(sorted(deck.extra)),
                tuple(sorted(deck.side)),
            )
            if (deck.event or "").strip()
            and (deck.player or "").strip()
            and deck.event_date
            else ("unverified", index)
        )
        if key not in unique:
            unique[key] = deck.model_copy(deep=True)
        else:
            if unique[key].variant_id != deck.variant_id:
                unique[key].variant_id = None
            if redirects is not None:
                redirects[deck.id] = unique[key].id
            unique[key].sources = list(
                dict.fromkeys(unique[key].sources + deck.sources)
            )
    return list(unique.values())


def summarize_usage(decks: list[Deck]) -> UsageReport:
    if (
        len({(deck.format, deck.variant, deck.banlist) for deck in decks}) > 1
        or len({deck.variant_id for deck in decks if deck.variant_id}) > 1
    ):
        raise ValueError("Usage requires a single format, variant and banlist cohort")
    decks = deduplicate_decks(decks)
    counts: list[Counter[int]] = [
        Counter(deck.main + deck.extra + deck.side) for deck in decks
    ]
    ids: set[int] = {cid for count in counts for cid in count}
    dates: list[date] = [deck.event_date for deck in decks if deck.event_date]
    rows: list[UsageRow] = [
        UsageRow(
            card=cid,
            decks=sum(cid in count for count in counts),
            inclusion_rate=sum(cid in count for count in counts) / len(decks),
            copies=dict(sorted(Counter(count[cid] for count in counts).items())),
        )
        for cid in ids
    ]
    return UsageReport(
        denominator=len(decks),
        format=decks[0].format if decks else None,
        variant=decks[0].variant if decks else None,
        start=min(dates) if dates else None,
        end=max(dates) if dates else None,
        rows=sorted(rows, key=lambda row: (-row.inclusion_rate, row.card)),
    )


def resolve_card_name(
    name: str,
    candidates: Mapping[str, list[int]],
    overrides: Mapping[str, int] | None = None,
) -> int:
    ids: list[int] | None = candidates.get(name)
    if ids is None:
        raise ValueError(f"Unresolved exact tournament card name: {name}")
    unique_ids: list[int] = list(dict.fromkeys(ids))
    selected: int | None = (overrides or {}).get(name)
    if selected is not None:
        if selected not in unique_ids:
            raise ValueError(
                f"Reviewed override for {name} is not a candidate: {selected}"
            )
        return selected
    if len(unique_ids) != 1:
        raise ValueError(f"Ambiguous exact card name: {name}: {unique_ids}")
    return unique_ids[0]


def parse_yugiohmeta_html(
    text: str,
    names: Mapping[str, list[int]],
    overrides: Mapping[str, int] | None = None,
) -> Deck:
    regions: list[str] = re.split(r'<div class="extra-side-deck\b[^\"]*">', text)
    if len(regions) != 3:
        raise ValueError(
            "Expected Main/Extra/Side rendered regions; source layout changed"
        )
    sections: dict[str, list[int]] = {}
    region: str
    section: str
    for section, region in zip(("main", "extra", "side"), regions, strict=True):
        cards: list[int] = []
        previous: int = 0
        match: re.Match[str]
        for match in re.finditer(r'href="/cards/([^\"]+)"', region):
            name: str = unquote(match[1])
            card_id: int = resolve_card_name(name, names, overrides)
            quantities: list[str] = re.findall(
                r'alt="([123]) copies"', region[previous : match.start()]
            )
            cards.extend([card_id] * (int(quantities[-1]) if quantities else 1))
            previous = match.end()
        sections[section] = cards
    return Deck(main=sections["main"], extra=sections["extra"], side=sections["side"])
