"""Reviewed offline catalogue; current legality is independent of usage."""

import json
from datetime import date
from pathlib import Path
from yugioh_tools.banlists import normalized_name, read_banlist
from yugioh_tools.models import BanlistSnapshot
from yugioh_tools.replays import HandtrapEntry


def active_banlist(root: Path, on_date: date) -> BanlistSnapshot:
    snapshots: list[BanlistSnapshot] = [
        read_banlist(p) for p in (root / "TCG_banlists").glob("*.md")
    ]
    return max(
        (s for s in snapshots if s.effective <= on_date), key=lambda s: s.effective
    )


def load_handtraps(
    root: Path, banlist: BanlistSnapshot, on_date: date
) -> list[HandtrapEntry]:
    path: Path = root / "handtraps/catalogue.json"
    entries: list[HandtrapEntry] = (
        [HandtrapEntry.model_validate(e) for e in json.loads(path.read_text())]
        if path.exists()
        else []
    )
    limits: dict[str, int] = {
        normalized_name(e.name): {
            "Forbidden": 0,
            "Limited": 1,
            "Semi-Limited": 2,
            "Unlimited": 3,
        }[e.advanced]
        for e in banlist.entries
        if e.effective <= on_date
    }
    entry: HandtrapEntry
    for entry in entries:
        entry.limit = limits.get(normalized_name(entry.name), 3)
    return entries
