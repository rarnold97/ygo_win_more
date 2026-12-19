from pathlib import Path
import sqlite3
from typing import Any, Literal
import UnityPy
from pydantic import DirectoryPath, FilePath
from yugioh_tools.models import Card, Finding, Record


class OmegaConfig(Record):
    database: FilePath
    bundles: DirectoryPath


def load_cards(database: Path, ids: set[int]) -> dict[int, Card]:
    cards: dict[int, Card] = {}
    connection: sqlite3.Connection = sqlite3.connect(
        database.resolve().as_uri() + "?mode=ro", uri=True
    )
    with connection:
        row: tuple[int, str, str | None, int, int, int]
        for row in connection.execute(
            "SELECT t.id,t.name,t.desc,d.type,d.attribute,d.level FROM texts t JOIN datas d ON t.id=d.id WHERE d.ot & 2 != 0"
        ):
            if row[0] not in ids:
                continue
            stat: int = row[5] & 255
            stat_kind: Literal["level", "rank", "link"] | None = (
                ("link" if row[3] & 0x4000000 else "rank" if row[3] & 0x800000 else "level")
                if row[3] & 1 and stat > 0
                else None
            )
            cards[row[0]] = Card(
                id=row[0],
                name=row[1],
                text=(row[2] or "").replace("[b]", "").replace("[/b]", ""),
                card_type="Monster"
                if row[3] & 1
                else "Spell"
                if row[3] & 2
                else "Trap",
                attribute={
                    1: "EARTH",
                    2: "WATER",
                    4: "FIRE",
                    8: "WIND",
                    16: "LIGHT",
                    32: "DARK",
                    64: "DIVINE",
                }.get(row[4]),
                level=stat if stat_kind else None,
                stat_kind=stat_kind,
                sources=["omega"],
            )
    connection.close()
    cid: int
    for cid in ids - cards.keys():
        cards[cid] = Card(
            id=cid, name=f"Unknown card {cid}", resolution="unknown", sources=["omega"]
        )
    return cards


def export_art(bundle_root: Path, ids: set[int], destination: Path) -> list[Finding]:
    destination.mkdir(parents=True, exist_ok=True)
    remaining: set[int] = {
        cid for cid in ids if not (destination / f"{cid}.jpg").exists()
    }
    bundle: Path
    for bundle in sorted(bundle_root.glob("arts*/**/__data")):
        if not remaining:
            break
        env: Any = UnityPy.load(str(bundle))
        obj: Any
        for obj in env.objects:
            if obj.type.name != "Texture2D":
                continue
            texture: Any = obj.read()
            name: str = texture.m_Name
            if not name.isdecimal() or int(name) not in remaining:
                continue
            cid: int = int(name)
            texture.image.convert("RGB").save(destination / f"{cid}.jpg", quality=88)
            remaining.remove(cid)
        del env
    return [
        Finding(
            code="missing-art",
            record_id=str(cid),
            message=f"No local Omega texture for {cid}; named placeholder will be used.",
        )
        for cid in sorted(remaining)
    ]
