import json
import os
import subprocess
from pathlib import Path

root: Path = Path(__file__).resolve().parents[3]
wrapper: Path = Path(os.environ['YGOTOOLS_MDPRO3_ROOT']) / 'validate-lesson'
here: Path = Path(__file__).resolve().parent

def validate(payload: bytes) -> dict[str, object]:
    result: subprocess.CompletedProcess[bytes] = subprocess.run([str(wrapper)], input=payload, capture_output=True, check=True, timeout=30)
    data: dict[str, object] = json.loads(result.stdout)
    return data

for path, expected in [(root / 'data/practice/lucina-ash.ygolesson', True), (root / 'data/practice/tutorial-lucina-peacock.ygolesson', True), (here / 'grant.json', True), (here / 'double-normal.json', False)]:
    data: dict[str, object] = validate(path.read_bytes())
    assert data['valid'] is expected, (path, data)
    print(path.name, data)

fixture: dict[str, object] = json.loads((root / 'data/practice/tutorial-lucina-peacock.ygolesson').read_text())
for field, value in [('effect', 'negate activation'), ('targets', ['lucina']), ('costs', ['lucina'])]:
    doc: dict[str, object] = json.loads(json.dumps(fixture))
    search: dict[str, object] = next(node for node in doc['graph']['nodes'] if node['id'] == 'search')
    search[field] = value
    data = validate(json.dumps(doc).encode())
    assert data['valid'] is False, (field, data)
    print('unsupported', field, data)

ash: dict[str, object] = json.loads((root / 'data/practice/lucina-ash.ygolesson').read_text())
wrong_target: dict[str, object] = json.loads(json.dumps(ash))
peacock: dict[str, object] = wrong_target['setup']['player']['main'].pop(1)
wrong_target['setup']['opponent']['main'].append(peacock)
wrong_actor: dict[str, object] = json.loads(json.dumps(ash))
wrong_actor['graph']['nodes'][0]['copy'] = 'interruption'
wrong_activation: dict[str, object] = json.loads(json.dumps(ash))
wrong_activation['graph']['nodes'][1]['copy'] = 'interruption'
for name, doc in [('opponent search target under Ash', wrong_target), ('opponent summon copy', wrong_actor), ('opponent activation copy', wrong_activation)]:
    data = validate(json.dumps(doc).encode())
    assert data['valid'] is False, (name, data)
    print(name, data)

siblings: dict[str, object] = json.loads((here / 'grant.json').read_text())
graph: dict[str, object] = siblings['graph']
graph['variants'].append({'id': 'invalid-sibling', 'name': 'Invalid sibling', 'root': 'bad-first'})
graph['nodes'].extend([
    {'id': 'bad-first', 'actor': 'player', 'action': 'summon', 'copy': 'mandragora', 'effect': 'normal', 'placement': 'any', 'position': 'faceup_attack'},
    {'id': 'bad-second', 'actor': 'player', 'action': 'summon', 'copy': 'castor', 'effect': 'normal', 'placement': 'any', 'position': 'faceup_attack'},
])
graph['edges'].append({'id': 'bad-edge', 'source': 'bad-first', 'target': 'bad-second', 'variants': ['invalid-sibling'], 'kind': 'continuation', 'order': 0})
data = validate(json.dumps(siblings).encode())
assert data['valid'] is False and 'invalid-sibling' in data['reason'], data
print('invalid sibling after valid variant', data)


reverse: dict[str, object] = json.loads(json.dumps(siblings))
reverse['graph']['variants'].reverse()
data = validate(json.dumps(reverse).encode())
assert data['valid'] is False and 'invalid-sibling' in data['reason'], data
print('invalid sibling before valid variant', data)

singles: dict[str, object] = json.loads((here / 'grant.json').read_text())
singles['graph']['edges'] = []
singles['graph']['variants'].append({'id': 'second', 'name': 'Second', 'root': 'normal'})
data = validate(json.dumps(singles).encode())
assert data['valid'] is True, data
print('independent single summons', data)

fork: dict[str, object] = json.loads(json.dumps(singles))
fork['graph']['variants'] = fork['graph']['variants'][:1]
fork['graph']['nodes'].append({**fork['graph']['nodes'][1], 'id': 'alternate'})
fork['graph']['edges'] = [
    {'id': 'a', 'source': 'summon', 'target': 'normal', 'variants': ['castor-summon-test'], 'kind': 'continuation', 'order': 0},
    {'id': 'b', 'source': 'summon', 'target': 'alternate', 'variants': ['castor-summon-test'], 'kind': 'continuation', 'order': 1},
]
data = validate(json.dumps(fork).encode())
assert data['valid'] is False, data
print('ambiguous same-variant fork', data)

variant_setup: dict[str, object] = json.loads(json.dumps(singles))
variant_setup['graph']['variants'][0]['setup'] = variant_setup['setup']
data = validate(json.dumps(variant_setup).encode())
assert data['valid'] is False, data
print('unsupported variant setup', data)

herald: dict[str, object] = json.loads((root / 'engine/mdpro3/examples/herald-nibiru.ygolesson').read_text())
data = validate(json.dumps(herald).encode())
assert data['valid'] is True, data
print('Herald and Nibiru variants', data)

for name, node_id, field, value in [
    ('wrong material', 'synchro', 'materials', ['effect-veiler', 'gilasaurus-one']),
    ('missing materials', 'synchro', 'materials', []),
    ('wrong tribute', 'early-negate', 'costs', ['effect-veiler']),
    ('missing tribute', 'early-negate', 'costs', []),
    ('forged pass', 'first-pass', 'choices', ['opponent-draw-filler']),
    ('wrong occurrence', 'early-nibiru', 'timing', {'after': 'synchro', 'event': 'summon', 'occurrence': 4, 'turn': 1, 'phase': 'main1', 'chain': 0}),
    ('missed window', 'early-nibiru', 'timing', {'after': 'gila-two', 'event': 'summon', 'occurrence': 5, 'turn': 1, 'phase': 'main1', 'chain': 0}),
    ('wrong timing event', 'early-nibiru', 'timing', {'after': 'synchro', 'event': 'activate', 'occurrence': 1, 'turn': 1, 'phase': 'main1', 'chain': 1}),
]:
    doc = json.loads(json.dumps(herald))
    node = next(item for item in doc['graph']['nodes'] if item['id'] == node_id)
    node[field] = value
    data = validate(json.dumps(doc).encode())
    assert data['valid'] is False, (name, data)
    print(name, data)

unavailable: dict[str, object] = json.loads(json.dumps(herald))
unavailable['setup']['opponent']['opening'] = ['opponent-draw-filler']
data = validate(json.dumps(unavailable).encode())
assert data['valid'] is False, ('unavailable Nibiru', data)
print('unavailable Nibiru', data)

data = validate(b'{"format":')
assert data == {'valid': False, 'reason': 'Invalid or unsupported lesson'}, data
print('malformed input', data)
