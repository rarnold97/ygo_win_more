"""Fill missing hand-test art and catalog rows in a stopped, writable lesson package."""

import argparse
import sqlite3
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from yugioh_tools.decks import parse_ydk
from yugioh_tools.models import Deck
from yugioh_tools.omega import export_art
from yugioh_tools.update_cards import CATALOG, OMEGA, STATS, TEXT, update_cards


def prepare_cards(
    player: Path, decks: list[Path], bundles: Path, source: str | None
) -> list[str]:
    ids: set[int] = set()
    path: Path
    for path in decks:
        deck: Deck = parse_ydk(path.read_text(encoding="utf-8-sig"))
        ids.update(deck.main + deck.extra + deck.side)
    if not ids:
        raise ValueError("No cards found in supplied decks")
    problems: list[str] = []
    art: Path = player / "Art"
    missing: set[int] = {i for i in ids if not (art / f"{i}.png").is_file()}
    database: Path = player / CATALOG
    if not database.is_file() or database.is_symlink():
        raise ValueError(f"Expected a local player catalog at {database}")
    with (
        closing(sqlite3.connect(database)) as db,
        ZipFile(player / "Data/script.zip") as scripts,
    ):
        db.execute("PRAGMA trusted_schema=OFF")
        available: set[str] = {
            entry.filename for entry in scripts.infolist() if entry.file_size > 0
        }
        if source:
            # Normalize in isolation. Keep all unrelated cards and existing playable stats.
            with TemporaryDirectory() as work:
                stage: Path = Path(work)
                (stage / CATALOG).parent.mkdir(parents=True)
                update_cards(source, stage)
                db.execute("ATTACH DATABASE ? AS candidate", (str(stage / CATALOG),))
                with db:
                    db.execute("CREATE TEMP TABLE wanted(id INTEGER PRIMARY KEY)")
                    db.executemany("INSERT INTO wanted VALUES (?)", [(i,) for i in ids])
                    stats: str = ",".join(STATS)
                    fields: str = ",".join(TEXT)
                    values: str = ",".join(
                        ["id", *(f"coalesce({f},'')" for f in TEXT[1:])]
                    )
                    db.execute(f"""INSERT INTO main.datas({stats})
                        SELECT {stats} FROM candidate.datas JOIN wanted USING(id)
                        WHERE id NOT IN (SELECT id FROM main.datas)
                        AND id IN (SELECT id FROM candidate.texts WHERE trim(name)<>'' AND trim(desc)<>'')""")
                    db.execute(f"""INSERT INTO main.texts({fields})
                        SELECT {values} FROM candidate.texts JOIN wanted USING(id)
                        WHERE trim(name)<>'' AND trim(desc)<>''
                        AND id IN (SELECT id FROM main.datas)
                        ON CONFLICT(id) DO UPDATE SET
                        {",".join(f"{f}=excluded.{f}" for f in TEXT[1:])}
                        WHERE coalesce(trim(texts.desc),'')='' OR coalesce(trim(texts.name),'')=''""")
                db.execute("DETACH DATABASE candidate")
        code: int
        for code in sorted(ids):
            row: tuple[int, int] | None = db.execute(
                """SELECT type,alias FROM datas JOIN texts USING(id)
                WHERE id=? AND trim(name)<>'' AND trim(desc)<>''""",
                (code,),
            ).fetchone()
            if not row:
                problems.append(f"{code} missing card data or effect text")
                continue
            kind: int
            alias: int
            kind, alias = row
            if kind & (2 | 4 | 32 | 0x1000000) and not any(
                f"script/c{i}.lua" in available for i in (code, alias) if i
            ):
                problems.append(f"{code} needs a compatible effect script")
    problems.extend(f.message for f in export_art(bundles, missing, art))
    return problems


if __name__ == "__main__":
    parser: argparse.ArgumentParser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("player", type=Path)
    parser.add_argument("decks", type=Path, nargs="+")
    parser.add_argument("--bundles", type=Path, default=OMEGA.parent)
    parser.add_argument("--source", choices=("mdpro3", "omega"))
    args: argparse.Namespace = parser.parse_args()
    issues: list[str] = prepare_cards(
        args.player, args.decks, args.bundles, args.source
    )
    if issues:
        parser.exit(1, "\n".join(issues) + "\n")
    print("Deck card checks passed.")
