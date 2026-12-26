from pathlib import Path

import pytest

from yugioh_tools.lessons import LessonDocument, parse_lesson

FIXTURES: Path = Path(__file__).parent / 'fixtures' / 'lessons'


@pytest.mark.parametrize('path', sorted(FIXTURES.glob('*.ygolesson')), ids=lambda p: p.name)
def test_shared_fixture(path: Path) -> None:
    data: bytes = path.read_bytes()
    if path.name.startswith('invalid-'):
        with pytest.raises(ValueError):
            parse_lesson(data)
    else:
        doc: LessonDocument = parse_lesson(data)
        assert parse_lesson(doc.model_dump_json(by_alias=True).encode()).graph == doc.graph


@pytest.mark.parametrize('data', [b'\xff', b'[' * 33 + b']' * 33, b' ' * 1048577])
def test_wire_bounds(data: bytes) -> None:
    with pytest.raises(ValueError):
        parse_lesson(data)


def test_hint_references() -> None:
    import json
    data: dict = json.loads((FIXTURES / 'draft.ygolesson').read_text())
    data['hints'] = [{'node': 'first', 'prefix': ['missing'], 'answers': []}]
    with pytest.raises(ValueError):
        parse_lesson(json.dumps(data).encode())


def test_recording_work_boundary() -> None:
    import json
    data: dict = json.loads((FIXTURES / 'synthetic-playable.ygolesson').read_text())
    decision: dict = data['recording']['paths'][0]['decisions'][0]
    decision['choices'] = [{'action': 'pass'}] * 63
    data['recording']['paths'][0]['decisions'] = [{**decision, 'id': f'decision-{i}'} for i in range(128)]
    parse_lesson(json.dumps(data).encode())
    data['recording']['paths'][0]['decisions'][0] = {**decision, 'id': 'decision-0', 'choices': [{'action': 'pass'}] * 64}
    with pytest.raises(ValueError):
        parse_lesson(json.dumps(data).encode())


def test_escaped_duplicate_key() -> None:
    with pytest.raises(ValueError):
        parse_lesson(b'{"id": 1, "\\u0069d": 2}')


def test_activation_requires_intent() -> None:
    import json
    data: dict = json.loads((FIXTURES / 'draft.ygolesson').read_text())
    data['graph']['nodes'][0] = {'id': 'first', 'actor': 'player', 'action': 'activate'}
    with pytest.raises(ValueError):
        parse_lesson(json.dumps(data).encode())


def test_reject_unsafe_revision() -> None:
    import json
    data: dict = json.loads((FIXTURES / 'draft.ygolesson').read_text())
    data['revision'] = 9007199254740992
    with pytest.raises(ValueError):
        parse_lesson(json.dumps(data).encode())


def test_recording_setup_binding() -> None:
    import json
    data: dict = json.loads((FIXTURES / 'synthetic-playable.ygolesson').read_text())
    data['setup']['seed'] += 1
    with pytest.raises(ValueError):
        parse_lesson(json.dumps(data).encode())


def test_recording_variant_coverage() -> None:
    import json
    data: dict = json.loads((FIXTURES / 'synthetic-playable.ygolesson').read_text())
    data['graph']['variants'].append({'id': 'another', 'name': 'Another', 'root': 'first'})
    with pytest.raises(ValueError):
        parse_lesson(json.dumps(data).encode())


def test_direct_model_rejects_nonfinite_number() -> None:
    import json
    data: dict = json.loads((FIXTURES / 'draft.ygolesson').read_text())
    data['graph']['nodes'][0]['presentation']['x'] = float('inf')
    with pytest.raises(ValueError):
        LessonDocument.model_validate(data)
