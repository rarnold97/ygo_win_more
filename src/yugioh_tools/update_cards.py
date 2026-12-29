"""Install a validated English card catalog in a stopped MDPro3 player."""

import argparse
import os
import shutil
import sqlite3
import sys
from contextlib import closing
from http.client import HTTPException
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

CATALOG: Path = Path('Data/locales/en-US/cards.cdb')
NATIVE: str = f'https://raw.githubusercontent.com/SethPDA/MDPro3/main/{CATALOG.as_posix()}'
OMEGA: Path = Path('/Applications/YGO Omega/YGO Omega.app/Contents/Files/Bundles/db')
STATS: tuple[str, ...] = tuple('id ot alias setcode type atk def level race attribute category'.split())
TEXT: tuple[str, ...] = ('id', 'name', 'desc', *(f'str{i}' for i in range(1, 17)))


def update_cards(source: str, player: Path) -> None:
    target: Path = player / CATALOG
    if not target.parent.is_dir():
        raise ValueError(f'Missing player locale directory: {target.parent}')
    if target.is_symlink() or any(Path(str(target) + suffix).exists() for suffix in ('-wal', '-shm', '-journal')):
        raise ValueError(f'Refusing to replace linked or active database: {target}')
    with TemporaryDirectory(dir=target.parent) as work:
        stage: Path = Path(work) / 'cards.cdb'
        catalog: Path
        origin: str
        if source == 'mdpro3':
            catalog = Path(work) / 'download.cdb'
            origin = NATIVE
            try:
                with urlopen(NATIVE, timeout=20) as response, catalog.open('wb') as out:
                    shutil.copyfileobj(response, out)
            except (OSError, HTTPException) as exc:
                checkout: Path = Path(os.environ.get('MDPRO3_CHECKOUT', 'extern/MDPro3'))
                catalog = checkout / CATALOG
                origin = str(catalog)
                print(f'Download failed ({exc}); checkout fallback: {catalog} (may be older).', file=sys.stderr)
        else:
            catalog = Path(os.environ.get('OMEGA_CARD_DB', OMEGA))
            origin = str(catalog)
        if target.exists() and catalog.exists() and catalog.samefile(target):
            raise ValueError('Source is the player database; nothing to update.')
        with closing(sqlite3.connect(catalog.resolve().as_uri() + '?mode=ro', uri=True)) as src, closing(sqlite3.connect(stage)) as dst:
            src.execute('PRAGMA trusted_schema=OFF')
            src.execute('BEGIN')
            if src.execute('PRAGMA quick_check').fetchall() != [('ok',)]:
                raise ValueError(f'SQLite integrity check failed: {origin}')
            # MDPro3 reads SELECT datas.*, texts.* by ordinal. Project by name
            # rather than inheriting the source database's column order or extras.
            table: str
            columns: tuple[str, ...]
            for table, columns in [('datas', STATS), ('texts', TEXT)]:
                names: str = ','.join(columns)
                definitions: str = ','.join(f'{col} {"INTEGER" if table == "datas" else "TEXT"}' for col in columns[1:])
                dst.execute(f'CREATE TABLE {table}(id INTEGER PRIMARY KEY,{definitions})')
                rows: sqlite3.Cursor = src.execute(f'SELECT {names} FROM {table}')
                insert: str = f'INSERT INTO {table} VALUES ({",".join("?" for _ in columns)})'
                row: tuple
                for row in rows:
                    if table == 'datas' and source == 'omega':
                        code: bytes | int | None = row[3]
                        if isinstance(code, bytes):
                            if len(code) % 2 or len(code.rstrip(b"\0")) > 8:
                                raise ValueError(f'Unrepresentable Omega setcode for card {row[0]}')
                            code = int.from_bytes(code[:8].ljust(8, b"\0"), 'little', signed=True)
                        row = (*row[:3], code or 0, *row[4:])
                    if not isinstance(row[0], int) or (table == 'datas' and not all(isinstance(v, int) for v in row)):
                        raise ValueError(f'Invalid numeric card data in {table}: {row[0]}')
                    dst.execute(insert, row)
            count: int = dst.execute('SELECT count(*) FROM datas JOIN texts USING(id)').fetchone()[0]
            if not count or any(dst.execute(f'SELECT count(*) FROM {table}').fetchone()[0] != count for table in ('datas', 'texts')):
                raise ValueError('Catalog is empty or card IDs and text IDs do not match.')
            dst.commit()
        if target.exists():
            shutil.copymode(target, stage)
        stage.replace(target)
        print(f'Updated {target}: {count} cards from {origin}')


if __name__ == '__main__':
    parser: argparse.ArgumentParser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', choices=('mdpro3', 'omega'))
    parser.add_argument('player', type=Path)
    args: argparse.Namespace = parser.parse_args()
    try:
        update_cards(args.source, args.player)
    except (sqlite3.Error, OSError, ValueError) as error:
        hint: str = ' Set OMEGA_CARD_DB to a readable Omega SQLite catalog.' if args.source == 'omega' else ''
        parser.exit(1, f'Card database update failed: {error}.{hint}\n')
