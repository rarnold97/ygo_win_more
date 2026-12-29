import sqlite3
from contextlib import closing
from pathlib import Path
from zipfile import ZipFile

import pytest

from yugioh_tools.prepare_hand_cards import prepare_cards
from yugioh_tools.update_cards import CATALOG, STATS, TEXT


def test_deck_repair_is_selective_and_repeatable(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    target: Path = tmp_path / CATALOG
    target.parent.mkdir(parents=True)
    omega: Path = tmp_path / "omega.db"
    monkeypatch.setenv("OMEGA_CARD_DB", str(omega))
    path: Path
    for path in (target, omega):
        with closing(sqlite3.connect(path)) as db, db:
            db.execute(
                f"CREATE TABLE datas(id INTEGER PRIMARY KEY,{','.join(STATS[1:])})"
            )
            db.execute(
                f"CREATE TABLE texts(id INTEGER PRIMARY KEY,{','.join(TEXT[1:])})"
            )
            if path == omega:
                code: int
                for code in (10, 11, 12, 13):
                    db.execute(
                        "INSERT INTO datas VALUES(?,2,0,x'6200',2,0,0,0,0,0,0)", (code,)
                    )
                    db.execute(
                        "INSERT INTO texts(id,name,desc,str2) VALUES(?,'New','Effect','Search')",
                        (code,),
                    )
            else:
                db.execute("INSERT INTO datas VALUES(10,2,0,55,2,0,0,0,0,0,0)")
                db.execute(
                    "INSERT INTO texts(id,name,desc) VALUES(10,'Keep','Original'),(12,'Partial','')"
                )
    deck: Path = tmp_path / "deck.ydk"
    deck.write_text("#main\n10\n#extra\n11\n!side\n12\n")
    (tmp_path / "Art").mkdir()
    (tmp_path / "Art/10.png").write_bytes(b"existing")
    (tmp_path / "Art/11.jpg").write_bytes(b"existing")
    with ZipFile(tmp_path / "Data/script.zip", "w") as scripts:
        scripts.writestr("script/c10.lua", "existing")
        scripts.writestr("script/c11.lua", "existing")
    for _ in range(2):
        issues: list[str] = prepare_cards(tmp_path, [deck], tmp_path, "omega")
        assert len(issues) == 2 and all("12" in issue for issue in issues)
        with closing(sqlite3.connect(target)) as db:
            assert db.execute(
                "SELECT id,setcode,desc,str2 FROM datas JOIN texts USING(id) ORDER BY id"
            ).fetchall() == [
                (10, 55, "Original", None),
                (11, 98, "Effect", "Search"),
                (12, 98, "Effect", "Search"),
            ]
            assert db.execute("SELECT str16 FROM texts WHERE id=11").fetchone() == ("",)
