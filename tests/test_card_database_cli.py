import os
import sqlite3
import subprocess
from pathlib import Path

import pytest


@pytest.mark.parametrize('source', ['mdpro3', 'omega', 'invalid-omega'])
def test_update_cards_through_launcher(tmp_path: Path, source: str) -> None:
    relative: Path = Path('Data/locales/en-US/cards.cdb')
    target: Path = tmp_path / 'Player' / relative
    target.parent.mkdir(parents=True)
    target.write_bytes(b'original')
    catalog: Path = tmp_path / 'checkout' / relative
    catalog.parent.mkdir(parents=True)
    strings: str = ','.join(f'str{i} TEXT' for i in range(1, 17))
    with sqlite3.connect(catalog) as db:
        db.executescript(f'''CREATE TABLE texts(id INTEGER PRIMARY KEY,name TEXT,desc TEXT,{strings});
            CREATE TABLE datas(id INTEGER PRIMARY KEY,ot INTEGER,alias INTEGER,setcode INTEGER,type INTEGER,atk INTEGER,def INTEGER,level INTEGER,race INTEGER,attribute INTEGER,category INTEGER);
            INSERT INTO texts(id,name,desc) VALUES(46986414,'Dark Magician','Spellcaster');
            INSERT INTO datas VALUES(46986414,3,0,326,17,2500,2100,7,2,32,0);''')
        if source == 'omega':
            db.execute("UPDATE datas SET setcode=x'4601'")
    if source == 'invalid-omega':
        catalog.write_bytes(b'not sqlite')
    before: bytes = catalog.read_bytes()
    result: subprocess.CompletedProcess[str] = subprocess.run(
        ['./winmore_cli', 'debug', 'cards', source.removeprefix('invalid-'), '--player', str(tmp_path / 'Player')],
        env={**os.environ, 'https_proxy': 'http://127.0.0.1:1', 'no_proxy': '', 'MDPRO3_CHECKOUT': str(tmp_path / 'checkout'), 'OMEGA_CARD_DB': str(catalog)},
        text=True, capture_output=True, timeout=60,
    )
    assert catalog.read_bytes() == before
    if source == 'invalid-omega':
        assert result.returncode != 0 and 'OMEGA_CARD_DB' in result.stderr
        assert target.read_bytes() == b'original'
    else:
        assert result.returncode == 0, result.stderr
        if source == 'mdpro3':
            assert 'fallback' in result.stderr.lower()
        with sqlite3.connect(target) as db:
            assert db.execute('SELECT name,setcode FROM texts JOIN datas USING(id) WHERE id=46986414').fetchone() == ('Dark Magician', 326)
