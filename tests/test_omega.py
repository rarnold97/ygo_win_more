from pathlib import Path
import sqlite3
from yugioh_tools.omega import load_cards, export_art
from yugioh_tools.models import Card


def test_readonly_catalog(tmp_path: Path) -> None:
    db: Path = tmp_path / "cards.db"
    connection: sqlite3.Connection
    with sqlite3.connect(db) as connection:
        connection.executescript(
            "CREATE TABLE texts(id INTEGER, name TEXT, desc TEXT); CREATE TABLE datas(id INTEGER, type INTEGER, attribute INTEGER, level INTEGER, ot INTEGER DEFAULT 3); INSERT INTO texts VALUES(1, 'Test Monster', 'Effect'); INSERT INTO datas(id,type,attribute,level) VALUES(1, 33, 32, 4); INSERT INTO texts VALUES(2, 'Test Monster', 'Rush effect'); INSERT INTO datas VALUES(2,33,32,4,5);"
        )
    before: bytes = db.read_bytes()
    cards: dict[int, Card] = load_cards(db, {1, 2, 999})
    assert cards[1].text == "Effect"
    assert cards[1].card_type == "Monster"
    assert cards[999].resolution == "unknown"
    assert cards[2].resolution == "unknown"
    assert db.read_bytes() == before


def test_missing_art(tmp_path: Path) -> None:
    findings: list = export_art(tmp_path, {1}, tmp_path / "out")
    assert findings[0].code == "missing-art"


def test_monster_stat_kinds_and_non_monsters(tmp_path: Path) -> None:
    db: Path = tmp_path / "stats.db"
    with sqlite3.connect(db) as connection:
        connection.executescript(
            "CREATE TABLE texts(id INTEGER, name TEXT, desc TEXT);"
            "CREATE TABLE datas(id INTEGER, type INTEGER, attribute INTEGER, level INTEGER, ot INTEGER);"
            "INSERT INTO texts VALUES(1,'Link Spider',''),(2,'Number 90',''),(3,'Monster',''),(4,'Spell',''),(5,'Trap',''),(6,'No level','');"
            "INSERT INTO datas VALUES(1,67108897,32,1,3),(2,8388641,32,8,3),(3,33,32,4,3),(4,2,0,0,3),(5,4,0,0,3),(6,33,32,0,3);"
        )
    cards: dict[int, Card] = load_cards(db, {1, 2, 3, 4, 5, 6, 7})
    assert [(cards[i].stat_kind, cards[i].level) for i in (1, 2, 3)] == [("link", 1), ("rank", 8), ("level", 4)]
    assert [(cards[i].stat_kind, cards[i].level) for i in (4, 5, 6, 7)] == [(None, None)] * 4


def test_catalogue_preserves_verified_extra_deck_stat_kinds() -> None:
    import json

    cards: list[Card] = [Card.model_validate(item) for item in json.loads(Path("data/cards.json").read_text())]
    by_id: dict[int, Card] = {card.id: card for card in cards}
    assert (by_id[98978921].stat_kind, by_id[98978921].level) == ("link", 1)
    assert (by_id[8165596].stat_kind, by_id[8165596].level) == ("rank", 8)
