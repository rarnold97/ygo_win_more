from pathlib import Path
from datetime import date
from yugioh_tools.banlists import read_banlist
from yugioh_tools.replays import HandtrapEntry
from yugioh_tools.handtraps import load_handtraps


def test_catalogue_resolved_and_limits() -> None:
    entries: list[HandtrapEntry] = load_handtraps(
        Path("data"),
        read_banlist(Path("data/TCG_banlists/2026-10-19.md")),
        date(2026, 11, 27),
    )
    assert len(entries) == 364
    assert len({e.id for e in entries}) == 364
    assert next(e for e in entries if e.name == "Droll & Lock Bird").limit == 1
    assert all(e.text and e.id for e in entries)
