from pathlib import Path
import hashlib
import io
import json
import shutil
import sqlite3
import subprocess
import sys
import tarfile

import pytest

ROOT: Path = Path(__file__).resolve().parents[1]


def make_root(tmp_path: Path) -> Path:
    scripts: Path = tmp_path / "scripts"
    scripts.mkdir()
    shutil.copy2(ROOT / "scripts/setup_duel.py", scripts / "setup_duel.py")
    native: Path = tmp_path / "native/duel"
    native.mkdir(parents=True)
    shutil.copy2(ROOT / "native/duel/worker.cpp", native / "worker.cpp")
    data: Path = tmp_path / "data"
    data.mkdir()
    (data / "sources.json").write_text(json.dumps([{"id": "omega", "path": str(tmp_path / "default-missing.db")}]))
    return tmp_path


def make_database(path: Path) -> None:
    connection: sqlite3.Connection = sqlite3.connect(path)
    with connection:
        connection.execute("CREATE TABLE datas (id INTEGER, ot INTEGER, alias INTEGER, setcode BLOB, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)")
        connection.execute("CREATE TABLE texts (id INTEGER, name TEXT, [desc] TEXT)")
        connection.execute("INSERT INTO datas (id) VALUES (13597785)")
    connection.close()


def complete_omega_database(root: Path, database: Path) -> None:
    from yugioh_tools.duel.core import Setup, load_setups

    data: Path = root / 'data/duel'
    data.mkdir(exist_ok=True)
    shutil.copy2(ROOT / 'data/duel/setup.json', data / 'setup.json')
    setups: dict[str, Setup] = load_setups(data / 'setup.json')
    ids: set[int] = set().union(*(setup.required_ids() for setup in setups.values()))
    with sqlite3.connect(database) as connection:
        connection.execute('DELETE FROM datas')
        for code in ids:
            connection.execute('INSERT INTO datas VALUES (?,?,?,?,?,?,?,?,?,?)', (code, 1, 0, b'', 1, 0, 0, 1, 1, 1))
            connection.execute('INSERT INTO texts VALUES (?,?,?)', (code, 'name', 'description'))


def test_provider_required_ids_include_both_players_and_auxiliary() -> None:
    from yugioh_tools.duel.core import Setup, load_setups

    setup: Setup = load_setups(ROOT / 'data/duel/setup.json')['lucina-medius']
    expected: set[int] = set(setup.auxiliary_ids)
    for player in (setup.player, setup.opponent):
        expected.update(player.opening_hand + player.main_deck_after_opening + player.extra_deck)
    assert setup.required_ids() == expected


def test_provider_rows_release_and_conflicts(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import CardSource, read_cards

    main: Path = tmp_path / 'main.cdb'
    release: Path = tmp_path / 'release.cdb'
    for database in (main, release):
        with sqlite3.connect(database) as connection:
            connection.execute('CREATE TABLE datas (id INTEGER, alias INTEGER, setcode INTEGER, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
            connection.execute('CREATE TABLE texts (id INTEGER, name TEXT, [desc] TEXT)')
    with sqlite3.connect(release) as connection:
        connection.execute('INSERT INTO datas VALUES (?,?,?,?,?,?,?,?,?)', (7, 0, 0x8000000200000001 - (1 << 64), 1, 100, 200, 4, 1, 2))
        connection.execute('INSERT INTO texts VALUES (?,?,?)', (7, 'Release card', 'Description'))
    source: CardSource = CardSource('ignis', (main, release))
    cards = read_cards(source, {7})
    assert cards[7][0].setcodes == (1, 2, 0x8000)
    assert cards[7][1:] == ('Release card', 'Description')
    with sqlite3.connect(main) as connection:
        connection.execute('INSERT INTO texts VALUES (?,?,?)', (7, 'Release card', 'Description'))
    with pytest.raises(ValueError):
        read_cards(source, {7})
    with sqlite3.connect(main) as connection:
        connection.execute('INSERT INTO datas VALUES (?,?,?,?,?,?,?,?,?)', (7, 0, 0x8000000200000001 - (1 << 64), 1, 100, 200, 4, 1, 2))
    assert read_cards(source, {7}) == cards
    with sqlite3.connect(main) as connection:
        connection.execute('UPDATE texts SET name = ? WHERE id = 7', ('Conflict',))
    with pytest.raises(ValueError):
        read_cards(source, {7})


def test_provider_stamp_captures_ignis_duel_source(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import Duel, load_setups, source_stamp

    root: Path = make_root(tmp_path)
    for name in ('main.cdb', 'release.cdb'):
        (root / name).write_bytes(b'database')
    selector: Path = root / '.cache/duel-provider.json'
    selector.parent.mkdir()
    selector.write_text(json.dumps({'provider': 'ignis', 'main': 'main.cdb', 'release': 'release.cdb'}))
    stamp = source_stamp(root)
    duel: Duel = Duel(load_setups(ROOT / 'data/duel/setup.json')['lucina-medius'], stamp)
    assert duel.transport.source == stamp.source
    assert duel.transport.database == root / 'main.cdb'


def test_provider_transport_uses_release_rows_without_omega_translation(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.core as core

    root: Path = make_root(tmp_path)
    setup: core.Setup = core.load_setups(ROOT / 'data/duel/setup.json')['lucina-medius']
    main: Path = root / 'main.cdb'
    release: Path = root / 'release.cdb'
    for database in (main, release):
        with sqlite3.connect(database) as connection:
            connection.execute('CREATE TABLE datas (id INTEGER, alias INTEGER, setcode INTEGER, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
            connection.execute('CREATE TABLE texts (id INTEGER, name TEXT, [desc] TEXT)')
    with sqlite3.connect(release) as connection:
        for code in setup.required_ids():
            connection.execute('INSERT INTO datas VALUES (?,?,?,?,?,?,?,?,?)', (code, 0, 472, 1, 0, 0, 1, 1, 1))
            connection.execute('INSERT INTO texts VALUES (?,?,?)', (code, 'name', 'description'))
    selector: Path = root / '.cache/duel-provider.json'
    selector.parent.mkdir()
    selector.write_text(json.dumps({'provider': 'ignis', 'main': str(main), 'release': str(release)}))
    worker: Path = root / 'bundle/bin/worker'
    worker.parent.mkdir(parents=True)
    worker.write_text(f'#!{sys.executable}\nimport json,sys\nheader=json.loads(sys.stdin.readline())\ncard=json.loads(sys.stdin.readline())\nprint(json.dumps({{"status":1,"message":bytes(str(card[-1]), "ascii").hex()}}),flush=True)\n')
    worker.chmod(0o755)
    monkeypatch.setattr(core, '__file__', str(root / 'src/yugioh_tools/duel/core.py'))
    source: core.CardSource = core.resolve_source(root)
    with core.DuelTransport(setup, source) as transport:
        assert transport._start_verified_bundle(root / 'bundle') == (1, b'472')
        wal: Path = root / 'release.cdb-wal'
        wal.write_bytes(b'changed')
        with pytest.raises(core.SourceChanged):
            transport.respond(b'x')
        assert transport.process is None
        wal.unlink()
    original_stamp: core.SourceStamp = core.source_stamp(root)
    wal.write_bytes(b'changed before smoke')
    with core.DuelTransport(setup, source, original_stamp) as transport:
        with pytest.raises(core.SourceChanged):
            transport._start_verified_bundle(root / 'bundle')
        assert transport.process is None
    wal.unlink()
    read = core.read_cards

    def change_selector(selected: core.CardSource, ids: set[int]) -> dict[int, tuple[core.GameplayCard, str, str]]:
        result: dict[int, tuple[core.GameplayCard, str, str]] = read(selected, ids)
        selector.write_text(json.dumps({'provider': 'omega'}))
        return result

    monkeypatch.setattr(core, 'read_cards', change_selector)
    with core.DuelTransport(setup, source) as transport:
        with pytest.raises(core.SourceChanged):
            transport._start_verified_bundle(root / 'bundle')
        assert transport.process is None
    with core.DuelTransport(setup, source) as transport:
        with pytest.raises(core.SourceError):
            transport._start_verified_bundle(root / 'bundle')
    selector.write_text(json.dumps({'provider': 'ignis', 'main': str(main), 'release': str(release)}))
    release.unlink()
    with core.DuelTransport(setup, source) as transport:
        with pytest.raises(core.SourceError) as error:
            transport._start_verified_bundle(root / 'bundle')
        assert error.value.code == 'missing'


def test_provider_setup_checks_selected_required_cards(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import importlib.util
    from types import ModuleType
    from yugioh_tools.duel.core import CardSource, Setup, load_setups

    root: Path = make_root(tmp_path)
    data: Path = root / 'data/duel'
    data.mkdir()
    shutil.copy2(ROOT / 'data/duel/setup.json', data / 'setup.json')
    setups: dict[str, Setup] = load_setups(data / 'setup.json')
    ids: set[int] = set().union(*(setup.required_ids() for setup in setups.values()))
    main: Path = root / 'main.cdb'
    release: Path = root / 'release.cdb'
    for database in (main, release):
        with sqlite3.connect(database) as connection:
            connection.execute('CREATE TABLE datas (id INTEGER, alias INTEGER, setcode INTEGER, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
            connection.execute('CREATE TABLE texts (id INTEGER, name TEXT, [desc] TEXT)')
    with sqlite3.connect(release) as connection:
        for code in ids:
            connection.execute('INSERT INTO datas VALUES (?,?,?,?,?,?,?,?,?)', (code, 0, 0, 1, 0, 0, 1, 1, 1))
            connection.execute('INSERT INTO texts VALUES (?,?,?)', (code, 'name', 'description'))
    selector: Path = root / '.cache/duel-provider.json'
    selector.parent.mkdir()
    selector.write_text(json.dumps({'provider': 'ignis', 'main': str(main), 'release': str(release)}))
    spec = importlib.util.spec_from_file_location('setup_duel_provider_test', root / 'scripts/setup_duel.py')
    assert spec is not None and spec.loader is not None
    module: ModuleType = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, 'ROOT', root)
    assert module.database_check() == CardSource('ignis', (main, release))
    with sqlite3.connect(release) as connection:
        connection.execute('DELETE FROM texts WHERE id = ?', (min(ids),))
    with pytest.raises(ValueError):
        module.database_check()


def test_provider_duel_rechecks_drift_even_for_invalid_choice(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.core as core

    root: Path = make_root(tmp_path)
    database: Path = root / 'cards.db'
    database.write_bytes(b'original')
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    monkeypatch.setattr(core, '__file__', str(root / 'src/yugioh_tools/duel/core.py'))
    stamp: core.SourceStamp = core.source_stamp(root)
    duel: core.Duel = core.Duel(core.load_setups(ROOT / 'data/duel/setup.json')['lucina-medius'], stamp)
    (root / 'cards.db-wal').write_bytes(b'changed')
    with pytest.raises(core.SourceChanged):
        duel.submit(core.Choice(prompt_id='invalid', picks=('bad',), options=()))
    assert duel.transport.process is None


@pytest.mark.parametrize('encoding', ['UTF-16le', 'UTF-16be'])
def test_provider_reads_non_ascii_utf16_text(tmp_path: Path, encoding: str) -> None:
    from yugioh_tools.duel.core import CardSource, read_cards

    database: Path = tmp_path / 'cards.cdb'
    with sqlite3.connect(database) as connection:
        connection.execute(f"PRAGMA encoding='{encoding}'")
        connection.execute('CREATE TABLE datas (id INTEGER, alias INTEGER, setcode INTEGER, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
        connection.execute('CREATE TABLE texts (id INTEGER, name TEXT, [desc] TEXT)')
        connection.execute('INSERT INTO datas VALUES (7, 0, 0, 1, 0, 0, 1, 1, 1)')
        connection.execute('INSERT INTO texts VALUES (?, ?, ?)', (7, '青眼の白龍', 'Étoile 🐉'))
    assert read_cards(CardSource('ignis', (database,)), {7})[7][1:] == ('青眼の白龍', 'Étoile 🐉')


def test_provider_invalid_utf8_is_a_card_error(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import CardSource, read_cards

    database: Path = tmp_path / 'cards.cdb'
    with sqlite3.connect(database) as connection:
        connection.execute('CREATE TABLE datas (id INTEGER, alias INTEGER, setcode INTEGER, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
        connection.execute('CREATE TABLE texts (id INTEGER, name TEXT, [desc] TEXT)')
        connection.execute('INSERT INTO datas VALUES (7, 0, 0, 1, 0, 0, 1, 1, 1)')
        connection.execute("INSERT INTO texts VALUES (7, CAST(x'ff' AS TEXT), 'description')")
    with pytest.raises(ValueError, match='7'):
        read_cards(CardSource('ignis', (database,)), {7})


@pytest.mark.parametrize('change', ['wal', 'replacement'])
def test_provider_setup_rechecks_drift_on_first_read_failure(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, change: str) -> None:
    import importlib.util
    from types import ModuleType, SimpleNamespace
    from yugioh_tools.duel.core import SourceChanged

    root: Path = make_root(tmp_path)
    database: Path = root / 'cards.db'
    database.write_bytes(b'original')
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    bundle: Path = root / 'bundle'
    for name in ('scripts/constant.lua', 'scripts/utility.lua', 'scripts/official/c13597785.lua', 'bin/worker'):
        path: Path = bundle / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b'content')
    files: dict[str, str] = {name: 'hash' for name in ('scripts/constant.lua', 'scripts/utility.lua', 'scripts/official/c13597785.lua', 'bin/worker')}
    (bundle / 'manifest.json').write_text(json.dumps({'lock_sha256': 'hash', 'worker_source_sha256': 'hash', 'architecture': 'arm64', 'files': files}))
    spec = importlib.util.spec_from_file_location('setup_drift_test', root / 'scripts/setup_duel.py')
    assert spec is not None and spec.loader is not None
    module: ModuleType = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, 'ROOT', root)
    monkeypatch.setattr(module, 'digest', lambda path: 'hash')
    monkeypatch.setattr(module.platform, 'machine', lambda: 'arm64')
    monkeypatch.setattr(module.subprocess, 'run', lambda *args, **kwargs: SimpleNamespace(returncode=0, stdout='arm64'))
    def mutate() -> None:
        if change == 'wal':
            (root / 'cards.db-wal').write_bytes(b'changed')
        else:
            replacement: Path = root / 'replacement.db'
            replacement.write_bytes(b'replaced')
            replacement.replace(database)

    def changed_read(source: object = None) -> object:
        assert source is not None and source.files == (database,)
        mutate()
        raise ValueError('bad card')
    monkeypatch.setattr(module, 'database_check', changed_read)
    with pytest.raises(SourceChanged):
        module.check(bundle, {'sources': {}})
    (root / 'cards.db-wal').unlink(missing_ok=True)
    import yugioh_tools.duel.core as core
    data: Path = root / 'data/duel'
    data.mkdir()
    shutil.copy2(ROOT / 'data/duel/setup.json', data / 'setup.json')
    cache: Path = root / '.cache'
    cache.mkdir(exist_ok=True)
    monkeypatch.setattr(module, 'CACHE', cache)
    monkeypatch.setattr(module, 'self_test', lambda worker, cwd: None)
    def checked_source(source: core.CardSource | None = None) -> core.CardSource:
        assert source == core.CardSource('omega', (database,))
        return source
    monkeypatch.setattr(module, 'database_check', checked_source)
    calls: list[int] = []

    class FakeTransport:
        def __init__(self, setup: core.Setup, source: core.CardSource, expected: core.SourceStamp | None = None) -> None:
            assert expected == core.source_stamp(root)
            assert source == expected.source
        def __enter__(self) -> 'FakeTransport':
            return self
        def __exit__(self, *args: object) -> None:
            pass
        def _start_verified_bundle(self, path: Path) -> tuple[int, bytes]:
            calls.append(1)
            mutate()
            return (1, b'fixture')

    class FakeDuel:
        def __init__(self, setup: core.Setup, stamp: core.SourceStamp) -> None:
            pass
        def _frame(self, status: int, message: bytes) -> object:
            return SimpleNamespace(prompt='decision')

    monkeypatch.setattr(core, 'DuelTransport', FakeTransport)
    monkeypatch.setattr(core, 'Duel', FakeDuel)
    with pytest.raises(SourceChanged):
        module.check(bundle, {'sources': {}})
    assert len(calls) == 1


def test_provider_rows_reject_missing_schema_as_incompatible(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import CardSource, SourceError, read_cards

    database: Path = tmp_path / 'empty.cdb'
    with sqlite3.connect(database):
        pass
    with pytest.raises(SourceError) as error:
        read_cards(CardSource('ignis', (database,)), {7})
    assert error.value.code == 'incompatible'


def test_provider_stamp_tracks_release_wal(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import SourceStamp, source_stamp

    root: Path = make_root(tmp_path)
    main: Path = root / 'main.cdb'
    release: Path = root / 'release.cdb'
    main.write_bytes(b'main')
    release.write_bytes(b'release')
    selector: Path = root / '.cache/duel-provider.json'
    selector.parent.mkdir()
    selector.write_text(json.dumps({'provider': 'ignis', 'main': 'main.cdb', 'release': 'release.cdb'}))
    before: SourceStamp = source_stamp(root)
    assert before.source.provider == 'ignis'
    wal: Path = root / 'release.cdb-wal'
    wal.write_bytes(b'wal')
    assert source_stamp(root) != before
    wal.unlink()
    assert source_stamp(root) == before
    release.unlink()
    with pytest.raises(FileNotFoundError):
        source_stamp(root)


def test_provider_selector_duplicate_and_known_path_failure(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from yugioh_tools.duel.core import SourceError, resolve_source

    root: Path = make_root(tmp_path)
    selector: Path = root / '.cache/duel-provider.json'
    selector.parent.mkdir()
    selector.write_text('{"provider":"ignis","main":"a","release":"b","provider":"omega"}')
    with pytest.raises(SourceError) as duplicate:
        resolve_source(root)
    assert duplicate.value.code == 'incompatible'
    assert duplicate.value.provider is None
    selector.write_text(json.dumps({'provider': 'ignis', 'main': 'loop/card.cdb', 'release': 'b'}))
    def fail_resolve(self: Path, *args: object, **kwargs: object) -> Path:
        raise OSError('resolution failed')
    monkeypatch.setattr(Path, 'resolve', fail_resolve)
    with pytest.raises(SourceError) as bad_path:
        resolve_source(root)
    assert bad_path.value.code == 'incompatible'
    assert bad_path.value.provider == 'Ignis'


def test_provider_selection_rejects_web_dist_database(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import SourceError, resolve_source

    root: Path = make_root(tmp_path)
    public: Path = root / 'web/dist/unusual.asset'
    public.parent.mkdir(parents=True)
    public.write_bytes(b'database')
    selector: Path = root / '.cache/duel-provider.json'
    selector.parent.mkdir()
    selector.write_text(json.dumps({'provider': 'ignis', 'main': str(public), 'release': 'release.cdb'}))
    with pytest.raises(SourceError) as error:
        resolve_source(root)
    assert error.value.code == 'incompatible'
    selector.write_text(json.dumps({'provider': 'omega'}))
    (root / 'config.json').write_text(json.dumps({'database': str(public)}))
    with pytest.raises(SourceError) as error:
        resolve_source(root)
    assert error.value.code == 'incompatible'


def test_provider_selection(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import CardSource, SourceError, resolve_source

    root: Path = make_root(tmp_path)
    database: Path = root / 'omega.db'
    (root / 'config.local.json').write_text(json.dumps({'database': str(database)}))
    assert resolve_source(root).provider == 'omega'
    selector: Path = root / '.cache/duel-provider.json'
    selector.parent.mkdir()
    selector.write_text(json.dumps({'provider': 'omega'}))
    assert resolve_source(root).files == (database.resolve(),)
    selector.write_text(json.dumps({'provider': 'ignis', 'main': 'main.cdb', 'release': 'release.cdb'}))
    source: CardSource = resolve_source(root)
    assert source.provider == 'ignis'
    assert source.files == ((root / 'main.cdb').resolve(), (root / 'release.cdb').resolve())
    for invalid in ('{', '{"provider":"other"}', '{"provider":"omega","extra":1}',
                    '{"provider":"ignis","main":" ","release":"release.cdb"}',
                    '{"provider":"ignis","main":"main.cdb"}',
                    '{"provider":"ignis","main":"main.cdb","release":"./main.cdb"}'):
        selector.write_text(invalid)
        with pytest.raises(SourceError) as error:
            resolve_source(root)
        assert error.value.code == 'incompatible'


def test_provider_selection_checks_both_databases(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import CardSource, SourceError, check_source

    main: Path = tmp_path / 'main.cdb'
    release: Path = tmp_path / 'release.cdb'
    source: CardSource = CardSource('ignis', (main, release))
    make_database(main)
    with sqlite3.connect(main) as connection:
        connection.execute('DROP TABLE datas')
        connection.execute('CREATE TABLE datas (id INTEGER, alias INTEGER, setcode INTEGER, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
    with pytest.raises(SourceError) as error:
        check_source(source)
    assert error.value.code == 'missing'
    assert not release.exists()
    make_database(release)
    with pytest.raises(SourceError) as error:
        check_source(source)
    assert error.value.code == 'incompatible'
    with sqlite3.connect(release) as connection:
        connection.execute('DROP TABLE datas')
        connection.execute('CREATE TABLE datas (id INTEGER, alias INTEGER, setcode INTEGER, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
    check_source(source)
    release.write_bytes(b'not a database')
    with pytest.raises(SourceError) as error:
        check_source(source)
    assert error.value.code == 'unreadable'


def run_setup(root: Path, action: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, str(root / "scripts/setup_duel.py"), action], cwd=root, capture_output=True, text=True, timeout=30)


def test_transport_closes_worker_after_invalid_response() -> None:
    import tempfile
    from yugioh_tools.duel.core import CoreError, DuelTransport, load_setups

    setup = load_setups(ROOT / "data/duel/setup.json")["lucina-medius"]
    transport: DuelTransport = DuelTransport(setup, Path("unused"))
    transport.temporary = tempfile.TemporaryDirectory(prefix="duel-test-")
    directory: Path = Path(transport.temporary.name)
    transport.diagnostics = tempfile.TemporaryFile()
    process: subprocess.Popen[bytes] = subprocess.Popen(
        [sys.executable, "-c", "import sys,time; sys.stdin.readline(); print('invalid', flush=True); time.sleep(60)"],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=transport.diagnostics,
    )
    transport.process = process
    try:
        with pytest.raises(CoreError, match="invalid worker response"):
            transport.respond(b"x")
        assert transport.process is None
        assert process.poll() is not None
        assert process.stdin is not None and process.stdin.closed
        assert process.stdout is not None and process.stdout.closed
        assert not directory.exists()
    finally:
        transport.close()


def test_effect_yes_no_binds_location_and_rejects_forgery() -> None:
    import struct
    from yugioh_tools.duel.core import Duel, InvalidChoice, load_setups

    duel: Duel = Duel(load_setups(ROOT / 'data/duel/setup.json')['lucina-medius'])
    event: bytes = struct.pack('<BBIBBIIQ', 12, 0, 12375297, 0, 16, 3, 1, 221)
    frame = duel._frame(1, struct.pack('<I', len(event)) + event)
    assert frame.prompt is not None
    yes = frame.prompt.options[0]
    assert (yes.controller, yes.location, yes.sequence, yes.position) == (0, 16, 3, 1)
    choice = duel.confirm(frame.prompt.id, ('yes',))
    forged = choice.model_copy(update={'options': (yes.model_copy(update={'sequence': 4}),)})
    with pytest.raises(InvalidChoice, match='semantics'):
        duel.submit(forged)
    assert duel.confirm(frame.prompt.id, ('yes',)) == choice


def test_position_change_updates_matching_instance() -> None:
    import struct
    from yugioh_tools.duel.core import BoardCard, Duel, load_setups

    duel: Duel = Duel(load_setups(ROOT / 'data/duel/setup.json')['lucina-medius'])
    duel.board = [BoardCard(instance_id='lucina', card_id=13597785, controller=0, location=4, sequence=2, position=1)]
    event: bytes = struct.pack('<BIBBBBB', 53, 13597785, 0, 4, 2, 1, 4)
    frame = duel._frame(0, struct.pack('<I', len(event)) + event)
    assert frame.board[0].position == 4
    assert frame.board[0].instance_id == 'lucina'
    assert frame.events[0].previous.position == 1 and frame.events[0].current.position == 4


@pytest.mark.parametrize('reply', [b'[]\n', b'{"status":true,"message":""}\n', b'{"status":1,"message":"0"}\n', b'{"status":1'])
def test_transport_rejects_malformed_worker_reply(reply: bytes) -> None:
    import tempfile
    from yugioh_tools.duel.core import CoreError, DuelTransport, load_setups

    setup = load_setups(ROOT / 'data/duel/setup.json')['lucina-medius']
    transport: DuelTransport = DuelTransport(setup, Path('unused'))
    transport.diagnostics = tempfile.TemporaryFile()
    process: subprocess.Popen[bytes] = subprocess.Popen([sys.executable, '-c', 'import sys; sys.stdout.buffer.write(bytes.fromhex(sys.argv[1])); sys.stdout.flush()', reply.hex()], stdout=subprocess.PIPE, stderr=transport.diagnostics)
    transport.process = process
    try:
        with pytest.raises(CoreError):
            transport._read_response()
    finally:
        transport.close()


def test_gameplay_fields_decode_packed_values_read_only(tmp_path: Path) -> None:
    from yugioh_tools.duel import load_gameplay_cards

    database: Path = tmp_path / "cards.db"
    make_database(database)
    connection: sqlite3.Connection = sqlite3.connect(database)
    with connection:
        connection.execute("UPDATE datas SET alias=?, setcode=?, type=?, atk=?, def=?, level=?, race=?, attribute=? WHERE id=?", (42, bytes.fromhex("d801ce01"), 0x4000001, 2500, 130, 0x03040002, 4, 32, 13597785))
    connection.close()
    before: bytes = database.read_bytes()
    card = load_gameplay_cards(database, {13597785})[13597785]
    assert (card.code, card.alias, card.setcodes) == (13597785, 42, (0x1d8, 0x1ce))
    assert (card.level, card.lscale, card.rscale) == (2, 3, 4)
    assert (card.attack, card.defense, card.link_marker, card.race, card.attribute) == (2500, 0, 130, 4, 32)
    assert database.read_bytes() == before


def test_gameplay_fields_reject_unknown_and_malformed_setcodes(tmp_path: Path) -> None:
    from yugioh_tools.duel import load_gameplay_cards

    database: Path = tmp_path / "cards.db"
    make_database(database)
    with pytest.raises(ValueError, match="999"):
        load_gameplay_cards(database, {999})
    connection: sqlite3.Connection = sqlite3.connect(database)
    with connection:
        connection.execute("UPDATE datas SET alias=0, setcode=?, type=1, atk=0, def=0, level=1, race=1, attribute=1 WHERE id=13597785", (b"\x01",))
    connection.close()
    with pytest.raises(ValueError, match="setcode"):
        load_gameplay_cards(database, {13597785})


def test_check_missing_bundle_is_isolated_and_actionable(tmp_path: Path) -> None:
    root: Path = make_root(tmp_path)
    shutil.copy2(ROOT / "native/duel/lock.json", root / "native/duel/lock.json")
    result: subprocess.CompletedProcess[str] = run_setup(root, "--check")
    assert result.returncode != 0
    assert "missing" in result.stderr.lower() and "--fetch" in result.stderr


def test_fetch_rejects_corrupt_archive(tmp_path: Path) -> None:
    root: Path = make_root(tmp_path)
    database: Path = root / "cards.db"
    make_database(database)
    complete_omega_database(root, database)
    (root / "config.json").write_text(json.dumps({"database": str(database)}))
    shutil.copy2(ROOT / "native/duel/lock.json", root / "native/duel/lock.json")
    staging: Path = root / ".cache/duel/staging"
    staging.mkdir(parents=True)
    (staging / "ocgcore.tar.gz").write_bytes(b"corrupt")
    result: subprocess.CompletedProcess[str] = run_setup(root, "--fetch")
    assert result.returncode != 0
    assert "invalid ocgcore archive digest" in result.stderr
    assert not (root / ".cache/duel/current").exists()


@pytest.mark.parametrize("kind", ["traversal", "symlink", "hardlink"])
def test_fetch_rejects_unsafe_archive_entries(tmp_path: Path, kind: str) -> None:
    root: Path = make_root(tmp_path)
    database: Path = root / "cards.db"
    make_database(database)
    complete_omega_database(root, database)
    (root / "config.json").write_text(json.dumps({"database": str(database)}))
    staging: Path = root / ".cache/duel/staging"
    staging.mkdir(parents=True)
    archive: Path = staging / "ocgcore.tar.gz"
    with tarfile.open(archive, "w:gz") as tar:
        entry: tarfile.TarInfo = tarfile.TarInfo("../escaped" if kind == "traversal" else "link")
        if kind == "traversal":
            entry.size = 1
            tar.addfile(entry, io.BytesIO(b"x"))
        else:
            entry.type = tarfile.SYMTYPE if kind == "symlink" else tarfile.LNKTYPE
            entry.linkname = "../escaped"
            tar.addfile(entry)
    lock: dict = {"sources": {"ocgcore": {"sha256": hashlib.sha256(archive.read_bytes()).hexdigest()}}}
    (root / "native/duel/lock.json").write_text(json.dumps(lock))
    result: subprocess.CompletedProcess[str] = run_setup(root, "--fetch")
    assert result.returncode != 0
    assert "unsafe archive entry" in result.stderr
    assert not (root / "escaped").exists()


@pytest.mark.parametrize("state", ["missing", "incompatible"])
def test_database_override_rejects_invalid_database(tmp_path: Path, state: str) -> None:
    root: Path = make_root(tmp_path)
    database: Path = root / "override.db"
    if state == "incompatible":
        sqlite3.connect(database).close()
    (root / "config.json").write_text(json.dumps({"database": str(database)}))
    shutil.copy2(ROOT / "native/duel/lock.json", root / "native/duel/lock.json")
    result: subprocess.CompletedProcess[str] = run_setup(root, "--fetch")
    assert result.returncode != 0
    assert ("Omega database missing" if state == "missing" else "Omega database schema missing") in result.stderr
    assert "default-missing.db" not in result.stderr


def test_self_test_rejects_wrong_worker_result(tmp_path: Path) -> None:
    import importlib.util
    spec = importlib.util.spec_from_file_location("duel_setup", ROOT / "scripts/setup_duel.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    worker: Path = tmp_path / "worker"
    worker.write_text("#!/bin/sh\necho broken\n")
    worker.chmod(0o700)
    with pytest.raises(RuntimeError, match="worker self-test failed"):
        module.self_test(worker, tmp_path)


def test_check_rejects_missing_required_script(tmp_path: Path) -> None:
    root: Path = make_root(tmp_path)
    lock: dict = {"sources": {}}
    lock_path: Path = root / "native/duel/lock.json"
    lock_path.write_text(json.dumps(lock))
    bundle: Path = root / ".cache/duel/bundles/test"
    (bundle / "scripts").mkdir(parents=True)
    (bundle / "bin").mkdir()
    (bundle / "scripts/constant.lua").write_text("constant")
    (bundle / "scripts/utility.lua").write_text("utility")
    (bundle / "bin/worker").write_text("not run")
    files: dict[str, str] = {p.relative_to(bundle).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in (bundle / "scripts").rglob("*") if p.is_file()}
    files["bin/worker"] = hashlib.sha256((bundle / "bin/worker").read_bytes()).hexdigest()
    manifest: dict = {"lock_sha256": hashlib.sha256(lock_path.read_bytes()).hexdigest(), "worker_source_sha256": hashlib.sha256((root / "native/duel/worker.cpp").read_bytes()).hexdigest(), "architecture": "arm64", "files": files}
    (bundle / "manifest.json").write_text(json.dumps(manifest))
    (root / ".cache/duel/current").symlink_to("bundles/test")
    result: subprocess.CompletedProcess[str] = run_setup(root, "--check")
    assert result.returncode != 0
    assert "missing script official/c13597785.lua" in result.stderr


def test_local_config_takes_precedence_and_database_is_not_modified(tmp_path: Path) -> None:
    root: Path = make_root(tmp_path)
    database: Path = root / "valid.db"
    make_database(database)
    complete_omega_database(root, database)
    before: bytes = database.read_bytes()
    (root / "config.local.json").write_text(json.dumps({"database": str(database)}))
    (root / "config.json").write_text(json.dumps({"database": str(root / "wrong.db")}))
    shutil.copy2(ROOT / "native/duel/lock.json", root / "native/duel/lock.json")
    staging: Path = root / ".cache/duel/staging"
    staging.mkdir(parents=True)
    (staging / "ocgcore.tar.gz").write_bytes(b"corrupt")
    result: subprocess.CompletedProcess[str] = run_setup(root, "--fetch")
    assert "invalid ocgcore archive digest" in result.stderr
    assert database.read_bytes() == before




def test_live_resolution_and_probe(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import SourceError, check_database, resolve_database

    root: Path = make_root(tmp_path)
    database: Path = root / 'cards.db'
    make_database(database)
    (root / 'config.json').write_text(json.dumps({'database': 'cards.db'}))
    assert resolve_database(root) == database
    before: bytes = database.read_bytes()
    assert check_database(root) == database
    assert database.read_bytes() == before
    (root / 'config.local.json').write_text(json.dumps({'database': 'absent.db'}))
    with pytest.raises(SourceError) as missing:
        check_database(root)
    assert missing.value.code == 'missing'
    assert not (root / 'absent.db').exists()
    (root / 'config.local.json').unlink()
    database.write_bytes(b'opaque')
    with pytest.raises(SourceError) as opaque:
        check_database(root)
    assert opaque.value.code == 'unreadable'


def test_live_probe_lock_recovers_and_invalid_schema(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import SourceError, check_database

    root: Path = make_root(tmp_path)
    database: Path = root / 'cards.db'
    make_database(database)
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    connection: sqlite3.Connection = sqlite3.connect(database)
    try:
        connection.execute('BEGIN EXCLUSIVE')
        with pytest.raises(SourceError) as locked:
            check_database(root)
        assert locked.value.code == 'busy'
    finally:
        connection.rollback()
        connection.close()
    assert check_database(root) == database
    connection = sqlite3.connect(database)
    with connection:
        connection.execute('DROP TABLE texts')
    connection.close()
    with pytest.raises(SourceError) as invalid:
        check_database(root)
    assert invalid.value.code == 'incompatible'


def test_live_setup_uses_source_classification(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import importlib.machinery
    import importlib.util
    from types import ModuleType
    from yugioh_tools.duel.core import SourceError

    root: Path = make_root(tmp_path)
    database: Path = root / 'cards.db'
    database.write_bytes(b'opaque')
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    spec: importlib.machinery.ModuleSpec | None = importlib.util.spec_from_file_location('setup_duel_test', root / 'scripts/setup_duel.py')
    assert spec is not None and spec.loader is not None
    module: ModuleType = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, 'ROOT', root)
    with pytest.raises(SourceError) as caught:
        module.database_check()
    assert caught.value.code == 'unreadable'


def test_live_gameplay_rejects_non_integer_values(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import load_gameplay_cards

    database: Path = tmp_path / 'cards.db'
    make_database(database)
    connection: sqlite3.Connection = sqlite3.connect(database)
    with connection:
        connection.execute("UPDATE datas SET alias=0, setcode=x'', type='wrong', atk=0, def=0, level=0, race=0, attribute=0 WHERE id=13597785")
    connection.close()
    with pytest.raises(ValueError, match='numeric'):
        load_gameplay_cards(database, {13597785})


def test_live_stamp_detects_same_size_replacement(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import SourceStamp, source_stamp

    root: Path = make_root(tmp_path)
    database: Path = root / 'cards.db'
    database.write_bytes(b'abcd')
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    before: SourceStamp = source_stamp(root)
    replacement: Path = root / 'replacement.db'
    replacement.write_bytes(b'efgh')
    replacement.replace(database)
    assert source_stamp(root) != before


def test_transport_verification_ignores_invalid_sibling_setup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.core as core

    source: Path = ROOT / '.cache/duel/current'
    if not source.is_symlink():
        pytest.skip('verified local duel bundle unavailable')
    root: Path = make_root(tmp_path)
    shutil.copy2(ROOT / 'native/duel/lock.json', root / 'native/duel/lock.json')
    data: Path = root / 'data/duel'
    data.mkdir()
    raw: dict = json.loads((ROOT / 'data/duel/setup.json').read_text())
    setup: core.Setup = core.load_setups(ROOT / 'data/duel/setup.json')['lucina-ash']
    raw['setups']['lucina-droll']['player']['opening_hand'] = []
    (data / 'setup.json').write_text(json.dumps(raw))
    database: Path = root / 'cards.db'
    make_database(database)
    connection: sqlite3.Connection = sqlite3.connect(database)
    with connection:
        connection.execute('DELETE FROM datas WHERE id=13597785')
    connection.close()
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    bundle: Path = root / '.cache/duel/bundles/test'
    shutil.copytree(source.resolve(), bundle)
    (root / '.cache/duel/current').symlink_to('bundles/test')
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    monkeypatch.setattr(core, '__file__', str(root / 'src/yugioh_tools/duel/core.py'))
    monkeypatch.setattr(core, 'read_cards', lambda source, ids: {})
    monkeypatch.setattr(core.DuelTransport, '_read_response', lambda self: (1, b'fixture'))
    transport: core.DuelTransport = core.DuelTransport(setup, database)
    try:
        assert transport.start() == (1, b'fixture')
    finally:
        transport.close()
    script: Path = bundle / 'scripts/constant.lua'
    original: bytes = script.read_bytes()
    script.write_bytes(original + b'\n-- changed')
    try:
        with pytest.raises(core.CoreError, match='bundle files missing or changed'):
            core.DuelTransport(setup, database).start()
    finally:
        script.write_bytes(original)
    result: subprocess.CompletedProcess[str] = run_setup(root, '--check')
    assert result.returncode != 0
    assert 'player.opening_hand' in result.stderr
    shutil.copy2(ROOT / 'data/duel/setup.json', data / 'setup.json')
    result = run_setup(root, '--check')
    assert result.returncode != 0
    assert 'unknown card' in result.stderr
    connection = sqlite3.connect(database)
    with connection:
        connection.execute('INSERT INTO datas (id) VALUES (13597785)')
    connection.close()
    (data / 'setup.json').write_text(json.dumps(raw))
    result = run_setup(root, '--check')
    assert result.returncode != 0
    assert 'opening_hand' in result.stderr
