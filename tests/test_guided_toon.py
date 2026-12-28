import json
from pathlib import Path

from yugioh_tools.lessons import LessonDocument


def test_guided_toon_routes() -> None:
    root: Path = Path('data/guided')
    guide: dict = json.loads(Path('data/guides/toon.json').read_text())
    cards: dict[int, dict] = {card['id']: card for card in json.loads(Path('data/cards.json').read_text())}
    rows: list[dict] = [row for row in json.loads((root / 'index.json').read_text()) if row['guideId'] == 'toon']
    assert {row['comboId'] for row in rows} == {combo['id'] for combo in guide['combos']}
    assert len(rows) == len(guide['combos'])
    assert all(row['lessonId'] == f"guided-toon-{row['comboId']}" for row in rows)
    for combo in guide['combos']:
        doc: dict = json.loads((root / f"guided-toon-{combo['id']}.ygolesson").read_text())
        LessonDocument.model_validate(doc)
        assert doc['id'] == f"guided-toon-{combo['id']}"
        assert doc['setup']['rules'] == 'duelingbook-replay-v1'
        assert doc['status'] == 'draft'
        assert doc['graph']['variants'][0]['root'] == 'n0'
        nodes: list[dict] = doc['graph']['nodes']
        assert all(any(step['action'] in node['presentation']['play'] for node in nodes) for step in combo['steps'])
        assert [(edge['source'], edge['target']) for edge in doc['graph']['edges']] == [(a['id'], b['id']) for a, b in zip(nodes, nodes[1:])]
        assert sum('to' in node['presentation'] for node in nodes) >= len(combo['steps'])
        first: dict = nodes[0]['presentation']
        hand: int = first['hand']
        assert first['card0'] == combo['starters'][0]
        assert first['deck0'] == len(doc['setup']['player']['main']) - hand
        assert first['extra0'] == len(doc['setup']['player']['extra'])
        codes: dict[int, int] = {i: card['passcode'] for i, card in enumerate(doc['setup']['player']['main'])}
        codes.update({60 + i: card['passcode'] for i, card in enumerate(doc['setup']['player']['extra'])})
        codes.update({100 + i: card['passcode'] for i, card in enumerate(doc['setup']['opponent']['main'])})
        assert all(any(outcome['usage'] in node['presentation']['play'] and outcome['follow_up'] in node['presentation']['play'] for node in nodes) for outcome in combo['outcomes'])
        pieces: dict[int, tuple[int, str, int]] = {}
        for side in (0, 1):
            pieces.update({side * 100 + i: (side, 'hand', i) for i in range(hand)})
            deck: int = first[f'deck{side}']
            pieces.update({side * 100 + hand + i: (side, 'deck', deck - 1 - i) for i in range(deck)})
            pieces.update({side * 100 + 60 + i: (side, 'extra', i) for i in range(first[f'extra{side}'])})
        for node in nodes:
            move: dict = node['presentation']
            if 'to' not in move:
                continue
            piece: int = move['piece']
            assert piece in pieces and 0 <= piece <= 174
            if 'code' in move:
                assert move['code'] == codes[piece]
                assert move['code'] == 60303245 or (move['code'] in cards and cards[move['code']]['name'])
            old: tuple[int, str, int] = pieces.pop(piece)
            if old[1] not in ('monster', 'spell'):
                pieces = {key: (side, zone, slot - 1 if side == old[0] and zone == old[1] and slot > old[2] else slot) for key, (side, zone, slot) in pieces.items()}
            zone: str = move['to']
            side: int = move['side']
            assert move['position'] in (1, 2, 4, 8)
            slot: int = move['slot'] if zone in ('monster', 'spell') else sum(1 for p in pieces.values() if p[:2] == (side, zone))
            assert zone not in ('monster', 'spell') or (0 <= slot <= (6 if zone == 'monster' else 5) and (side, zone, slot) not in pieces.values())
            pieces[piece] = (side, zone, slot)


def test_nervall_uses_correct_almiraj_passcode() -> None:
    doc: dict = json.loads(Path('data/guided/guided-toon-nervall.ygolesson').read_text())
    assert 60303245 in {card['passcode'] for card in doc['setup']['player']['extra']}
    almiraj_moves: list[dict] = [node['presentation'] for node in doc['graph']['nodes'] if 'Presentation: move Salamangreat Almiraj ' in node['presentation']['play']]
    assert len(almiraj_moves) == 2
    assert all(move['code'] == 60303245 for move in almiraj_moves)


def test_second_route_opponent_and_zones() -> None:
    doc: dict = json.loads(Path('data/guided/guided-toon-second.ygolesson').read_text())
    moves: list[dict] = [n['presentation'] for n in doc['graph']['nodes'] if 'to' in n['presentation']]
    assert [(m['to'], m['side']) for m in moves if m['piece'] == 100] == [('monster', 1), ('grave', 1)]
    assert [(m['piece'], m['slot']) for m in moves if m['to'] == 'monster' and m['side'] == 0] == [(1, 3), (3, 2), (4, 0), (6, 4)]


def test_tri_bridage_costs_are_presented() -> None:
    for route, required in [('toon-to-tri', {63, 7}), ('tri-to-toon', {63, 3})]:
        doc: dict = json.loads(Path(f'data/guided/guided-toon-{route}.ygolesson').read_text())
        moves: list[dict] = [n['presentation'] for n in doc['graph']['nodes'] if n['presentation'].get('to') == 'banished']
        assert required <= {move['piece'] for move in moves}


def test_other_toon_route_zones_and_fraktall_cost() -> None:
    for route, expected in [('pure', {0: 3, 6: 4, 7: 3}), ('world', {1: 3, 7: 3}), ('cat', {1: 3, 6: 2, 8: 4}), ('toon-to-tri', {0: 3, 6: 4, 7: 3})]:
        doc: dict = json.loads(Path(f'data/guided/guided-toon-{route}.ygolesson').read_text())
        for node in doc['graph']['nodes']:
            move: dict = node['presentation']
            if move.get('to') == 'monster' and move.get('piece') in expected:
                assert move['slot'] == expected[move['piece']]
    doc = json.loads(Path('data/guided/guided-toon-tri-to-toon.ygolesson').read_text())
    nodes: list[dict] = doc['graph']['nodes']
    cost_step: int = next(i for i, node in enumerate(nodes) if 'Kitt Special Summons Link-1 Snatchy' in node['presentation']['play'])
    summon: int = next(i for i, node in enumerate(nodes) if node['presentation'].get('piece') == 60 and node['presentation'].get('to') == 'monster')
    banish: int = next(i for i, node in enumerate(nodes) if node['presentation'].get('piece') == 0 and node['presentation'].get('to') == 'banished')
    assert cost_step < banish < summon


def test_affected_routes_endboards_and_cost_order() -> None:
    expected: dict[str, set[int]] = {
        'second': {45536531, 72921536, 8915275, 7293697, 53094821},
        'toon-to-tri': {33781156, 65711558, 99726621, 8915275, 7293697, 34298391, 53094821},
        'tri-to-toon': {65711558, 99726621, 8915275, 7293697, 34298391, 53094821},
    }
    for route, cards in expected.items():
        doc: dict = json.loads(Path(f'data/guided/guided-toon-{route}.ygolesson').read_text())
        board: dict[int, int] = {}
        opponent: dict[int, int] = {}
        nodes: list[dict] = doc['graph']['nodes']
        for node in nodes:
            move: dict = node['presentation']
            if 'to' not in move:
                continue
            zone: dict[int, int] = board if move['side'] == 0 else opponent
            zone.pop(move['piece'], None)
            if move['to'] in ('monster', 'spell'):
                zone[move['piece']] = move['code']
        assert set(board.values()) == cards
        assert not opponent
        if route != 'second':
            cost_pieces: set[int] = {63, 7} if route == 'toon-to-tri' else {63, 3}
            summon: int = next(i for i, node in enumerate(nodes) if node['presentation'].get('code') == 65711558 and node['presentation'].get('to') == 'monster')
            assert cost_pieces <= {node['presentation']['piece'] for node in nodes[:summon] if node['presentation'].get('to') == 'banished'}


def test_hud_and_box_resolution() -> None:
    for path in Path('data/guided').glob('guided-toon-*.ygolesson'):
        doc: dict = json.loads(path.read_text())
        nodes: list[dict] = doc['graph']['nodes']
        assert all(len(n['note']) <= 85 and '\n' not in n['note'] for n in nodes)
        assert all(n['presentation'].get('turn') == (2 if path.stem == 'guided-toon-second' else 1) for n in nodes)
        assert all(n['presentation'].get('annotation') is True for n in nodes if 'to' not in n['presentation'])
        for i, node in enumerate(nodes):
            p: dict = node['presentation']
            if p.get('code') == 8915275 and p.get('to') == 'banished':
                moves: list[dict] = [n['presentation'] for n in nodes[i+1:] if 'to' in n['presentation']]
                assert moves[0].get('code') == 34314989 and moves[0]['to'] == 'deck'
                assert moves[1].get('code') == 8915275 and moves[1]['to'] == 'monster'


def test_hidden_discards_and_kitt_normal() -> None:
    for route in ('nervall', 'kitt'):
        doc: dict = json.loads(Path(f'data/guided/guided-toon-{route}.ygolesson').read_text())
        moves: list[dict] = [n['presentation'] for n in doc['graph']['nodes'] if n['presentation'].get('to') == 'grave' and n['presentation'].get('piece') in (1, 2)]
        assert len(moves) == 2 and all('code' not in m for m in moves)
    doc = json.loads(Path('data/guided/guided-toon-kitt.ygolesson').read_text())
    moves = [n['presentation'] for n in doc['graph']['nodes'] if n['presentation'].get('piece') == 0]
    assert moves[0]['to'] == 'monster' and moves[1]['to'] == 'grave'
