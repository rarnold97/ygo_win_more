from collections import Counter
from datetime import date
from pathlib import Path
import re
import unicodedata
from yugioh_tools.models import BanlistEntry, BanlistSnapshot, Card, Deck, Finding


def normalized_name(name: str) -> str:
    return " ".join(
        unicodedata.normalize("NFKC", name)
        .replace("’", "'")
        .replace("“", '"')
        .replace("”", '"')
        .casefold()
        .split()
    )


def read_banlist(path: Path) -> BanlistSnapshot:
    text: str = path.read_text(encoding="utf-8")
    metadata: dict[str, str] = dict(
        re.findall(r"^- (Effective date|Retrieved|Official source): (.+)$", text, re.M)
    )
    if len(metadata) != 3:
        raise ValueError(
            "Banlist requires effective date, retrieval date and official source"
        )
    effective: date = date.fromisoformat(metadata["Effective date"])
    overrides: dict[str, date] = {}
    notes: list[str] = [
        line for line in text.splitlines() if line.startswith("- **Delayed change:**")
    ]
    note: str
    for note in notes:
        match: re.Match[str] | None = re.search(
            r"the change to (.+?) does not take effect.*?\*\*(\w+ \d+, \d{4})\*\*",
            note,
            re.I,
        )
        if not match:
            raise ValueError("Unsupported delayed-change note")
        from datetime import datetime

        overrides[normalized_name(match[1])] = datetime.strptime(
            match[2], "%B %d, %Y"
        ).date()
    entries: list[BanlistEntry] = []
    line: str
    for line in text.splitlines():
        if not line.startswith("| ") or "`" not in line:
            continue
        cells: list[str] = [
            cell.strip().strip("`") for cell in re.split(r"(?<!\\)\|", line.strip("|"))
        ]
        if (
            len(cells) != 5
            or cells[2] not in ("Forbidden", "Limited", "Semi-Limited", "Unlimited")
            or cells[3] not in ("Forbidden", "Limited", "Semi-Limited", "Unlimited")
        ):
            raise ValueError("Invalid banlist row")
        entries.append(
            BanlistEntry(
                card_type=cells[0],
                name=cells[1],
                advanced=cells[2],
                traditional=cells[3],
                remarks=cells[4],
                effective=overrides.get(normalized_name(cells[1]), effective),
            )
        )
    names: list[str] = [normalized_name(entry.name) for entry in entries]
    if not entries or len(names) != len(set(names)) or not set(overrides) <= set(names):
        raise ValueError(
            "Missing rows, ambiguous names, or unknown delayed-change card"
        )
    return BanlistSnapshot(
        effective=effective,
        retrieved=date.fromisoformat(metadata["Retrieved"]),
        source=metadata["Official source"],
        entries=entries,
    )


def check_deck(
    deck: Deck, cards: dict[int, Card], snapshot: BanlistSnapshot, on_date: date
) -> list[Finding]:
    card: Card
    for card in cards.values():
        if card.alias_of is not None and (
            card.alias_of not in cards
            or normalized_name(cards[card.alias_of].name) != normalized_name(card.name)
        ):
            raise ValueError("Invalid explicit card alias")
    names: list[str] = [
        normalized_name(card.name)
        for card in cards.values()
        if card.resolution == "resolved" and card.alias_of is None
    ]
    if len(names) != len(set(names)):
        raise ValueError("Ambiguous normalized card names")
    findings: list[Finding] = []
    if on_date < snapshot.effective:
        return [
            Finding(
                code="snapshot-not-effective",
                record_id=deck.id,
                message="Choose an earlier verified banlist; this snapshot is not yet effective.",
            )
        ]
    entries: dict[str, BanlistEntry] = {
        normalized_name(entry.name): entry for entry in snapshot.entries
    }
    section: str
    minimum: int
    maximum: int
    for section, minimum, maximum in (
        ("main", 40, 60),
        ("extra", 0, 15),
        ("side", 0, 15),
    ):
        if not minimum <= len(getattr(deck, section)) <= maximum:
            findings.append(
                Finding(
                    code="deck-size",
                    record_id=deck.id,
                    message=f"{section}: expected {minimum}–{maximum} cards.",
                )
            )
    cid: int
    count: int
    for cid, count in Counter(
        (cards[cid].alias_of or cid) if cid in cards else cid
        for cid in deck.main + deck.extra + deck.side
    ).items():
        card: Card | None = cards.get(cid)
        if card is None or card.resolution != "resolved":
            findings.append(
                Finding(
                    code="unknown-card",
                    record_id=deck.id,
                    message=f"Unknown card {cid}; legality unverified.",
                )
            )
            continue
        entry: BanlistEntry | None = entries.get(normalized_name(card.name))
        if entry and entry.effective > on_date:
            findings.append(
                Finding(
                    code="pending-restriction",
                    record_id=deck.id,
                    message=f"{card.name}: published change effective {entry.effective}; prior status and availability unverified.",
                )
            )
            continue
        limit: int = (
            {"Forbidden": 0, "Limited": 1, "Semi-Limited": 2, "Unlimited": 3}[
                entry.advanced
            ]
            if entry
            else 3
        )
        if count > limit:
            findings.append(
                Finding(
                    severity="error",
                    code="forbidden" if limit == 0 else "copy-limit",
                    record_id=deck.id,
                    message=f"{card.name}: {count} copies, permitted {limit} across all sections.",
                )
            )
    return findings
