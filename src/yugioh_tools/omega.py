import logging
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Any, Literal

import UnityPy
from pydantic import DirectoryPath, FilePath

from yugioh_tools.models import Card, Finding, Record


class OmegaConfig(Record):
    database: FilePath
    bundles: DirectoryPath


def omega_index(database: Path) -> tuple[dict[str, list[int]], dict[int, list[int]]]:
    names: dict[str, list[int]] = {}
    memberships: dict[int, list[int]] = {}
    with closing(sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True)) as connection:
        cid: int
        name: str
        blob: bytes | None
        for cid, name, blob in connection.execute(
            "SELECT t.id,t.name,d.setcode FROM texts t JOIN datas d ON d.id=t.id WHERE (d.ot & 2) != 0 ORDER BY t.id"
        ):
            names.setdefault(name, []).append(cid)
            if blob is None:
                memberships[cid] = []
            elif isinstance(blob, bytes) and len(blob) % 2 == 0:
                memberships[cid] = [int.from_bytes(blob[i:i+2], "little") for i in range(0, len(blob), 2)]
            else:
                logging.getLogger(__name__).warning("Ignoring malformed Omega setcode for card %d", cid)
    return names, memberships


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
    # Later Omega bundle numbers contain replacement textures for earlier IDs.
    bundles: list[Path] = list(bundle_root.glob("arts*/**/__data"))
    bundles.sort(key=lambda path: path.stat().st_mtime_ns, reverse=True)
    bundles.sort(
        key=lambda path: (
            int(path.relative_to(bundle_root).parts[0][4:])
            if path.relative_to(bundle_root).parts[0][4:].isdecimal()
            else -1
        ),
        reverse=True,
    )
    for bundle in bundles:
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
