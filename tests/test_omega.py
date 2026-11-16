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
