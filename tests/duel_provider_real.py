"""Independent acceptance checks for the selected real duel provider."""

import hashlib
import json
import sqlite3
from pathlib import Path

from duel_real import assert_recorded_replays

from yugioh_tools.duel.core import (
    Choice,
    Duel,
    Frame,
    Setup,
    load_setups,
    read_cards,
    source_stamp,
)
from yugioh_tools.duel.lessons import (
    Catalog,
    Lesson,
    lesson_catalog,
    load_lessons,
    match,
    recording_fingerprint,
)
from yugioh_tools.duel.session import Command, Session, View

ROOT: Path = Path(__file__).resolve().parents[1]
EXPECTED: set[str] = {'lucina-medius', 'lucina-ash', 'lucina-droll'}
BASELINE: dict[str, str] = {
    'lucina-ash.json': '6897fe71facd5252fc51c4e2d084c14acc9d827c63ddc472eb96d275b93eb7db',
    'lucina-droll.json': 'e6957f8774e30bf728121fc49ba02c9bc269304d41dd44e1779ce09c3406a46d',
    'lucina-medius.json': '2fcc1c1a5b457dd3572dcbb4f4122693470ec5e6cfb19238ffec56e5e66345b2',
    'setup.json': '917853a921504564939f21f72b33618f11744fe87f2f2cb428863fd12f4f1272',
}
CANONICAL: dict[str, str] = {
    'lucina-ash.json': 'fa7bb9565594efa5f7fa9c1043840b4600f9a8007469372de8ddc601a6d07f16',
    'lucina-droll.json': 'ff699477e9aa1ade768e2281ee3722ee6cf501360910efb4d22400e4e18b2e44',
    'lucina-medius.json': 'daf9d63acbfee00f37fc558e8687a51328ef9fad8d66dc1751cfcd9ede990e90',
    'setup.json': '51ea635655770adb22e82bd69742950cadde602db2a22455d5032e4133cc8a7c',
}
OMEGA: str = 'da3bcf5b8534e9a9ec2ef0b91ebcd6c169664076163b92606fa109c497993def'


def test_provider_accepted() -> None:
    catalog: Catalog = lesson_catalog()
    assert catalog.provider == 'Ignis'
    assert set(catalog.playable) == EXPECTED
    assert set(load_lessons()) == EXPECTED


def test_provider_preflight() -> None:
    folder: Path = ROOT / 'data/duel'
    stamp = source_stamp(ROOT)
    assert stamp.source.provider == 'ignis'
    raw: dict[str, bytes] = {name: (folder / name).read_bytes() for name in BASELINE}
    for name, data in raw.items():
        if hashlib.sha256(data).hexdigest() != BASELINE[name]:
            document: dict = json.loads(data)
            if name != 'setup.json':
                document['fingerprint'].pop('ignis_rows', None)
            assert hashlib.sha256(json.dumps(document, sort_keys=True, separators=(',', ':')).encode()).hexdigest() == CANONICAL[name]
    lessons: dict[str, Lesson] = {name[:-5]: Lesson.model_validate_json(data) for name, data in raw.items() if name != 'setup.json'}
    setups: dict[str, Setup] = load_setups(folder / 'setup.json')
    assert set(lessons) == set(setups) == EXPECTED
    assert all(lesson.id == lesson.setup == key for key, lesson in lessons.items())
    ids: set[int] = set().union(*(setup.required_ids() for setup in setups.values()))
    assert len(ids) == 43 and 27204312 in ids
    assert set(read_cards(stamp.source, ids)) == ids
    inventories: list[set[int]] = []
    for path in stamp.source.files:
        with sqlite3.connect(path.as_uri() + '?mode=ro', uri=True) as connection:
            inventories.append(ids & {row[0] for row in connection.execute('SELECT id FROM datas')})
    assert len(inventories) == 2 and len(inventories[0]) == 37 and len(inventories[1] - inventories[0]) == 6
    print('43 IDs, 37 main, 6 release; complete data/text pairs')
    for lesson_id in sorted(lessons):
        lesson: Lesson = lessons[lesson_id]
        setup: Setup = setups[lesson.setup]
        fingerprint: dict[str, str] = recording_fingerprint(setup, stamp.source)
        assert lesson.fingerprint['omega_rows'] == OMEGA
        assert all(fingerprint[key] == lesson.fingerprint[key] for key in ('setup', 'lock', 'worker', 'scripts'))
        trigger_indices: list[int] = [index for index, decision in enumerate(lesson.decisions) if decision.actor == 'opponent' and decision.selection.action == 'activate' and decision.selection.card_id == lesson.trigger.get('card_id')]
        assert len(trigger_indices) == (0 if lesson_id == 'lucina-medius' else 1)
        print(f'{lesson_id} candidate={fingerprint["ignis_rows"]} trigger_index={trigger_indices}', flush=True)
        candidate: Lesson = lesson.model_copy(update={'fingerprint': {**lesson.fingerprint, 'ignis_rows': fingerprint['ignis_rows']}})
        traces: list[object] = []
        for run in range(2):
            trace: list[object] = []
            with Duel(setup, expected=stamp) as duel:
                frame: Frame = duel.start()
                for index, decision in enumerate(lesson.decisions):
                    assert frame.prompt is not None, f'{lesson_id} run {run + 1} decision {index}: missing prompt'
                    observed: tuple[str, str] = (frame.prompt.actor, frame.prompt.kind)
                    expected: tuple[str, str] = (decision.actor, decision.kind)
                    assert observed == expected, f'{lesson_id} run {run + 1} decision {index}: expected {expected}, observed {observed}'
                    try:
                        choice: Choice = match(decision, frame)
                    except ValueError as error:
                        raise AssertionError(f'{lesson_id} run {run + 1} decision {index}: {error}; prompt={frame.prompt}') from error
                    assert duel.confirm(frame.prompt.id, choice.picks) == choice
                    frame = duel.submit(choice)
                    trace.append((observed, tuple(option.model_dump(exclude={'id'}) for option in choice.options), frame.events))
                trace.append(tuple(card.model_dump(exclude={'instance_id'}) for card in frame.board))
            traces.append(trace)
            session: Session = Session(candidate, 'watch', expected=stamp, setup=setup)
            try:
                view: View = session.view()
                for _ in range(view.total):
                    view = session.apply(Command(action='next'))
                    assert view.state != 'incompatible', f'{lesson_id} run {run + 1} watch index {session.index}: {view.message}'
                assert session.index == len(lesson.decisions)
                assert view.state == 'complete' and session.outcome_verified()
                assert lesson_id == 'lucina-medius' or session.trigger_used
                trace.append((session.events, tuple(card.model_dump(exclude={'instance_id'}) for card in session.frame.board), session.trigger_used))
                print(f'{lesson_id} run={run + 1} decisions={session.index} trigger_used={session.trigger_used} outcome={view.state}', flush=True)
            finally:
                session.close()
        assert traces[0] == traces[1], f'{lesson_id}: nondeterministic trace'
        after: dict[str, str] = recording_fingerprint(setup, stamp.source)
        for key in ('setup', 'lock', 'worker', 'scripts', 'ignis_rows'):
            assert after[key] == fingerprint[key], f'{lesson_id}: fingerprint {key} changed: {fingerprint[key]} != {after[key]}'
        assert source_stamp(ROOT) == stamp
        assert {name: (folder / name).read_bytes() for name in BASELINE} == raw
        assert lesson.fingerprint['omega_rows'] == OMEGA
    assert_recorded_replays(lessons)
    assert source_stamp(ROOT) == stamp
    assert {name: (folder / name).read_bytes() for name in BASELINE} == raw
