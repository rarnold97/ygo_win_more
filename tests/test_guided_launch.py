import json
from pathlib import Path

import pytest

from yugioh_tools.duel.practice import Practice


def test_replay_catalog_excludes_demo_and_mismatched_ids(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    root: Path = Path(__file__).resolve().parents[1]
    cache: Path = tmp_path / 'cache'
    lessons: Path = cache / 'lessons'
    lessons.mkdir(parents=True)
    source: Path = root / 'data/guided/guided-lucina-ash.ygolesson'
    document: dict = json.loads(source.read_bytes())
    document['id'] = 'db-123-m1-g1'
    (lessons / 'db-123-m1-g1.ygolesson').write_text(json.dumps(document))
    (lessons / 'db-123-m1-g2.ygolesson').write_text(json.dumps(document))
    (lessons / 'db-demo-m1-g1.ygolesson').write_text(json.dumps(document))
    monkeypatch.setenv('LESSON_REPLAY_CACHE', str(cache))
    rows: list = Practice(root, None).catalog()['lessons']
    assert [row['id'] for row in rows if row.get('kind') == 'replay'] == ['db-123-m1-g1']


def test_guided_cache_refresh_and_removal(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import sqlite3
    import shutil

    root: Path = tmp_path / 'root'
    guided: Path = root / 'data/guided'
    guided.mkdir(parents=True)
    practice: Path = root / 'data/practice'
    practice.mkdir(parents=True)
    source_root: Path = Path(__file__).resolve().parents[1]
    shutil.copy(source_root / 'data/practice/native.json', practice / 'native.json')
    document: dict = json.loads((source_root / 'data/guided/guided-lucina-ash.ygolesson').read_bytes())
    document['id'] = 'guided-test'
    source: Path = guided / 'guided-test.ygolesson'
    source.write_text(json.dumps(document))
    (guided / 'index.json').write_text(json.dumps([{'guideId': 'g', 'comboId': 'c', 'lessonId': 'guided-test'}]))
    cache: Path = tmp_path / 'cache'
    monkeypatch.setenv('LESSON_REPLAY_CACHE', str(cache))
    app: Practice = Practice(root, None)
    assert any(row['id'] == 'guided-test' for row in app.catalog()['lessons'])
    document['revision'] = 2
    source.write_text(json.dumps(document))
    app.catalog()
    with sqlite3.connect(cache / 'index.sqlite3') as db:
        assert db.execute('SELECT data FROM guided_lessons WHERE id = ?', ('guided-test',)).fetchone()[0] == source.read_bytes()
    source.unlink()
    assert not any(row['id'] == 'guided-test' for row in app.catalog()['lessons'])


def test_launch_exact_replay_and_reject_stale(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from yugioh_tools.duel.practice import PracticeError

    import shutil
    source_root: Path = Path(__file__).resolve().parents[1]
    root: Path = tmp_path / 'root'
    (root / 'data/practice').mkdir(parents=True)
    shutil.copy(source_root / 'data/practice/native.json', root / 'data/practice/native.json')
    cache: Path = tmp_path / 'cache'
    lessons: Path = cache / 'lessons'
    lessons.mkdir(parents=True)
    (lessons / 'Art').mkdir()
    player: Path = tmp_path / 'player'
    executable: Path = player / 'MDPro3.app/Contents/MacOS/MDPro3'
    executable.parent.mkdir(parents=True)
    (player / 'Data').mkdir()
    executable.write_text('')
    executable.chmod(0o755)
    document: dict = json.loads((source_root / 'data/guided/guided-lucina-ash.ygolesson').read_bytes())
    document['id'] = 'db-123-m1-g1'
    source: Path = lessons / 'db-123-m1-g1.ygolesson'
    source.write_text(json.dumps(document))
    for node in document['graph']['nodes']:
        for key, value in node['presentation'].items():
            if (key == 'code' or key.startswith('card')) and isinstance(value, int) and value > 0:
                (lessons / 'Art' / f'{value}.jpg').touch()
    for card in document['setup']['player']['main']:
        if card['id'] in document['setup']['player']['opening']:
            (lessons / 'Art' / f"{card['passcode']}.jpg").touch()
    monkeypatch.setenv('LESSON_REPLAY_CACHE', str(cache))
    monkeypatch.setenv('MDPRO3_REPLAY_PLAYER', str(player))
    calls: list[list[str]] = []
    class Process:
        def poll(self) -> None:
            return None
    def spawn(args: list[str], **kwargs: object) -> Process:
        calls.append(args)
        return Process()
    monkeypatch.setattr('yugioh_tools.duel.practice.subprocess.Popen', spawn)
    app: Practice = Practice(root, None)
    unavailable: dict = next(row for row in app.catalog()['lessons'] if row['id'] == document['id'])
    assert not unavailable['ready']
    assert 'compatible player' in unavailable['reason']
    metadata: Path = player / 'MDPro3.app/Contents/Resources/Data/il2cpp_data/Metadata/global-metadata.dat'
    metadata.parent.mkdir(parents=True)
    metadata.write_bytes(b'ordinary MDPro3')
    assert not next(row for row in app.catalog()['lessons'] if row['id'] == document['id'])['ready']
    metadata.write_bytes(b'ReplayLine duelingbook-replay-v1')
    assert next(row for row in app.catalog()['lessons'] if row['id'] == document['id'])['ready']
    with pytest.raises(PracticeError) as wrong:
        app.launch('db-123-m1-g2', 1)
    assert wrong.value.status == 404
    with pytest.raises(PracticeError) as stale:
        app.launch('db-123-m1-g1', 2)
    assert stale.value.status == 409
    import hashlib
    digest: str = hashlib.sha256(source.read_bytes()).hexdigest()
    with pytest.raises(PracticeError):
        app.launch('db-123-m1-g1', 1, '0' * 64)
    original: bytes = source.read_bytes()
    document['title'] = 'Changed without revision'
    source.write_text(json.dumps(document))
    with pytest.raises(PracticeError):
        app.launch('db-123-m1-g1', 1, digest)
    source.write_bytes(original)
    art: Path = next((lessons / 'Art').iterdir())
    shutil.copytree(lessons / 'Art', player / 'Art')
    art.unlink()
    assert next(row for row in app.catalog()['lessons'] if row['id'] == document['id'])['ready']
    from yugioh_tools.duel.guided import inventory
    assert next(data for row, _, data in inventory(root) if row['id'] == document['id']) == player
    app.launch('db-123-m1-g1', 1, digest)
    assert calls[-1][calls[-1].index('--lesson-data') + 1] == str(player)
    app.process = None
    calls.clear()
    shutil.rmtree(player / 'Art')
    unavailable = next(row for row in app.catalog()['lessons'] if row['id'] == document['id'])
    assert not unavailable['ready']
    assert 'artwork' in unavailable['reason'].lower()
    with pytest.raises(PracticeError) as missing_art:
        app.launch('db-123-m1-g1', 1, digest)
    assert missing_art.value.status == 503
    art.touch()
    app.launch('db-123-m1-g1', 1, digest)
    args: list[str] = calls[0]
    staged: Path = Path(args[args.index('--lesson') + 1])
    assert digest in staged.name
    assert staged.read_bytes() == source.read_bytes()
    assert args[args.index('--lesson-data') + 1] == str(lessons)
    with pytest.raises(PracticeError) as busy:
        app.launch('db-123-m1-g1', 1, digest)
    assert busy.value.status == 409
    source.unlink()
    with pytest.raises(PracticeError) as removed:
        app.launch('db-123-m1-g1', 1)
    assert removed.value.status == 404


def test_real_server_indexes_at_startup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.__main__ as host

    roots: list[Path] = []
    monkeypatch.setattr(host, 'inventory', lambda root: roots.append(root))
    server: host.DuelServer = host.DuelServer(('127.0.0.1', 0), tmp_path)
    try:
        assert roots == [server.practice.root]
    finally:
        server.server_close()


def test_verified_practice_catalog_has_manifest_digest(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    root: Path = Path(__file__).resolve().parents[1]
    monkeypatch.setenv('LESSON_REPLAY_CACHE', str(tmp_path / 'cache'))
    manifest: dict = json.loads((root / 'data/practice/native.json').read_bytes())
    rows: list = Practice(root, None).catalog()['lessons']
    for entry in manifest['lessons']:
        row: dict = next(item for item in rows if item['id'] == entry['id'])
        assert row['sha256'] == entry['sha256']


def test_default_player_prefers_compatible_full_deck(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.guided as guided

    full: Path = tmp_path / 'full'
    fallback: Path = tmp_path / 'fallback'
    monkeypatch.delenv('MDPRO3_REPLAY_PLAYER', raising=False)
    monkeypatch.setattr(guided, 'FULL_DECK_PLAYER', full)
    monkeypatch.setattr(guided, 'DUELINGBOOK_PLAYER', fallback)
    assert guided.replay_player() == fallback
    executable: Path = full / 'MDPro3.app/Contents/MacOS/MDPro3'
    executable.parent.mkdir(parents=True)
    executable.touch()
    executable.chmod(0o755)
    (full / 'Data').mkdir()
    metadata: Path = full / 'MDPro3.app/Contents/Resources/Data/il2cpp_data/Metadata/global-metadata.dat'
    metadata.parent.mkdir(parents=True)
    metadata.write_bytes(b'old player')
    assert guided.replay_player() == fallback
    metadata.write_bytes(b'ReplayLine duelingbook-replay-v1')
    assert guided.replay_player() == full
    monkeypatch.setenv('MDPRO3_REPLAY_PLAYER', str(tmp_path / 'custom'))
    assert guided.replay_player() == tmp_path / 'custom'


@pytest.mark.parametrize('damage', ['empty', 'edges', 'opening', 'move', 'absent', 'occupied'])
def test_invalid_replay_line_is_excluded(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, damage: str) -> None:
    root: Path = Path(__file__).resolve().parents[1]
    cache: Path = tmp_path / 'cache'
    lessons: Path = cache / 'lessons'
    lessons.mkdir(parents=True)
    doc: dict = json.loads((root / 'data/guided/guided-lucina-ash.ygolesson').read_bytes())
    doc['id'] = 'db-123-m1-g1'
    if damage == 'empty':
        doc['graph']['nodes'][1]['presentation'] = {}
    elif damage == 'edges':
        doc['graph']['edges'].reverse()
    elif damage == 'opening':
        del doc['graph']['nodes'][0]['presentation']['deck0']
    elif damage == 'move':
        doc['graph']['nodes'][1]['presentation']['piece'] = 175
    elif damage == 'absent':
        doc['graph']['nodes'][1]['presentation']['piece'] = 59
    else:
        doc['graph']['nodes'][2]['presentation'] = {'play': 'Move', 'piece': 1, 'side': 0, 'to': 'monster', 'slot': 2, 'position': 1}
    (lessons / 'db-123-m1-g1.ygolesson').write_text(json.dumps(doc))
    monkeypatch.setenv('LESSON_REPLAY_CACHE', str(cache))
    assert not any(row['id'] == doc['id'] for row in Practice(root, None).catalog()['lessons'])
