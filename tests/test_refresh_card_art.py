import sqlite3
from contextlib import closing
from pathlib import Path
from unittest.mock import Mock

import pytest
from PIL import Image

from yugioh_tools.refresh_card_art import refresh_art


def test_refresh_prefers_latest_exact_texture_then_verified_print(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    player: Path = tmp_path / "player"
    db: Path = player / "Data/locales/en-US/cards.cdb"
    db.parent.mkdir(parents=True)
    with closing(sqlite3.connect(db)) as conn, conn:
        conn.executescript("""
        CREATE TABLE datas(id INTEGER PRIMARY KEY, alias INTEGER);
        CREATE TABLE texts(id INTEGER PRIMARY KEY,name TEXT);
        INSERT INTO datas VALUES(1,0),(2,1),(3,1),(4,1),(5,0);
        INSERT INTO texts VALUES(1,'A'),(2,'A'),(3,'Other'),(4,'A'),(5,'Unrelated');
        """)
    art: Path = player / "Art"
    art.mkdir()
    (art / "1.jpg").write_bytes(b"stale")
    (art / "5.png").write_bytes(b"custom")
    bundle: str
    for bundle in ["arts9", "arts10"]:
        file: Path = tmp_path / bundle / "revision/__data"
        file.parent.mkdir(parents=True)
        file.touch()

    def load(path: str) -> Mock:
        obj: Mock = Mock()
        obj.type.name = "Texture2D"
        obj.read.return_value.m_Name = "1"
        obj.read.return_value.image = Image.new(
            "RGB", (8, 8), "red" if "arts10" in path else "blue"
        )
        other: Mock = Mock()
        other.type.name = "Texture2D"
        other.read.return_value.m_Name = "4"
        other.read.return_value.image = Image.new("RGB", (8, 8), "green")
        return Mock(objects=[obj, other])

    monkeypatch.setattr("UnityPy.load", load)
    assert refresh_art(player, tmp_path) == [3]
    assert (art / "1.jpg").read_bytes() == (art / "2.jpg").read_bytes()
    assert Image.open(art / "1.jpg").getpixel((0, 0))[0] > 240
    assert Image.open(art / "4.jpg").getpixel((0, 0))[1] > 100
    assert (art / "5.png").read_bytes() == b"custom"
    assert not (art / "3.jpg").exists()
