import json
from hashlib import sha256
from pathlib import Path

import pytest

from yugioh_tools.lesson_index import LessonIndex, generate_lessons
from yugioh_tools.lessons import parse_lesson
from yugioh_tools.models import Card, Dataset

FIXTURE: Path = Path(__file__).parent / 'fixtures/lessons/synthetic-playable.ygolesson'


def test_empty_library_and_catalog(tmp_path: Path) -> None:
    dataset: Dataset = Dataset(cards=[Card(id=1, name='Public', text='Effect')])
    generate_lessons(dataset, tmp_path / 'input', tmp_path / 'out', tmp_path / 'old')
    assert json.loads((tmp_path / 'out/index.json').read_text())['lessons'] == []
    assert json.loads((tmp_path / 'out/catalog.json').read_text())['cards'][0]['availability'] == 'unknown'


def test_selection_digest_duplicates_and_unknown_cards(tmp_path: Path) -> None:
    data: bytes = FIXTURE.read_bytes()
    doc = parse_lesson(data)
    root: Path = tmp_path / 'input'
    (root / doc.id).mkdir(parents=True)
    (root / doc.id / f'{doc.revision}.ygolesson').write_bytes(data)
    digest: str = sha256(data).hexdigest()
    entry: dict = {'id': doc.id, 'revision': doc.revision, 'sha256': digest}
    (root / 'history.json').write_text(json.dumps({'entries':[{'id':doc.id,'revision':doc.revision,'sha256':digest}]}))
    record: Path = root / 'validation' / doc.id / f'{doc.revision}.json'
    record.parent.mkdir(parents=True)
    record.write_text(json.dumps({'id': doc.id, 'revision': doc.revision, 'sha256': digest, 'result': 'passed'}))
    manifest: Path = root / 'library.json'
    manifest.write_text(json.dumps({'entries': [entry]}))
    (root / 'history.json').write_text(json.dumps({'entries': [entry]}))
    generate_lessons(Dataset(), root, tmp_path / 'out', tmp_path / 'old', verifier=lambda _: True)
    row: dict = json.loads((tmp_path / 'out/index.json').read_text())['lessons'][0]
    assert row['missing']
    assert not (tmp_path / 'out' / doc.id).exists()
    manifest.write_text(json.dumps({'entries': [entry, entry]}))
    with pytest.raises(ValueError, match='duplicate'):
        generate_lessons(Dataset(), root, tmp_path / 'out2', tmp_path / 'old', verifier=lambda _: True)
    record.write_text(json.dumps({'id': doc.id, 'revision': doc.revision, 'sha256': '0' * 64, 'result': 'passed'}))
    manifest.write_text(json.dumps({'entries': [entry]}))
    with pytest.raises(ValueError, match='digest'):
        generate_lessons(Dataset(), root, tmp_path / 'out3', tmp_path / 'old')


def test_rejects_symlink_and_oversized_manifest(tmp_path: Path) -> None:
    root: Path = tmp_path / 'input'
    root.mkdir()
    outside: Path = tmp_path / 'outside'
    outside.write_text('{}')
    (root / 'library.json').symlink_to(outside)
    with pytest.raises(ValueError, match='manifest'):
        generate_lessons(Dataset(), root, tmp_path / 'out', tmp_path / 'old')
    (root / 'library.json').unlink()
    (root / 'library.json').write_bytes(b' ' * 1048577)
    with pytest.raises(ValueError, match='manifest'):
        generate_lessons(Dataset(), root, tmp_path / 'out2', tmp_path / 'old')


def test_rejects_removed_history_and_malformed_manifest(tmp_path: Path) -> None:
    root: Path = tmp_path / 'input'
    root.mkdir()
    (root / 'library.json').write_text('{')
    with pytest.raises(ValueError):
        generate_lessons(Dataset(), root, tmp_path / 'out', tmp_path / 'old')
    (root / 'library.json').write_text('{"entries": []}')
    old: Path = tmp_path / 'old'
    old.mkdir()
    (root / 'history.json').write_text(json.dumps({'entries': [{'id':'old','revision':1,'sha256':'a'*64,'withdrawn':False}]}))
    with pytest.raises(ValueError, match='remain indexed'):
        generate_lessons(Dataset(), root, tmp_path / 'out2', old)


@pytest.mark.parametrize('case', ['draft', 'private', 'symlink', 'mutated'])
def test_rejects_unsafe_publication(tmp_path: Path, case: str) -> None:
    data: dict = json.loads(FIXTURE.read_bytes())
    if case == 'draft':
        data['status'] = 'draft'
        data['recording'] = None
    if case == 'private':
        data['title'] = '/Users/example/private'
    content: bytes = json.dumps(data).encode()
    doc_id: str = data['id']
    revision: int = data['revision']
    root: Path = tmp_path / 'input'
    (root / doc_id).mkdir(parents=True)
    target: Path = root / doc_id / f'{revision}.ygolesson'
    if case == 'symlink':
        outside: Path = tmp_path / 'outside'
        outside.write_bytes(content)
        target.symlink_to(outside)
    else:
        target.write_bytes(content)
    digest: str = sha256(content).hexdigest()
    (root / 'library.json').write_text(json.dumps({'entries': [{'id':doc_id,'revision':revision,'sha256':digest}]}))
    record: Path = root / 'validation' / doc_id / f'{revision}.json'
    record.parent.mkdir(parents=True)
    record.write_text(json.dumps({'id':doc_id,'revision':revision,'sha256':digest,'result':'passed'}))
    old: Path = tmp_path / 'old'
    old.mkdir()
    (root / 'history.json').write_text(json.dumps({'entries':[{'id':doc_id,'revision':revision,'sha256':digest}]}))
    if case == 'mutated':
        (root / 'history.json').write_text(json.dumps({'entries':[{'id':doc_id,'revision':revision,'sha256':'0'*64,'withdrawn':False}]}))
    expected: dict[str, str] = {'draft':'matching playable', 'private':'Local reference', 'symlink':'symlink', 'mutated':'mutated'}
    with pytest.raises(ValueError, match=expected[case]):
        generate_lessons(Dataset(), root, tmp_path / 'out', old, verifier=lambda _: True)


def test_forged_record_never_publishes_known_cards(tmp_path: Path) -> None:
    content: bytes = FIXTURE.read_bytes()
    doc = parse_lesson(content)
    digest: str = sha256(content).hexdigest()
    root: Path = tmp_path / 'input'
    path: Path = root / doc.id / f'{doc.revision}.ygolesson'
    path.parent.mkdir(parents=True)
    path.write_bytes(content)
    (root / 'library.json').write_text(json.dumps({'entries':[{'id':doc.id,'revision':doc.revision,'sha256':digest}]}))
    (root / 'history.json').write_text(json.dumps({'entries':[{'id':doc.id,'revision':doc.revision,'sha256':digest}]}))
    record: Path = root / 'validation' / doc.id / f'{doc.revision}.json'
    record.parent.mkdir(parents=True)
    record.write_text(json.dumps({'id':doc.id,'revision':doc.revision,'sha256':digest,'result':'passed'}))
    ids: set[int] = {c.passcode for setup in [doc.setup] + [v.setup for v in doc.graph.variants if v.setup is not None] for seat in (setup.player, setup.opponent) for c in seat.main + seat.extra}
    dataset: Dataset = Dataset(cards=[Card(id=i, name=str(i)) for i in ids])
    with pytest.raises(ValueError, match='desktop validation unavailable'):
        generate_lessons(dataset, root, tmp_path / 'out', tmp_path / 'old')


def test_durable_withdrawal_cannot_be_reversed(tmp_path: Path) -> None:
    root: Path = tmp_path / 'input'
    root.mkdir()
    row: dict = {'id':'old','revision':1,'sha256':'a'*64,'withdrawn':True}
    (root / 'history.json').write_text(json.dumps({'entries':[row]}))
    (root / 'library.json').write_text(json.dumps({'entries':[{**row, 'withdrawn':False}]}))
    with pytest.raises(ValueError, match='withdrawal'):
        generate_lessons(Dataset(), root, tmp_path / 'out', tmp_path / 'clean')


def test_variant_and_auxiliary_requirements(tmp_path: Path) -> None:
    data: dict = json.loads(FIXTURE.read_bytes())
    setup: dict = json.loads(json.dumps(data['setup']))
    setup['player']['main'].append({'id':'variant-only', 'passcode':987654321})
    data['graph']['variants'][0]['setup'] = setup
    data['recording']['paths'][0]['setup'] = setup
    content: bytes = json.dumps(data).encode()
    doc = parse_lesson(content)
    root: Path = tmp_path / 'input'
    file: Path = root / doc.id / f'{doc.revision}.ygolesson'
    file.parent.mkdir(parents=True)
    file.write_bytes(content)
    digest: str = sha256(content).hexdigest()
    (root / 'library.json').write_text(json.dumps({'entries':[{'id':doc.id,'revision':doc.revision,'sha256':digest,'auxiliary':[876543210]}]}))
    (root / 'history.json').write_text(json.dumps({'entries':[{'id':doc.id,'revision':doc.revision,'sha256':digest}]}))
    record: Path = root / 'validation' / doc.id / f'{doc.revision}.json'
    record.parent.mkdir(parents=True)
    record.write_text(json.dumps({'id':doc.id,'revision':doc.revision,'sha256':digest,'result':'passed'}))
    generate_lessons(Dataset(), root, tmp_path / 'out', tmp_path / 'old', verifier=lambda _: True)
    row: dict = json.loads((tmp_path / 'out/index.json').read_text())['lessons'][0]
    assert {987654321, 876543210} <= set(row['requirements'])


def test_build_uses_selected_lesson_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from yugioh_tools.build import build_dataset
    import yugioh_tools.build as build

    selected: Path = tmp_path / 'independent' / 'lessons'
    observed: list[Path] = []
    def capture(dataset: Dataset, root: Path, output: Path, previous: Path) -> None:
        observed.append(root)
    monkeypatch.setattr(build, 'generate_lessons', capture)
    build_dataset(Dataset(), tmp_path / 'generated', lessons_root=selected)
    assert observed == [selected]


def test_missing_or_stale_history_rejects_previous_index(tmp_path: Path) -> None:
    root: Path = tmp_path / 'input'
    root.mkdir()
    previous: Path = tmp_path / 'previous'
    previous.mkdir()
    row: dict = {'id':'old','revision':1,'sha256':'a'*64,'withdrawn':True}
    (previous / 'index.json').write_text(json.dumps({'lessons':[row]}))
    for i, history in enumerate((None, {'entries':[{**row, 'withdrawn':False}]})):
        if history is not None:
            (root / 'history.json').write_text(json.dumps(history))
        with pytest.raises(ValueError, match='history does not preserve'):
            generate_lessons(Dataset(), root, tmp_path / f'out-{i}', previous)


def test_destination_cannot_contain_lesson_source(tmp_path: Path) -> None:
    from yugioh_tools.build import build_dataset
    destination: Path = tmp_path / 'output'
    source: Path = destination / 'lessons-source'
    source.mkdir(parents=True)
    marker: Path = source / 'keep'
    marker.write_text('owner data')
    with pytest.raises(ValueError):
        build_dataset(Dataset(), destination, lessons_root=source)
    assert marker.read_text() == 'owner data'


def test_catalog_revision_tracks_content(tmp_path: Path) -> None:
    revisions: list[str] = []
    for name in ('First', 'Second'):
        output: Path = tmp_path / name
        generate_lessons(Dataset(cards=[Card(id=1, name=name)]), tmp_path / 'input', output, tmp_path / 'old')
        revisions.append(json.loads((output / 'catalog.json').read_text())['revision'])
    assert revisions[0] != revisions[1]


@pytest.mark.parametrize(('pinned', 'requested'), [(False, True), (True, False)])
def test_withdrawal_must_match_pin_on_clean_build(tmp_path: Path, pinned: bool, requested: bool) -> None:
    root: Path = tmp_path / 'input'
    root.mkdir()
    row: dict = {'id': 'lesson', 'revision': 1, 'sha256': 'a' * 64}
    (root / 'history.json').write_text(json.dumps({'entries': [{**row, 'withdrawn': pinned}]}))
    (root / 'library.json').write_text(json.dumps({'entries': [{**row, 'withdrawn': requested}]}))
    output: Path = tmp_path / 'output'
    with pytest.raises(ValueError, match='withdrawal state does not match durable history'):
        generate_lessons(Dataset(), root, output, tmp_path / 'clean')
    assert not output.exists()


def test_withdrawal_matching_pin_is_indexed(tmp_path: Path) -> None:
    root: Path = tmp_path / 'input'
    root.mkdir()
    row: dict = {'id': 'lesson', 'revision': 1, 'sha256': 'a' * 64, 'withdrawn': True}
    (root / 'history.json').write_text(json.dumps({'entries': [row]}))
    (root / 'library.json').write_text(json.dumps({'entries': [row]}))
    output: Path = tmp_path / 'output'
    generate_lessons(Dataset(), root, output, tmp_path / 'clean')
    index: dict = json.loads((output / 'index.json').read_text())
    assert index['lessons'][0]['withdrawn'] is True
    assert not (output / 'lesson').exists()


@pytest.mark.parametrize(('field', 'value'), [
    ('reason', 'x' * 2001), ('deck', 'x' * 2001),
    ('tags', ['x'] * 513), ('revision', 9007199254740992),
    ('missing', [4294967296]),
])
def test_projected_withdrawal_limits_fail_closed(tmp_path: Path, field: str, value: object) -> None:
    root: Path = tmp_path / 'input'
    root.mkdir()
    row: dict[str, object] = {'id': 'lesson', 'revision': 1, 'sha256': 'a' * 64, 'withdrawn': True}
    (root / 'history.json').write_text(json.dumps({'entries': [row]}))
    (root / 'library.json').write_text(json.dumps({'entries': [{**row, field: value}]}))
    with pytest.raises(ValueError):
        generate_lessons(Dataset(), root, tmp_path / 'out', tmp_path / 'clean')
    assert not (tmp_path / 'out/index.json').exists()


def test_projected_aggregate_requirements_limit(tmp_path: Path) -> None:
    data: dict = json.loads(FIXTURE.read_bytes())
    setup: dict = json.loads(json.dumps(data['setup']))
    setup['player']['main'].extend({'id': f'player-{i}', 'passcode': 1000000 + i} for i in range(59))
    setup['player']['extra'] = [{'id': f'extra-{i}', 'passcode': 1000100 + i} for i in range(15)]
    setup['opponent']['main'] = [{'id': f'opponent-{i}', 'passcode': 1000200 + i} for i in range(60)]
    setup['opponent']['extra'] = [{'id': f'opponent-extra-{i}', 'passcode': 1000300 + i} for i in range(15)]
    data['graph']['variants'][0]['setup'] = setup
    data['recording']['paths'][0]['setup'] = setup
    content: bytes = json.dumps(data).encode()
    doc = parse_lesson(content)
    root: Path = tmp_path / 'input'
    path: Path = root / doc.id / f'{doc.revision}.ygolesson'
    path.parent.mkdir(parents=True)
    path.write_bytes(content)
    digest: str = sha256(content).hexdigest()
    row: dict[str, object] = {'id': doc.id, 'revision': doc.revision, 'sha256': digest}
    (root / 'history.json').write_text(json.dumps({'entries': [row]}))
    (root / 'library.json').write_text(json.dumps({'entries': [{**row, 'auxiliary': list(range(2000000, 2000110))}]}))
    record: Path = root / 'validation' / doc.id / f'{doc.revision}.json'
    record.parent.mkdir(parents=True)
    record.write_text(json.dumps({**row, 'result': 'passed'}))
    with pytest.raises(ValueError, match='requirements'):
        generate_lessons(Dataset(), root, tmp_path / 'out', tmp_path / 'old', verifier=lambda _: True)
    assert not (tmp_path / 'out/index.json').exists()


def test_projected_index_row_count_limit() -> None:
    row: dict[str, object] = {'id': 'lesson', 'revision': 1, 'title': '', 'tags': [], 'guide': '', 'variants': [], 'requirements': [], 'missing': [], 'length': 0, 'sha256': 'a' * 64, 'withdrawn': True, 'successor': None}
    rows: list[dict[str, object]] = [{**row, 'revision': i} for i in range(1, 10002)]
    with pytest.raises(ValueError, match='at most 10000'):
        LessonIndex.model_validate({'format': 'ygolesson-index', 'version': 1, 'lessons': rows})


def test_invalid_projection_preserves_previous_withdrawal(tmp_path: Path) -> None:
    root: Path = tmp_path / 'input'
    previous: Path = tmp_path / 'previous'
    root.mkdir()
    previous.mkdir()
    row: dict[str, object] = {'id': 'lesson', 'revision': 1, 'sha256': 'a' * 64, 'withdrawn': True}
    (root / 'history.json').write_text(json.dumps({'entries': [row]}))
    (root / 'library.json').write_text(json.dumps({'entries': [{**row, 'reason': 'x' * 2001}]}))
    prior: bytes = json.dumps({'lessons': [row]}).encode()
    (previous / 'index.json').write_bytes(prior)
    with pytest.raises(ValueError, match='reason'):
        generate_lessons(Dataset(), root, tmp_path / 'staged', previous)
    assert (previous / 'index.json').read_bytes() == prior
    assert not (tmp_path / 'staged/index.json').exists()
