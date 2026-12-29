"""Refresh the installed English lesson catalog's artwork from local Omega bundles."""

import argparse
import sqlite3
from contextlib import closing
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory

from yugioh_tools.omega import export_art
from yugioh_tools.update_cards import CATALOG, OMEGA

# Older English MDPro3 catalog has a different passcode for the same card.
ART_CORRECTIONS: dict[tuple[int, str], int] = {
    (89813287, "Adamancipator Risen - Tiamite"): 89913287,
    (88421252, 'Counter Spell "Negate Attack"'): 100200298,
}


def refresh_art(player: Path, bundles: Path) -> list[int]:
    with closing(
        sqlite3.connect((player / CATALOG).resolve().as_uri() + "?mode=ro", uri=True)
    ) as db:
        cards: dict[int, tuple[str, int]] = {
            code: (name, alias)
            for code, name, alias in db.execute(
                "SELECT id,name,alias FROM datas JOIN texts USING(id) WHERE id>0"
            )
        }
    if not cards or not next(bundles.glob("arts*/**/__data"), None):
        raise ValueError("Expected a populated catalog and local Omega artwork bundles")
    art: Path = player / "Art"
    art.mkdir(exist_ok=True)
    missing: list[int] = []
    with TemporaryDirectory(dir=player) as temp:
        stage: Path = Path(temp)
        export_art(bundles, set(cards).union(ART_CORRECTIONS.values()), stage)
        exact: set[int] = {int(f.stem) for f in stage.glob("*.jpg")}
        code: int
        name: str
        alias: int
        for code, (name, alias) in cards.items():
            if code in exact:
                continue
            if (art / f"{code}.jpg").exists() or (art / f"{code}.png").exists():
                continue
            source: int | None = ART_CORRECTIONS.get((code, name))
            if alias in cards and name and name == cards[alias][0]:
                source = alias
            if source in exact:
                copyfile(stage / f"{source}.jpg", stage / f"{code}.jpg")
            else:
                missing.append(code)
        file: Path
        for file in stage.glob("*.jpg"):
            if int(file.stem) in cards:
                file.replace(art / file.name)
    return sorted(missing)


if __name__ == "__main__":
    parser: argparse.ArgumentParser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("player", type=Path)
    parser.add_argument("--bundles", type=Path, default=OMEGA.parent)
    args: argparse.Namespace = parser.parse_args()
    unresolved: list[int] = refresh_art(args.player, args.bundles)
    print(f"Unresolved artwork ({len(unresolved)}): {unresolved}")
    raise SystemExit(bool(unresolved))
