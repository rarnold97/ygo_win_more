import hashlib
import json
from pathlib import Path
from unittest.mock import Mock, patch

import pytest

from yugioh_tools.duel.practice import LaunchRequest, Practice, PracticeError
from pydantic import ValidationError


@pytest.fixture
def setup(tmp_path: Path) -> tuple[Practice, Path, Path]:
    source: Path = Path(__file__).resolve().parents[1] / 'engine/mdpro3/examples/herald-nibiru.ygolesson'
    lesson: Path = tmp_path / 'engine/mdpro3/examples/herald-nibiru.ygolesson'
    lesson.parent.mkdir(parents=True)
    lesson.write_bytes(source.read_bytes())
    manifest: Path = tmp_path / 'data/practice/native.json'
    manifest.parent.mkdir(parents=True)
    manifest.write_text(json.dumps({'version': 1, 'lessons': [{'id': 'herald-nibiru-exercise', 'revision': 1, 'sha256': hashlib.sha256(lesson.read_bytes()).hexdigest()}]}))
    evidence: Path = tmp_path / 'data/practice/validation/herald-nibiru-exercise/1.json'
    evidence.parent.mkdir(parents=True)
    evidence.write_bytes((Path(__file__).resolve().parents[1] / 'data/practice/validation/herald-nibiru-exercise/1.json').read_bytes())
    package: Path = tmp_path / 'package'
    executable: Path = package / 'MDPro3.app/Contents/MacOS/MDPro3'
    executable.parent.mkdir(parents=True)
    executable.write_text('')
    executable.chmod(0o755)
    (package / 'Data').mkdir()
    (package / 'Art').mkdir()
    for card in (13597785, 12375297, 14558127, 94145021, 27204311, 31292357, 45894482, 56410040, 79606837, 97268402):
        (package / 'Art' / f'{card}.jpg').touch()
    (package / 'Data/script.zip').touch()
    (package / 'Data/locales/en-US').mkdir(parents=True)
    (package / 'Data/locales/en-US/cards.cdb').touch()
    (package / 'lesson-runtime-v2.txt').write_text('lesson-runtime-v2\n')
    return Practice(tmp_path, package), lesson, executable


def test_launch_and_digest_drift(setup: tuple[Practice, Path, Path]) -> None:
    practice, lesson, executable = setup
    assert practice.catalog()['lessons'][0]['ready'] is True
    process: Mock = Mock()
    process.poll.return_value = None
    with patch('yugioh_tools.duel.practice.subprocess.Popen', return_value=process) as popen:
        practice.launch('herald-nibiru-exercise', 1)
        args: list[str] = popen.call_args.args[0]
        assert args[:5] == [str(executable), '--lesson', str(lesson), '--lesson-data', str(practice.package)]
        with pytest.raises(PracticeError, match='already running'):
            practice.launch('herald-nibiru-exercise', 1)
        process.poll.return_value = 0
        lesson.write_bytes(lesson.read_bytes() + b' ')
        with pytest.raises(PracticeError) as error:
            practice.launch('herald-nibiru-exercise', 1)
        assert error.value.status == 409
        assert popen.call_count == 1


def test_request_validation_and_missing_package(setup: tuple[Practice, Path, Path]) -> None:
    practice, _, _ = setup
    for body in ({'lessonId': '../bad', 'revision': 1}, {'lessonId': 'x', 'revision': 1, 'path': '/tmp'}, {'lessonId': 'x', 'revision': True}):
        with pytest.raises(ValidationError):
            LaunchRequest.model_validate(body)
    practice.package = None
    with pytest.raises(PracticeError) as error:
        practice.launch('herald-nibiru-exercise', 1)
    assert error.value.status == 503


def test_http_boundary(setup: tuple[Practice, Path, Path], tmp_path: Path) -> None:
    import http.client
    import threading
    from yugioh_tools.duel.__main__ import DuelServer

    practice, _, _ = setup
    server: DuelServer = DuelServer(('127.0.0.1', 0), tmp_path)
    server.practice = practice
    thread: threading.Thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    port: int = server.server_address[1]
    origin: str = f'http://127.0.0.1:{port}'
    connection: http.client.HTTPConnection = http.client.HTTPConnection('127.0.0.1', port)
    try:
        connection.request('GET', '/api/practice')
        response: http.client.HTTPResponse = connection.getresponse()
        assert response.status == 200
        assert json.loads(response.read())['lessons'][0]['ready'] is True
        body: str = json.dumps({'lessonId': 'herald-nibiru-exercise', 'revision': 1})
        connection.request('POST', '/api/practice/launch', body, {'Content-Type': 'application/json', 'Origin': 'http://evil.example'})
        response = connection.getresponse()
        assert response.status == 403
        response.read()
        with patch('yugioh_tools.duel.practice.subprocess.Popen') as popen:
            connection.request('POST', '/api/practice/launch', body, {'Content-Type': 'application/json', 'Origin': origin})
            response = connection.getresponse()
            assert response.status == 202
            assert json.loads(response.read())['status'] == 'launched'
            popen.assert_called_once()
    finally:
        connection.close()
        server.shutdown()
        server.server_close()
        thread.join()


def test_drafts_and_symlink_are_never_launchable(setup: tuple[Practice, Path, Path], tmp_path: Path) -> None:
    practice, lesson, _ = setup
    draft: Path = tmp_path / 'data/practice/toon/draft.ygolesson'
    draft.parent.mkdir()
    draft.write_bytes(lesson.read_bytes())
    rows: list[dict[str, object]] = practice.catalog()['lessons']
    assert len(rows) == 2 and rows[1]['ready'] is False
    lesson.unlink()
    lesson.symlink_to(draft)
    assert not any(row['ready'] for row in practice.catalog()['lessons'])
    with patch('yugioh_tools.duel.practice.subprocess.Popen') as popen:
        with pytest.raises(PracticeError):
            practice.launch('herald-nibiru-exercise', 1)
        popen.assert_not_called()


def test_spawn_error_is_reported(setup: tuple[Practice, Path, Path]) -> None:
    practice, _, _ = setup
    with patch('yugioh_tools.duel.practice.subprocess.Popen', side_effect=OSError('private')):
        with pytest.raises(PracticeError) as error:
            practice.launch('herald-nibiru-exercise', 1)
    assert error.value.status == 503
    assert 'private' not in str(error.value)


def test_duplicate_manifest_ids_fail_closed(setup: tuple[Practice, Path, Path]) -> None:
    practice, _, _ = setup
    manifest: Path = practice.root / 'data/practice/native.json'
    data: dict[str, object] = json.loads(manifest.read_text())
    entries: list[dict[str, object]] = data['lessons']
    entries.append(entries[0])
    manifest.write_text(json.dumps(data))
    with pytest.raises(ValueError, match='duplicate'):
        practice.catalog()


def test_verified_repository_lessons_are_catalogued(setup: tuple[Practice, Path, Path]) -> None:
    fixture_practice, _, _ = setup
    root: Path = Path(__file__).resolve().parents[1]
    practice: Practice = Practice(root, fixture_practice.package)
    rows: list[dict[str, object]] = practice.catalog()['lessons']
    ready: set[str] = {str(row['id']) for row in rows if row['ready']}
    assert {'herald-nibiru-exercise', 'lucina-ash', 'lucina-droll'} <= ready


def test_runtime_marker_and_assets_are_required(setup: tuple[Practice, Path, Path]) -> None:
    practice, _, _ = setup
    assert practice.package is not None
    for name in ('lesson-runtime-v2.txt', 'Data/script.zip', 'Data/locales/en-US/cards.cdb'):
        path: Path = practice.package / name
        data: bytes = path.read_bytes()
        path.unlink()
        assert practice.catalog()['lessons'][0]['ready'] is False
        with pytest.raises(PracticeError) as error:
            practice.launch('herald-nibiru-exercise', 1)
        assert error.value.status == 503
        path.write_bytes(data)


def test_all_repository_lessons_parse_and_match_catalog(setup: tuple[Practice, Path, Path]) -> None:
    from yugioh_tools.lessons import parse_lesson

    fixture_practice, _, _ = setup
    root: Path = Path(__file__).resolve().parents[1]
    files: list[Path] = [root / 'engine/mdpro3/examples/herald-nibiru.ygolesson', *sorted((root / 'data/practice').rglob('*.ygolesson'))]
    manifest: dict[str, object] = json.loads((root / 'data/practice/native.json').read_text())
    entries: dict[str, dict[str, object]] = {entry['id']: entry for entry in manifest['lessons']}
    rows: list[dict[str, object]] = Practice(root, fixture_practice.package).catalog()['lessons']
    ids: set[str] = set()
    for path in files:
        document = parse_lesson(path.read_bytes())
        assert document.id not in ids
        ids.add(document.id)
        assert path.stem == document.id or document.id == 'herald-nibiru-exercise'
        row: dict[str, object] = next(row for row in rows if row['id'] == document.id)
        entry: dict[str, object] | None = entries.get(document.id)
        if entry is not None:
            assert entry['revision'] == document.revision
            assert entry['sha256'] == hashlib.sha256(path.read_bytes()).hexdigest()
        assert row['ready'] is (entry is not None and path.parent == root / 'data/practice' or document.id == 'herald-nibiru-exercise')
    assert set(entries) <= ids


def test_missing_or_mismatched_validation_blocks_launch(setup: tuple[Practice, Path, Path]) -> None:
    practice, _, _ = setup
    evidence: Path = practice.root / 'data/practice/validation/herald-nibiru-exercise/1.json'
    data: dict[str, object] = json.loads(evidence.read_text())
    evidence.unlink()
    assert practice.catalog()['lessons'][0]['ready'] is False
    with pytest.raises(PracticeError):
        practice.launch('herald-nibiru-exercise', 1)
    data['variants'] = {'wrong': 'passed'}
    evidence.write_text(json.dumps(data))
    assert practice.catalog()['lessons'][0]['ready'] is False


def test_art_evidence_and_files_must_match_setup(setup: tuple[Practice, Path, Path]) -> None:
    practice, _, _ = setup
    assert practice.package is not None
    evidence: Path = practice.root / 'data/practice/validation/herald-nibiru-exercise/1.json'
    data: dict[str, object] = json.loads(evidence.read_text())
    art: list[int] = data['art']
    (practice.package / 'Art' / f'{art[0]}.jpg').unlink()
    assert practice.catalog()['lessons'][0]['ready'] is False
    (practice.package / 'Art' / f'{art[0]}.jpg').touch()
    art.pop()
    evidence.write_text(json.dumps(data))
    assert practice.catalog()['lessons'][0]['ready'] is False


def test_failed_variant_blocks_catalog_and_launch(setup: tuple[Practice, Path, Path]) -> None:
    practice, _, _ = setup
    evidence: Path = practice.root / 'data/practice/validation/herald-nibiru-exercise/1.json'
    data: dict[str, object] = json.loads(evidence.read_text())
    variants: dict[str, object] = data['variants']
    variants['early'] = {'status': 'failed', 'outcome': 'Early route failed.'}
    evidence.write_text(json.dumps(data))
    row: dict[str, object] = practice.catalog()['lessons'][0]
    assert row['ready'] is False
    assert 'failed' in row['reason'].lower()
    with pytest.raises(PracticeError):
        practice.launch('herald-nibiru-exercise', 1)


@pytest.mark.parametrize('parent', [False, True])
def test_symlinked_evidence_blocks_launch(setup: tuple[Practice, Path, Path], tmp_path: Path, parent: bool) -> None:
    practice, _, _ = setup
    evidence: Path = practice.root / 'data/practice/validation/herald-nibiru-exercise/1.json'
    if parent:
        moved: Path = tmp_path / 'external-evidence'
        evidence.parent.rename(moved)
        evidence.parent.symlink_to(moved, target_is_directory=True)
    else:
        moved = tmp_path / 'external.json'
        evidence.rename(moved)
        evidence.symlink_to(moved)
    assert practice.catalog()['lessons'][0]['ready'] is False
    with pytest.raises(PracticeError):
        practice.launch('herald-nibiru-exercise', 1)


def test_symlinked_manifest_fails_closed(setup: tuple[Practice, Path, Path], tmp_path: Path) -> None:
    practice, _, _ = setup
    manifest: Path = practice.root / 'data/practice/native.json'
    moved: Path = tmp_path / 'external-manifest.json'
    manifest.rename(moved)
    manifest.symlink_to(moved)
    with pytest.raises(ValueError):
        practice.catalog()
    with pytest.raises(ValueError):
        practice.launch('herald-nibiru-exercise', 1)


def test_invalid_evidence_files_fail_closed(setup: tuple[Practice, Path, Path]) -> None:
    practice, _, _ = setup
    evidence: Path = practice.root / 'data/practice/validation/herald-nibiru-exercise/1.json'
    evidence.write_bytes(b' ' * 1048577)
    assert practice.catalog()['lessons'][0]['ready'] is False
    evidence.unlink()
    evidence.symlink_to(evidence.name)
    assert practice.catalog()['lessons'][0]['ready'] is False
    with pytest.raises(PracticeError):
        practice.launch('herald-nibiru-exercise', 1)
