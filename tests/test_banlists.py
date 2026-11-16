from collections import Counter
from datetime import date
from pathlib import Path
import pytest
from yugioh_tools.banlists import read_banlist, check_deck
from yugioh_tools.models import Card, Deck, BanlistSnapshot


def test_snapshot_counts() -> None:
    snapshot: BanlistSnapshot = read_banlist(Path("data/TCG_banlists/2026-10-19.md"))
    assert Counter(entry.advanced for entry in snapshot.entries) == {
        "Forbidden": 156,
        "Limited": 93,
        "Semi-Limited": 7,
    }
    assert len({entry.name for entry in snapshot.entries}) == 256


def test_restrictions_and_delayed_change() -> None:
    snapshot: BanlistSnapshot = read_banlist(Path("data/TCG_banlists/2026-10-19.md"))
    cards: dict[int, Card] = {
        1: Card(id=1, name="Elfnote Tinia"),
        2: Card(id=2, name="Droll & Lock Bird"),
        3: Card(id=3, name="Perfectron Hydradrive Dragon"),
    }
    deck: Deck = Deck(main=[1, 2, 3], side=[2, 3])
    findings: list = check_deck(deck, cards, snapshot, date(2026, 10, 28))
    assert {"forbidden", "copy-limit", "pending-restriction"} <= {
        f.code for f in findings
    }
    assert "pending-restriction" not in {
        f.code for f in check_deck(deck, cards, snapshot, date(2026, 11, 11))
    }
    assert "unknown-card" in {
        f.code
        for f in check_deck(Deck(main=[999]), cards, snapshot, date(2026, 10, 28))
    }


def test_ambiguous_names_rejected() -> None:
    snapshot: BanlistSnapshot = read_banlist(Path("data/TCG_banlists/2026-10-19.md"))
    with pytest.raises(ValueError, match="Ambiguous"):
        check_deck(
            Deck(),
            {1: Card(id=1, name="A B"), 2: Card(id=2, name="a  b")},
            snapshot,
            date(2026, 10, 28),
        )


def test_bad_snapshot(tmp_path: Path) -> None:
    path: Path = tmp_path / "bad.md"
    path.write_text("# Missing metadata")
    with pytest.raises(ValueError):
        read_banlist(path)


def test_explicit_alias_shares_copy_limit() -> None:
    snapshot: BanlistSnapshot = read_banlist(Path("data/TCG_banlists/2026-10-19.md"))
    cards: dict[int, Card] = {
        1: Card(id=1, name="Droll & Lock Bird"),
        2: Card(id=2, name="Droll & Lock Bird", alias_of=1),
    }
    findings: list = check_deck(
        Deck(main=[1], side=[2]), cards, snapshot, date(2026, 10, 28)
    )
    assert len([f for f in findings if f.code == "copy-limit"]) == 1
