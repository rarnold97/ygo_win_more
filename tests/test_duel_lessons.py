from pathlib import Path
from typing import Callable

import pytest

from yugioh_tools.duel.core import BoardCard, Choice, Frame, Option, Prompt


def frame(options: tuple[Option, ...], kind: str = 'idle', board: tuple[BoardCard, ...] = ()) -> Frame:
    return Frame(board=board, events=(), prompt=Prompt(id='current', actor='player', kind=kind, options=options, constraints={'min': 1, 'max': 1}))


def test_effect_and_instance_are_distinguished() -> None:
    from yugioh_tools.duel.lessons import Decision, match, equivalent
    options = (Option(id='a', action='activate', card_id=1, controller=0, location=4, sequence=0, description=11), Option(id='b', action='activate', card_id=1, controller=0, location=4, sequence=0, description=12), Option(id='c', action='activate', card_id=1, controller=0, location=4, sequence=1, description=11))
    board = (BoardCard(instance_id='first', card_id=1, controller=0, location=4, sequence=0, position=1), BoardCard(instance_id='second', card_id=1, controller=0, location=4, sequence=1, position=1))
    current = frame(options, board=board)
    decision = Decision(actor='player', kind='idle', selection={'action': 'activate', 'card_id': 1, 'controller': 0, 'location': 4, 'sequence': 0, 'description': 11})
    assert match(decision, current) == Choice(prompt_id='current', picks=('a',), options=(options[0],))
    assert not equivalent(decision, Choice(prompt_id='current', picks=('b',), options=(options[1],)), current)
    assert not equivalent(decision, Choice(prompt_id='current', picks=('c',), options=(options[2],)), current)


def test_yes_no_rejects_wrong_duplicate_instance() -> None:
    from yugioh_tools.duel.lessons import Decision, RecordingError, match

    current: Frame = frame((Option(id='yes', action='yes', card_id=42, controller=0, location=4, sequence=1, position=1, description=221), Option(id='no', action='no', card_id=42, controller=0, location=4, sequence=1, position=1, description=221)), kind='yes_no')
    decision: Decision = Decision(actor='player', kind='yes_no', selection={'action': 'yes', 'card_id': 42, 'controller': 0, 'location': 4, 'sequence': 0})
    with pytest.raises(RecordingError, match='missing'):
        match(decision, current)


def test_forged_choice_semantics_fail_closed() -> None:
    from yugioh_tools.duel.lessons import Decision, equivalent, match

    options: tuple[Option, ...] = (Option(id='yes', action='yes', card_id=42, controller=0, location=4, sequence=1, position=1, description=221),)
    current: Frame = frame(options, kind='yes_no')
    decision: Decision = Decision(actor='player', kind='yes_no', selection={'action': 'yes', 'card_id': 42, 'controller': 0, 'location': 4, 'sequence': 1})
    choice: Choice = match(decision, current)
    assert choice.options == options
    forged: Choice = choice.model_copy(update={'options': (options[0].model_copy(update={'sequence': 0}),)})
    assert not equivalent(decision, forged, current)


def test_ambiguous_and_absent_matches_fail_closed() -> None:
    from yugioh_tools.duel.lessons import Decision, RecordingError, match
    decision = Decision(actor='player', kind='idle', selection={'action': 'activate', 'card_id': 1})
    options = (Option(id='a', action='activate', card_id=1, sequence=0), Option(id='b', action='activate', card_id=1, sequence=1))
    with pytest.raises(RecordingError, match='ambiguous'):
        match(decision, frame(options))
    with pytest.raises(RecordingError, match='missing'):
        match(decision, frame(()))
    with pytest.raises(RecordingError, match='prompt'):
        match(decision, Frame(events=(), prompt=None))


def test_explicit_zone_equivalence_does_not_accept_invalid_choices() -> None:
    from yugioh_tools.duel.lessons import Decision, equivalent, match
    options = (Option(id='left', action='zone', controller=0, location=8, sequence=0), Option(id='right', action='zone', controller=0, location=8, sequence=4))
    current = frame(options, kind='zone')
    decision = Decision(actor='player', kind='zone', selection={'action': 'zone', 'controller': 0, 'location': 8, 'sequence': 0}, equivalent_sequences=(4,))
    assert match(decision, current).picks == ('left',)
    assert equivalent(decision, Choice(prompt_id='current', picks=('right',), options=(options[1],)), current)
    assert not equivalent(decision, Choice(prompt_id='current', picks=('occupied',), options=()), current)
    assert not equivalent(decision, Choice(prompt_id='stale', picks=('right',), options=(options[1],)), current)
    assert not equivalent(decision, Choice(prompt_id='current', picks=('left', 'right'), options=options), current)
    center = Decision(actor='player', kind='zone', selection={'action': 'zone', 'controller': 0, 'location': 8, 'sequence': 0})
    assert not equivalent(center, Choice(prompt_id='current', picks=('right',), options=(options[1],)), current)


def test_missing_omega_database_raises_actionable_recording_error(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import shutil
    from yugioh_tools.duel import lessons

    root: Path = Path(__file__).resolve().parents[1]
    directory: Path = tmp_path / 'lessons'
    directory.mkdir()
    shutil.copy(root / 'data/duel/setup.json', directory / 'setup.json')
    shutil.copy(root / 'data/duel/lucina-ash.json', directory / 'lucina-ash.json')
    missing: Path = tmp_path / 'missing-omega.db'
    import json
    (tmp_path / 'config.json').write_text(json.dumps({'database': str(missing)}))
    monkeypatch.setattr(lessons, '__file__', str(tmp_path / 'src/yugioh_tools/duel/lessons.py'))
    with pytest.raises(lessons.RecordingError, match=r'\.cache/duel-provider.json') as caught:
        lessons.load_lessons(directory)
    assert isinstance(caught.value.__cause__, OSError)
    assert str(missing) in str(caught.value)
    assert not missing.exists()


def test_loading_rejects_unsupported_version(tmp_path: Path) -> None:
    from yugioh_tools.duel.lessons import RecordingError, load_lessons
    (tmp_path / 'bad.json').write_text('{"id":"bad","version":2}')
    with pytest.raises(RecordingError, match='version'):
        load_lessons(tmp_path)


def test_equivalence_fails_closed_for_ambiguous_or_drifted_prompt() -> None:
    from yugioh_tools.duel.lessons import Decision, equivalent, match, RecordingError
    decision = Decision(actor='player', kind='idle', selection={'action': 'activate', 'card_id': 1})
    current = frame((Option(id='a', action='activate', card_id=1), Option(id='b', action='activate', card_id=1)))
    assert not equivalent(decision, Choice(prompt_id='current', picks=('a',), options=(current.prompt.options[0],)), current)
    drifted = current.model_copy(update={'prompt': current.prompt.model_copy(update={'actor': 'opponent'})})
    with pytest.raises(RecordingError, match='prompt'):
        match(decision, drifted)
    assert not equivalent(decision, Choice(prompt_id='current', picks=('a',), options=(current.prompt.options[0],)), drifted)


def test_live_catalog_isolation(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import json
    import sqlite3
    import shutil
    from yugioh_tools.duel import lessons
    from yugioh_tools.duel.core import Setup, load_setups

    original: Path = Path(__file__).resolve().parents[1]
    directory: Path = tmp_path / 'data/duel'
    directory.mkdir(parents=True)
    (tmp_path / 'src/yugioh_tools/duel').mkdir(parents=True)
    (tmp_path / 'native/duel').mkdir(parents=True)
    (tmp_path / '.cache/duel/current/scripts').mkdir(parents=True)
    shutil.copy(original / 'native/duel/lock.json', tmp_path / 'native/duel/lock.json')
    shutil.copy(original / 'native/duel/worker.cpp', tmp_path / 'native/duel/worker.cpp')
    (tmp_path / '.cache/duel/current/scripts/constant.lua').write_text('fixture')
    setup_data: dict = json.loads((original / 'data/duel/setup.json').read_text())
    setup_data['auxiliary_ids'] = []
    setup_data['setups']['lucina-droll']['opponent']['opening_hand'][0] = 777777
    (directory / 'setup.json').write_text(json.dumps(setup_data))
    setups: dict[str, Setup] = load_setups(directory / 'setup.json')
    database: Path = tmp_path / 'cards.db'
    connection: sqlite3.Connection = sqlite3.connect(database)
    connection.execute('CREATE TABLE datas (id INTEGER, ot INTEGER, alias INTEGER, setcode BLOB, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
    connection.execute('CREATE TABLE texts (id INTEGER, name TEXT, [desc] TEXT)')
    ids: set[int] = {card for setup in setups.values() for player in (setup.player, setup.opponent) for pile in (player.opening_hand, player.main_deck_after_opening, player.extra_deck) for card in pile} | {777777}
    with connection:
        for card in ids:
            connection.execute('INSERT INTO datas VALUES (?,0,0,?,1,0,0,1,1,1)', (card, b''))
            connection.execute('INSERT INTO texts VALUES (?,?,?)', (card, f'Card {card}', 'fixture text'))
    connection.close()
    (tmp_path / 'config.json').write_text(json.dumps({'database': str(database)}))
    monkeypatch.setattr(lessons, '__file__', str(tmp_path / 'src/yugioh_tools/duel/lessons.py'))
    raw: dict = json.loads((original / 'data/duel/lucina-ash.json').read_text())
    for name, setup_id in (('a', 'lucina-ash'), ('b', 'lucina-droll')):
        raw.update(id=name, setup=setup_id, fingerprint=lessons.recording_fingerprint(setups[setup_id]))
        (directory / f'{name}.json').write_text(json.dumps(raw))
    catalog: lessons.Catalog = lessons.lesson_catalog(directory)
    assert catalog.source == 'ready'
    assert set(catalog.playable) == {'a', 'b'}
    duplicate_raw: dict = json.loads((directory / 'b.json').read_text())
    duplicate_raw['title'] = None
    (directory / 'duplicate.json').write_text(json.dumps(duplicate_raw))
    duplicate: lessons.Catalog = lessons.lesson_catalog(directory)
    assert set(duplicate.playable) == {'a'}
    assert [row.id for row in duplicate.rows] == ['a']
    (directory / 'duplicate.json').unlink()
    connection = sqlite3.connect(database)
    with connection:
        connection.execute('DELETE FROM texts WHERE id=777777')
    connection.close()
    assert set(lessons.lesson_catalog(directory).playable) == {'a'}
    connection = sqlite3.connect(database)
    with connection:
        connection.execute("INSERT INTO texts VALUES (777777, 'Card', 'fixture text')")
        connection.execute('UPDATE datas SET atk=42 WHERE id=?', (setups['lucina-droll'].opponent.opening_hand[0],))
    connection.close()
    catalog = lessons.lesson_catalog(directory)
    assert set(catalog.playable) == {'a'}
    assert next(row for row in catalog.rows if row.id == 'b').availability == 'incompatible'
    connection = sqlite3.connect(database)
    try:
        connection.execute('BEGIN EXCLUSIVE')
        locked: lessons.Catalog = lessons.lesson_catalog(directory)
        assert locked.source == 'busy'
        assert not locked.playable
    finally:
        connection.rollback()
        connection.close()
    assert set(lessons.lesson_catalog(directory).playable) == {'a'}
    database.rename(tmp_path / 'unavailable.db')
    catalog = lessons.lesson_catalog(directory)
    assert catalog.source == 'missing'
    assert all(row.availability == 'source_unavailable' and row.hand == [] for row in catalog.rows)


def test_provider_recording_projection(monkeypatch: pytest.MonkeyPatch) -> None:
    from yugioh_tools.duel import lessons
    from yugioh_tools.duel.core import CardSource, load_setups

    root: Path = Path(__file__).resolve().parents[1]
    import json
    lesson: lessons.Lesson = lessons.Lesson.model_validate(json.loads((root / 'data/duel/lucina-ash.json').read_text()))
    setup = load_setups(root / 'data/duel/setup.json')[lesson.setup]
    source: CardSource = CardSource('ignis', (Path('/main'), Path('/release')))
    active: dict[str, str] = {key: 'a' * 64 for key in ('setup', 'lock', 'worker', 'scripts', 'ignis_rows')}
    monkeypatch.setattr(lessons, 'recording_fingerprint', lambda setup, source: active)
    both: dict[str, str] = {**active, 'omega_rows': 'b' * 64}
    lessons.verify_recording(lesson.model_copy(update={'fingerprint': both}), setup, source)
    invalid_fingerprints: list[dict[str, str]] = [{**both, key: 'c' * 64} for key in ('setup', 'lock', 'worker', 'scripts', 'ignis_rows')]
    invalid_fingerprints.extend([{**both, 'extra': 'd' * 64}, {key: value for key, value in both.items() if key != 'omega_rows'}, {**both, 'omega_rows': 'INVALID'}])
    for invalid in invalid_fingerprints:
        with pytest.raises(lessons.RecordingError):
            lessons.verify_recording(lesson.model_copy(update={'fingerprint': invalid}), setup, source)


@pytest.mark.parametrize('drift', ['replace', 'wal'])
def test_ignis_catalog_release_and_isolation(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, drift: str) -> None:
    import json
    import shutil
    import sqlite3
    from yugioh_tools.duel import lessons
    from yugioh_tools.duel.core import CardSource, Setup, load_setups

    original: Path = Path(__file__).resolve().parents[1]
    directory: Path = tmp_path / 'data/duel'
    directory.mkdir(parents=True)
    (tmp_path / 'native/duel').mkdir(parents=True)
    (tmp_path / '.cache/duel/current/scripts').mkdir(parents=True)
    for name in ('lock.json', 'worker.cpp'):
        shutil.copy(original / 'native/duel' / name, tmp_path / 'native/duel' / name)
    (tmp_path / '.cache/duel/current/scripts/fixture.lua').write_text('fixture')
    data: dict = json.loads((original / 'data/duel/setup.json').read_text())
    data['auxiliary_ids'] = []
    base: dict = data['setups']['lucina-ash']
    data['setups'] = {name: json.loads(json.dumps(base)) for name in ('release', 'missing', 'conflict')}
    for name, card_id in (('release', 900001), ('missing', 900002), ('conflict', 900003)):
        data['setups'][name]['player']['opening_hand'][0] = card_id
    (directory / 'setup.json').write_text(json.dumps(data))
    setups: dict[str, Setup] = load_setups(directory / 'setup.json')
    main: Path = tmp_path / 'main.cdb'
    release: Path = tmp_path / 'release.cdb'
    ids: set[int] = set().union(*(setup.required_ids() for setup in setups.values()))
    for path in (main, release):
        with sqlite3.connect(path) as connection:
            connection.execute('CREATE TABLE datas (id INTEGER, alias INTEGER, setcode INTEGER, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
            connection.execute('CREATE TABLE texts (id INTEGER, name TEXT, [desc] TEXT)')
            for card_id in sorted(ids):
                if (card_id == 900001) != (path == release):
                    continue
                connection.execute('INSERT INTO datas VALUES (?,0,0,1,0,0,1,1,1)', (card_id,))
                connection.execute('INSERT INTO texts VALUES (?,?,?)', (card_id, f'Card {card_id}', f'Text {card_id}'))
    selector: Path = tmp_path / '.cache/duel-provider.json'
    selector.write_text(json.dumps({'provider': 'ignis', 'main': str(main), 'release': str(release)}))
    monkeypatch.setattr(lessons, '__file__', str(tmp_path / 'src/yugioh_tools/duel/lessons.py'))
    source: CardSource = CardSource('ignis', (main, release))
    raw: dict = json.loads((original / 'data/duel/lucina-ash.json').read_text())
    for name, setup in setups.items():
        fingerprint: dict[str, str] = lessons.recording_fingerprint(setup, source)
        fingerprint['omega_rows'] = '0' * 64
        raw.update(id=name, setup=name, fingerprint=fingerprint)
        (directory / f'{name}.json').write_text(json.dumps(raw))
    catalog: lessons.Catalog = lessons.lesson_catalog(directory)
    assert catalog.source == 'ready' and catalog.provider == 'Ignis'
    assert set(catalog.playable) == {'release', 'missing', 'conflict'}
    hand: lessons.PublicCard = next(row for row in catalog.rows if row.id == 'release').hand[0]
    assert (hand.id, hand.name, hand.text) == (900001, 'Card 900001', 'Text 900001')
    original_verify: Callable[[lessons.Lesson, Setup, CardSource], None] = lessons.verify_recording
    replacements: list[int] = []
    def replace_after_verification(lesson: lessons.Lesson, setup: Setup, selected: CardSource) -> None:
        original_verify(lesson, setup, selected)
        if not replacements:
            if drift == 'replace':
                replacement: Path = tmp_path / 'replacement.cdb'
                shutil.copyfile(release, replacement)
                replacement.replace(release)
            else:
                (tmp_path / 'release.cdb-wal').write_bytes(b'changed')
            replacements.append(1)
    with monkeypatch.context() as patch:
        patch.setattr(lessons, 'verify_recording', replace_after_verification)
        with pytest.raises(lessons.SourceChanged):
            lessons.lesson_catalog(directory, source)
    (tmp_path / 'release.cdb-wal').unlink(missing_ok=True)
    with sqlite3.connect(main) as connection:
        connection.execute("UPDATE texts SET name=CAST(X'80' AS TEXT) WHERE id=900002")
    malformed: lessons.Catalog = lessons.lesson_catalog(directory)
    assert malformed.source == 'ready'
    assert set(malformed.playable) == {'release', 'conflict'}
    assert next(row for row in malformed.rows if row.id == 'missing').availability == 'incompatible'
    with sqlite3.connect(main) as connection:
        connection.execute('DELETE FROM texts WHERE id=900002')
        connection.execute('INSERT INTO datas VALUES (999999,0,0,1,0,0,1,1,1)')
        connection.execute("INSERT INTO texts VALUES (999999,'unrelated','text')")
    with sqlite3.connect(release) as connection:
        connection.execute('INSERT INTO datas VALUES (900003,0,0,1,42,0,1,1,1)')
        connection.execute("INSERT INTO texts VALUES (900003,'Card 900003','Text 900003')")
    catalog = lessons.lesson_catalog(directory)
    assert catalog.source == 'ready' and catalog.provider == 'Ignis'
    assert set(catalog.playable) == {'release'}
    for row in catalog.rows:
        assert row.context is not None
        assert (row.context.format, row.context.date, row.context.banlist) == (data['format'], data['date'], data['banlist'])
        assert row.availability == ('ready' if row.id == 'release' else 'incompatible')
        if row.id != 'release':
            assert row.hand == []
    with sqlite3.connect(main) as connection:
        connection.execute("UPDATE texts SET name='unrelated change' WHERE id=999999")
    assert set(lessons.lesson_catalog(directory).playable) == {'release'}
    release.rename(tmp_path / 'removed.cdb')
    unavailable: lessons.Catalog = lessons.lesson_catalog(directory)
    assert (unavailable.source, unavailable.provider) == ('missing', 'Ignis')
    assert not unavailable.playable
    assert all(row.availability == 'source_unavailable' and not row.hand for row in unavailable.rows)
    selector.write_text('{invalid')
    invalid: lessons.Catalog = lessons.lesson_catalog(directory)
    assert (invalid.source, invalid.provider) == ('incompatible', None)
    assert not invalid.playable
    assert all(row.availability == 'source_unavailable' and not row.hand for row in invalid.rows)


@pytest.mark.parametrize('fail_after_change', [False, True])
def test_load_lessons_rejects_source_change_on_exception(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, fail_after_change: bool) -> None:
    import json
    import shutil
    from yugioh_tools.duel import lessons
    from yugioh_tools.duel.core import SourceChanged

    original: Path = Path(__file__).resolve().parents[1]
    directory: Path = tmp_path / 'data/duel'
    directory.mkdir(parents=True)
    shutil.copy(original / 'data/duel/setup.json', directory / 'setup.json')
    lesson_data: dict = json.loads((original / 'data/duel/lucina-ash.json').read_text())
    (directory / 'a.json').write_text(json.dumps(lesson_data))
    lesson_data['id'] = 'another-lesson'
    (directory / 'b.json').write_text(json.dumps(lesson_data))
    database: Path = tmp_path / 'cards.db'
    database.write_bytes(b'original')
    (tmp_path / 'config.json').write_text(json.dumps({'database': str(database)}))
    monkeypatch.setattr(lessons, '__file__', str(tmp_path / 'src/yugioh_tools/duel/lessons.py'))

    calls: list[str] = []

    def changed(lesson: lessons.Lesson, setup: object, source: object) -> None:
        calls.append(lesson.id)
        if len(calls) == 1:
            database.write_bytes(b'replaced contents')
            if fail_after_change:
                raise lessons.RecordingError('fingerprint mismatch')

    monkeypatch.setattr(lessons, 'verify_recording', changed)
    with pytest.raises(SourceChanged):
        lessons.load_lessons(directory)
    assert len(calls) == (1 if fail_after_change else 2)


def test_catalog_reports_known_omega_selector_with_bad_configuration(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from yugioh_tools.duel import lessons

    directory: Path = tmp_path / 'data/duel'
    directory.mkdir(parents=True)
    (tmp_path / '.cache').mkdir()
    (tmp_path / '.cache/duel-provider.json').write_text('{"provider":"omega"}')
    (tmp_path / 'config.json').write_text('{}')
    monkeypatch.setattr(lessons, '__file__', str(tmp_path / 'src/yugioh_tools/duel/lessons.py'))
    catalog: lessons.Catalog = lessons.lesson_catalog(directory)
    assert (catalog.source, catalog.provider) == ('incompatible', 'Omega')


def test_script_fingerprint_matches_original_order_and_tracks_edits(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import hashlib
    from yugioh_tools.duel import lessons
    from yugioh_tools.duel.core import CardSource, load_setups

    original: Path = Path(__file__).resolve().parents[1]
    setup = load_setups(original / 'data/duel/setup.json')['lucina-ash']
    scripts: Path = tmp_path / '.cache/duel/current/scripts'
    scripts.mkdir(parents=True)
    (tmp_path / 'native/duel').mkdir(parents=True)
    (tmp_path / 'native/duel/lock.json').write_text('lock')
    (tmp_path / 'native/duel/worker.cpp').write_text('worker')
    for name, content in (('a.lua', 'top'), ('a/z.lua', 'nested'), ('a-b.lua', 'dash'), ('a/space name.lua', 'space'), ('ü/x.lua', 'unicode')):
        path: Path = scripts / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)
    (scripts / 'link.lua').symlink_to(scripts / 'a.lua')
    (scripts / 'linked-dir').symlink_to(scripts / 'a', target_is_directory=True)
    monkeypatch.setattr(lessons, '__file__', str(tmp_path / 'src/yugioh_tools/duel/lessons.py'))
    monkeypatch.setattr(lessons, 'read_cards', lambda source, ids: {})
    source: CardSource = CardSource('omega', (tmp_path / 'unused',))
    previous: str = ''
    for content in ('top', 'modified'):
        (scripts / 'a.lua').write_text(content)
        expected = hashlib.sha256()
        for path in sorted(path for path in scripts.rglob('*') if path.is_file()):
            expected.update(path.relative_to(scripts).as_posix().encode() + b'\0')
            expected.update(hashlib.sha256(path.read_bytes()).digest())
        actual: str = lessons.recording_fingerprint(setup, source)['scripts']
        assert actual == expected.hexdigest()
        if previous:
            assert actual != previous
        previous = actual
