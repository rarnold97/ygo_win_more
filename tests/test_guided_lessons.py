import json
from pathlib import Path

from yugioh_tools.lessons import LessonDocument


def test_guided_routes() -> None:
    root: Path = Path('data/guided')
    guide: dict = json.loads(Path('data/guides/trif-medius.json').read_text())
    rows: list[dict] = [r for r in json.loads((root / 'index.json').read_text()) if r['guideId'] == guide['id']]
    assert {r['comboId'] for r in rows} == {c['id'] for c in guide['combos']}
    assert len({r['lessonId'] for r in rows}) == 4
    for row in rows:
        doc: dict = json.loads((root / (row['lessonId'] + '.ygolesson')).read_text())
        assert doc['id'] == row['lessonId'] and doc['setup']['rules'] == 'duelingbook-replay-v1'
        LessonDocument.model_validate(doc)
        nodes: list[dict] = doc['graph']['nodes']
        assert len(doc['graph']['variants']) == 1
        assert all(len(n['note']) <= 70 and n['presentation'].get('turn') == 1 for n in nodes)
        assert [(e['source'], e['target']) for e in doc['graph']['edges']] == [(a['id'], b['id']) for a, b in zip(nodes, nodes[1:])]
        assert nodes[0]['presentation']['card0'] == 13597785
        assert any(n['presentation'].get('to') == 'monster' and n['presentation'].get('code') == 13597785 for n in nodes)
        assert any(n['presentation'].get('to') for n in nodes)
        pieces: dict[int, tuple[int, str, int]] = {0: (0, 'hand', 0), 100: (1, 'hand', 0)}
        pieces.update({i: (0, 'deck', i) for i in range(1, 12)})
        pieces.update({i: (0, 'extra', i - 60) for i in range(60, 65)})
        for node in nodes:
            move: dict = node['presentation']
            if 'to' not in move:
                continue
            assert move['piece'] in pieces
            destination: tuple[int, str, int] = (move['side'], move['to'], move['slot'])
            if move['to'] in ('monster', 'spell'):
                assert destination not in pieces.values()
            pieces[move['piece']] = destination
            if move.get('code') == 85976588 and move['to'] == 'monster':
                assert pieces[2] == (0, 'monster', 2)
                assert pieces[60] == (0, 'monster', 1)
        if row['comboId'] == 'lucina-to-photon-lord':
            assert pieces[5][1] == 'grave'
            annotations: list[str] = [n['note'] for n in nodes if n['presentation'].get('annotation') is True]
            assert any('text-only' in note for note in annotations)
            assert any('Galaxy or Photon' in note for note in annotations)
            assert any('displayed' in note for note in annotations)
            assert pieces[63] == (0, 'monster', 5)
            assert pieces[64] == (0, 'monster', 4)
            assert pieces[11] == (0, 'monster', 3)
            assert pieces[3] == (0, 'spell', 0)
            assert pieces[10] == (0, 'spell', 5)
            assert any(n['presentation'].get('code') == 8165596 and 'Finite' in n['note'] and 'Corruption' in n['note'] for n in nodes)
        if row['lessonId'] == 'guided-lucina-to-theorealized-medius':
            assert any(n['presentation'].get('code') == 90875418 and n['presentation'].get('to') == 'hand' for n in nodes)
        if row['lessonId'] in ('guided-lucina-ash', 'guided-lucina-droll'):
            assert any(row['lessonId'].split('-')[-1].lower() in n['note'].lower() for n in nodes)
