import json
import sqlite3
import subprocess
from pathlib import Path

import pytest
from test_duel_core import complete_omega_database, make_database, make_root

from yugioh_tools.duel import load_gameplay_cards, load_setups
from yugioh_tools.duel.core import CardSource, Duel, read_cards, resolve_source
from yugioh_tools.duel.lessons import Lesson

ROOT: Path = Path(__file__).resolve().parents[1]


def test_real_recorded_replays() -> None:
    import hashlib
    import json
    from tempfile import TemporaryDirectory

    from yugioh_tools.duel.lessons import RecordingError, load_lessons

    lessons: dict[str, Lesson] = load_lessons()
    source: CardSource = resolve_source(ROOT)
    assert all(lesson.fingerprint['worker'] == hashlib.sha256((ROOT / 'native/duel/worker.cpp').read_bytes()).hexdigest() for lesson in lessons.values())
    with TemporaryDirectory() as temporary:
        directory = Path(temporary)
        (directory / 'setup.json').write_bytes((ROOT / 'data/duel/setup.json').read_bytes())
        altered = lessons['lucina-ash'].model_dump(mode='json')
        altered['fingerprint'][f'{source.provider}_rows'] = '0' * 64
        (directory / 'lucina-ash.json').write_text(json.dumps(altered))
        with pytest.raises(RecordingError, match='fingerprint'):
            load_lessons(directory)
    assert set(lessons) == {'lucina-medius', 'lucina-ash', 'lucina-droll'}
    assert_recorded_replays(lessons)


def assert_recorded_replays(lessons: dict[str, Lesson]) -> None:
    from yugioh_tools.duel.core import Event
    from yugioh_tools.duel.lessons import equivalent, match

    setups = load_setups(ROOT / 'data/duel/setup.json')
    for lesson_id, lesson in lessons.items():
        traces: list[list[tuple[str, str, dict[str, object]]]] = []
        event_traces: list[list[tuple[Event, ...]]] = []
        for _ in range(2):
            trace: list[tuple[str, str, dict[str, object]]] = []
            event_trace: list[tuple[Event, ...]] = []
            endpoint_events: list[Event] = []
            endpoint_started: bool = False
            with Duel(setups[lesson.setup]) as duel:
                frame = duel.start()
                event_trace.append(frame.events)
                for decision in lesson.decisions:
                    assert frame.prompt is not None
                    assert (frame.prompt.actor, frame.prompt.kind) == (decision.actor, decision.kind)
                    choice = match(decision, frame)
                    assert duel.confirm(frame.prompt.id, choice.picks) == choice
                    option = next(option for option in frame.prompt.options if option.id == choice.picks[0])
                    trace.append((frame.prompt.actor, frame.prompt.kind, option.model_dump(exclude={'id'})))
                    if frame.prompt.kind == 'yes_no' and option.action == 'yes':
                        assert all(getattr(option, field) is not None for field in ('controller', 'location', 'sequence', 'position'))
                        other = option.model_copy(update={'id': 'other-copy', 'sequence': option.sequence + 1})
                        changed = frame.model_copy(update={'prompt': frame.prompt.model_copy(update={'options': frame.prompt.options + (other,)})})
                        assert match(decision, changed).options == (option,)
                        assert not equivalent(decision, choice.model_copy(update={'picks': (other.id,), 'options': (other,)}), changed)
                    if option.action in ('activate', 'yes') and option.card_id == {'lucina-medius': 31822037, 'lucina-ash': 14558127, 'lucina-droll': 94145021}[lesson_id]:
                        endpoint_started = True
                    if lesson_id == 'lucina-droll' and option.card_id == 94145021 and option.action == 'activate':
                        assert any(card.card_id == 12375297 and card.controller == 0 and card.location == 2 for card in frame.board)
                    frame = duel.submit(choice)
                    event_trace.append(frame.events)
                    if endpoint_started:
                        endpoint_events.extend(frame.events)
                assert frame.prompt is not None
                if lesson_id == 'lucina-medius':
                    assert any(event.message_id == 50 and event.card_id == 90875418 and event.previous.location == 1 and event.current.location == 2 for event in endpoint_events)
                    assert any(event.message_id == 73 and event.chain_link == 1 for event in endpoint_events)
                    assert any(card.card_id == 12375297 and card.location == 16 for card in frame.board)
                    assert any(card.card_id == 90875418 and card.location == 2 for card in frame.board)
                elif lesson_id == 'lucina-ash':
                    assert any(event.message_id == 50 and event.card_id == 14558127 and event.current.location == 16 for event in endpoint_events)
                    assert any(event.message_id == 76 and event.chain_link == 1 for event in endpoint_events)
                    assert any(event.message_id == 73 and event.chain_link == 2 for event in endpoint_events)
                    assert not any(card.card_id == 12375297 and card.controller == 0 and card.location == 2 for card in frame.board)
                else:
                    assert any(event.message_id == 50 and event.card_id == 94145021 and event.current.location == 16 for event in endpoint_events)
                    assert any(event.message_id == 73 and event.chain_link == 1 for event in endpoint_events)
                    assert any(card.card_id == 12375297 and card.controller == 0 and card.location == 2 for card in frame.board)
            traces.append(trace)
            event_traces.append(event_trace)
        assert traces[0] == traces[1]
        assert event_traces[0] == event_traces[1]


def test_series_translation_preserves_raw_rows_and_rejects_drift() -> None:
    from yugioh_tools.duel.core import CoreError, translate_series

    ids: set[int] = {13597785, 12375297, 85976588, 31822037, 5914858, 36709484, 48739627, 97556336, 90875418}
    source: CardSource = resolve_source(ROOT)
    if source.provider != 'omega':
        pytest.skip('Omega-specific series translation')
    raw = load_gameplay_cards(source.files[0], ids)
    translated = translate_series(raw)
    assert raw[12375297].setcodes == (0x1d8, 0x1ce)
    assert translated[12375297].setcodes == (0x1d0, 0x1c6)
    assert translated[90875418].setcodes == (0x1df, 0x1c6, 0x1d7)
    assert translated[13597785].attack == raw[13597785].attack
    drifted = raw.copy()
    drifted[13597785] = raw[13597785].model_copy(update={'setcodes': (0x1d9,)})
    with pytest.raises(CoreError, match='drift'):
        translate_series(drifted)


@pytest.mark.parametrize('setup_id', ['lucina-medius', 'lucina-ash', 'lucina-droll'])
def test_duel_exposes_first_priority_prompt(setup_id: str) -> None:
    from yugioh_tools.duel.core import Duel

    setup = load_setups(ROOT / 'data/duel/setup.json')[setup_id]
    with Duel(setup) as duel:
        frame = duel.start()
        assert frame.prompt is not None
        assert frame.prompt.kind == 'chain'
        assert frame.prompt.actor in ('player', 'opponent')
        assert frame.prompt.options


@pytest.mark.parametrize('setup_id', ['lucina-medius', 'lucina-ash', 'lucina-droll'])
def test_lucina_center_and_search(setup_id: str) -> None:
    from yugioh_tools.duel.core import Duel, InvalidChoice

    setup = load_setups(ROOT / 'data/duel/setup.json')[setup_id]
    with Duel(setup) as duel:
        frame = duel.start()
        old_id: str = frame.prompt.id
        with pytest.raises(InvalidChoice):
            duel.confirm(old_id, ('not-an-option',))
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        with pytest.raises(InvalidChoice):
            duel.confirm(old_id, ('pass',))
        lucina = next(o for o in frame.prompt.options if o.card_id == 13597785 and o.action == 'special_summon')
        frame = duel.submit(duel.confirm(frame.prompt.id, (lucina.id,)))
        if frame.prompt.kind == 'zone':
            center = next(o for o in frame.prompt.options if o.controller == 0 and o.location == 4 and o.sequence == 2)
            frame = duel.submit(duel.confirm(frame.prompt.id, (center.id,)))
        if frame.prompt.kind == 'position':
            attack = next(o for o in frame.prompt.options if o.position == 1)
            frame = duel.submit(duel.confirm(frame.prompt.id, (attack.id,)))
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        assert any(o.card_id == 13597785 and o.action == 'activate' for o in frame.prompt.options)


@pytest.mark.parametrize('action', ['summon', 'set_monster'])
def test_alternate_normal_summon_veiler_continues_to_end_turn(action: str) -> None:
    from yugioh_tools.duel.core import Duel, Event, Frame, Option, Setup

    setup: Setup = load_setups(ROOT / 'data/duel/setup.json')['lucina-medius']
    with Duel(setup) as duel:
        frame: Frame = duel.start()
        while frame.prompt is not None and frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        assert frame.prompt is not None and frame.prompt.kind == 'idle'
        veiler: Option = next(option for option in frame.prompt.options if option.card_id == 97268402 and option.action == action)
        frame = duel.submit(duel.confirm(frame.prompt.id, (veiler.id,)))
        events: list[Event] = list(frame.events)
        if frame.prompt is not None and frame.prompt.kind == 'zone':
            zone: Option = next(option for option in frame.prompt.options if option.controller == 0 and option.location == 4)
            frame = duel.submit(duel.confirm(frame.prompt.id, (zone.id,)))
            events.extend(frame.events)
        while frame.prompt is not None and frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
            events.extend(frame.events)
        assert any(event.message_id == 50 and event.card_id == 97268402 and event.current is not None and event.current.location == 4 for event in events)
        assert any(card.card_id == 97268402 and card.controller == 0 and card.location == 4 and card.position == (8 if action == 'set_monster' else 1) for card in frame.board)
        if action == 'set_monster':
            assert any(event.message_id == 54 and event.card_id == 97268402 and event.current is not None and event.current.position == 8 for event in events)
            assert sum(card.card_id == 97268402 and card.controller == 0 and card.location == 4 for card in frame.board) == 1
        assert frame.prompt is not None and frame.prompt.kind == 'idle' and frame.prompt.actor == 'player'
        frame = duel.submit(duel.confirm(frame.prompt.id, ('end_phase',)))
        for _ in range(20):
            if frame.stop is not None:
                break
            assert frame.prompt is not None and frame.prompt.kind == 'chain'
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        assert frame.stop == 'turn_end'


def test_medius_peacock_synchro_fortuna() -> None:
    from yugioh_tools.duel.core import Duel

    setup = load_setups(ROOT / 'data/duel/setup.json')['lucina-medius']
    assert setup.auxiliary_ids == (27204312,)
    token = read_cards(resolve_source(ROOT), set(setup.auxiliary_ids))[27204312][0]
    assert (token.type, token.level, token.race, token.attribute) == (16401, 11, 256, 16)
    assert all(27204312 not in pile for player in (setup.player, setup.opponent) for pile in (player.opening_hand, player.main_deck_after_opening, player.extra_deck))
    with Duel(setup) as duel:
        frame = duel.start()
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        lucina = next(o for o in frame.prompt.options if o.card_id == 13597785 and o.action == 'special_summon')
        frame = duel.submit(duel.confirm(frame.prompt.id, (lucina.id,)))
        center = next(o for o in frame.prompt.options if o.controller == 0 and o.location == 4 and o.sequence == 2)
        frame = duel.submit(duel.confirm(frame.prompt.id, (center.id,)))
        attack = next(o for o in frame.prompt.options if o.position == 1)
        frame = duel.submit(duel.confirm(frame.prompt.id, (attack.id,)))
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        search = next(o for o in frame.prompt.options if o.card_id == 13597785 and o.action == 'activate')
        frame = duel.submit(duel.confirm(frame.prompt.id, (search.id,)))
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        peacock = next(o for o in frame.prompt.options if o.card_id == 12375297)
        frame = duel.submit(duel.confirm(frame.prompt.id, (peacock.id,)))
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        normal = next(o for o in frame.prompt.options if o.card_id == 12375297 and o.action == 'summon')
        frame = duel.submit(duel.confirm(frame.prompt.id, (normal.id,)))
        if frame.prompt.kind == 'zone':
            zone = next(o for o in frame.prompt.options if o.controller == 0 and o.location == 4 and o.sequence == 0)
            frame = duel.submit(duel.confirm(frame.prompt.id, (zone.id,)))
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        synchro = next(o for o in frame.prompt.options if o.card_id == 42302563 and o.action == 'special_summon')
        frame = duel.submit(duel.confirm(frame.prompt.id, (synchro.id,)))
        witnessed = list(frame.events)
        assert frame.prompt.kind == 'select_unselect'
        tuner = next(o for o in frame.prompt.options if o.card_id == 12375297 and o.action == 'select')
        frame = duel.submit(duel.confirm(frame.prompt.id, (tuner.id,)))
        witnessed.extend(frame.events)
        material = next(o for o in frame.prompt.options if o.card_id == 13597785 and o.action == 'select')
        frame = duel.submit(duel.confirm(frame.prompt.id, (material.id,)))
        witnessed.extend(frame.events)
        zone = next(o for o in frame.prompt.options if o.controller == 0 and o.location == 4 and o.sequence == 1)
        frame = duel.submit(duel.confirm(frame.prompt.id, (zone.id,)))
        witnessed.extend(frame.events)
        attack = next(o for o in frame.prompt.options if o.position == 1)
        frame = duel.submit(duel.confirm(frame.prompt.id, (attack.id,)))
        witnessed.extend(frame.events)
        peacock_triggered: bool = False
        declined_strelitzia: bool = False
        for _ in range(30):
            if frame.prompt.kind == 'chain':
                active = next((o for o in frame.prompt.options if o.card_id == 12375297 and o.action == 'activate'), None)
                if any(o.card_id == 42302563 and o.action == 'activate' for o in frame.prompt.options):
                    declined_strelitzia = True
                pick = active.id if active is not None else 'pass'
            elif frame.prompt.kind == 'yes_no':
                assert frame.prompt.options[0].card_id == 12375297
                peacock_triggered = True
                pick = 'yes'
            elif frame.prompt.kind == 'select_card':
                pick = next(o.id for o in frame.prompt.options if o.card_id == 85976588)
            else:
                break
            frame = duel.submit(duel.confirm(frame.prompt.id, (pick,)))
            witnessed.extend(frame.events)
        assert peacock_triggered and declined_strelitzia
        assert frame.prompt.kind == 'idle' and frame.prompt.actor == 'player'
        assert any(card.card_id == 85976588 and card.location == 2 for card in frame.board)
        assert any(card.card_id == 42302563 and card.location == 4 for card in frame.board)
        assert any(e.message_id == 50 and e.card_id == 85976588 and e.previous.location == 1 and e.current.location == 2 for e in witnessed)
        assert any(e.message_id == 73 and e.chain_link == 1 for e in witnessed)
        fortuna = next(o for o in frame.prompt.options if o.card_id == 85976588 and o.action == 'special_summon')
        frame = duel.submit(duel.confirm(frame.prompt.id, (fortuna.id,)))
        center = next(o for o in frame.prompt.options if o.controller == 0 and o.location == 4 and o.sequence == 2)
        frame = duel.submit(duel.confirm(frame.prompt.id, (center.id,)))
        attack = next(o for o in frame.prompt.options if o.position == 1)
        frame = duel.submit(duel.confirm(frame.prompt.id, (attack.id,)))
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        place = next(o for o in frame.prompt.options if o.card_id == 85976588 and o.action == 'activate')
        frame = duel.submit(duel.confirm(frame.prompt.id, (place.id,)))
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        rhapsodia = next(o for o in frame.prompt.options if o.card_id == 24092792)
        frame = duel.submit(duel.confirm(frame.prompt.id, (rhapsodia.id,)))
        if frame.prompt.kind == 'zone':
            slot = next(o for o in frame.prompt.options if o.controller == 0 and o.location == 8)
            frame = duel.submit(duel.confirm(frame.prompt.id, (slot.id,)))
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        assert any(c.card_id == 24092792 and c.location == 8 and c.position & 5 for c in frame.board)
        link = next(o for o in frame.prompt.options if o.card_id == 31822037 and o.action == 'special_summon')
        frame = duel.submit(duel.confirm(frame.prompt.id, (link.id,)))
        for card_id in (42302563, 85976588):
            material = next(o for o in frame.prompt.options if o.card_id == card_id and o.action == 'select')
            frame = duel.submit(duel.confirm(frame.prompt.id, (material.id,)))
        zone = next(o for o in frame.prompt.options if o.controller == 0 and o.location == 4 and o.sequence == 5)
        frame = duel.submit(duel.confirm(frame.prompt.id, (zone.id,)))
        link_events = list(frame.events)
        for _ in range(30):
            if frame.prompt.kind == 'chain':
                active = next((o for o in frame.prompt.options if o.card_id == 31822037 and o.action == 'activate'), None)
                pick = active.id if active else 'pass'
            elif frame.prompt.kind == 'yes_no':
                assert frame.prompt.options[0].card_id == 31822037
                assert (frame.prompt.options[0].controller, frame.prompt.options[0].location, frame.prompt.options[0].sequence) == (0, 4, 5)
                pick = 'yes'
            elif frame.prompt.kind == 'select_card':
                pick = next(o.id for o in frame.prompt.options if o.card_id == 90875418)
            else:
                break
            frame = duel.submit(duel.confirm(frame.prompt.id, (pick,)))
            link_events.extend(frame.events)
        assert any(e.message_id == 70 and e.card_id == 31822037 for e in link_events)
        assert any(e.message_id == 73 and e.chain_link == 1 for e in link_events)
        assert any(e.message_id == 50 and e.card_id == 90875418 and e.previous.location == 1 and e.current.location == 2 for e in link_events)
        assert any(c.card_id == 12375297 and c.location == 16 for c in frame.board)
        assert any(c.card_id == 90875418 and c.location == 2 for c in frame.board)


def test_medius_end_turn_stop() -> None:
    from yugioh_tools.duel.core import Duel

    setup = load_setups(ROOT / 'data/duel/setup.json')['lucina-medius']
    with Duel(setup) as duel:
        frame = duel.start()
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        frame = duel.submit(duel.confirm(frame.prompt.id, ('end_phase',)))
        for _ in range(20):
            if frame.stop is not None:
                break
            assert frame.prompt.kind == 'chain'
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        assert frame.stop == 'turn_end'
        assert duel.transport.process is None
        assert duel.transport.diagnostics is None
        assert duel.transport.temporary is None


def test_ash_negates_lucina_and_updates_private_board() -> None:
    from yugioh_tools.duel.core import Duel

    setup = load_setups(ROOT / 'data/duel/setup.json')['lucina-ash']
    with Duel(setup) as duel:
        frame = duel.start()
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        lucina = next(o for o in frame.prompt.options if o.card_id == 13597785 and o.action == 'special_summon')
        frame = duel.submit(duel.confirm(frame.prompt.id, (lucina.id,)))
        center = next(o for o in frame.prompt.options if o.controller == 0 and o.location == 4 and o.sequence == 2)
        frame = duel.submit(duel.confirm(frame.prompt.id, (center.id,)))
        attack = next(o for o in frame.prompt.options if o.position == 1)
        frame = duel.submit(duel.confirm(frame.prompt.id, (attack.id,)))
        assert any(card.card_id == 13597785 and card.location == 4 and card.sequence == 2 for card in frame.board)
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        search = next(o for o in frame.prompt.options if o.card_id == 13597785 and o.action == 'activate')
        frame = duel.submit(duel.confirm(frame.prompt.id, (search.id,)))
        ash = next(o for o in frame.prompt.options if o.card_id == 14558127 and o.action == 'activate')
        frame = duel.submit(duel.confirm(frame.prompt.id, (ash.id,)))
        events = list(frame.events)
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
            events.extend(frame.events)
        assert any(e.message_id == 50 and e.card_id == 14558127 and e.current.location == 16 for e in events)
        assert any(e.message_id == 76 and e.chain_link == 1 for e in events)
        assert any(e.message_id == 73 and e.chain_link == 2 for e in events)
        assert frame.prompt.kind == 'idle' and frame.prompt.actor == 'player'
        assert not any(card.card_id == 12375297 and card.controller == 0 and card.location == 2 for card in frame.board)


def test_droll_window_after_peacock_add() -> None:
    from yugioh_tools.duel.core import Duel

    setup = load_setups(ROOT / 'data/duel/setup.json')['lucina-droll']
    with Duel(setup) as duel:
        frame = duel.start()
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        lucina = next(o for o in frame.prompt.options if o.card_id == 13597785 and o.action == 'special_summon')
        frame = duel.submit(duel.confirm(frame.prompt.id, (lucina.id,)))
        center = next(o for o in frame.prompt.options if o.controller == 0 and o.location == 4 and o.sequence == 2)
        frame = duel.submit(duel.confirm(frame.prompt.id, (center.id,)))
        attack = next(o for o in frame.prompt.options if o.position == 1)
        frame = duel.submit(duel.confirm(frame.prompt.id, (attack.id,)))
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        search = next(o for o in frame.prompt.options if o.card_id == 13597785 and o.action == 'activate')
        frame = duel.submit(duel.confirm(frame.prompt.id, (search.id,)))
        while frame.prompt.kind == 'chain':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        peacock = next(o for o in frame.prompt.options if o.card_id == 12375297)
        frame = duel.submit(duel.confirm(frame.prompt.id, (peacock.id,)))
        while frame.prompt.kind == 'chain' and frame.prompt.actor != 'opponent':
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
        assert any(card.card_id == 12375297 and card.controller == 0 and card.location == 2 for card in frame.board)
        droll = next(o for o in frame.prompt.options if o.card_id == 94145021 and o.action == 'activate')
        frame = duel.submit(duel.confirm(frame.prompt.id, (droll.id,)))
        events = list(frame.events)
        for _ in range(20):
            if frame.prompt.kind != 'chain':
                break
            frame = duel.submit(duel.confirm(frame.prompt.id, ('pass',)))
            events.extend(frame.events)
        assert frame.prompt.kind == 'idle' and frame.prompt.actor == 'player'
        assert any(e.message_id == 50 and e.card_id == 94145021 and e.current.location == 16 for e in events)
        assert any(e.message_id == 73 and e.chain_link == 1 for e in events)
        assert any(card.card_id == 12375297 and card.controller == 0 and card.location == 2 for card in frame.board)
        print('Droll events:', [(e.message_id, e.card_id, e.chain_link) for e in events], 'next:', [(o.action, o.card_id) for o in frame.prompt.options])


@pytest.mark.parametrize('setup_id', ['lucina-medius', 'lucina-ash', 'lucina-droll'])
def test_worker_first_wait(setup_id: str) -> None:
    from yugioh_tools.duel.core import DuelTransport

    setup = load_setups(ROOT / 'data/duel/setup.json')[setup_id]
    with DuelTransport(setup, resolve_source(ROOT)) as duel:
        status, message = duel.start()
        assert status == 1
        offset: int = 0
        ids: list[int] = []
        while offset < len(message):
            assert offset + 4 <= len(message)
            size: int = int.from_bytes(message[offset:offset + 4], 'little')
            offset += 4
            assert size > 0 and offset + size <= len(message)
            ids.append(message[offset])
            offset += size
        assert ids == [40, 41, 2, 2, 16]
        print(f'{setup_id}: status={status}, message IDs={ids}')


@pytest.mark.parametrize('setup_id,opponent_card', [('lucina-medius', 97268402), ('lucina-ash', 14558127), ('lucina-droll', 94145021)])
def test_real_openings_and_gameplay_rows(setup_id: str, opponent_card: int) -> None:
    setup = load_setups(ROOT / 'data/duel/setup.json')[setup_id]
    assert setup.player.opening_hand == (13597785, 14558127, 42141493, 97268402, 59438930)
    assert setup.opponent.opening_hand[0] == opponent_card
    assert len(setup.player.main_deck_after_opening) == len(setup.opponent.main_deck_after_opening) == 40
    assert len(setup.player.extra_deck) == len(setup.opponent.extra_deck) == 15
    ids: set[int] = set(setup.player.opening_hand + setup.player.main_deck_after_opening + setup.player.extra_deck + setup.opponent.opening_hand + setup.opponent.main_deck_after_opening + setup.opponent.extra_deck)
    source: CardSource = resolve_source(ROOT)
    cards = {code: row[0] for code, row in read_cards(source, ids).items()}
    assert set(cards) == ids
    if source.provider == 'omega':
        assert cards[12375297].setcodes == (0x1d8, 0x1ce)
    assert (cards[13597785].level, cards[42302563].level) == (6, 7)
    assert (cards[31822037].level, cards[31822037].defense, cards[31822037].link_marker) == (2, 0, 130)


def test_transport_threaded_launch_avoids_preexec(monkeypatch: pytest.MonkeyPatch) -> None:
    from concurrent.futures import ThreadPoolExecutor

    from yugioh_tools.duel.core import DuelTransport, load_setups

    setup = load_setups(ROOT / "data/duel/setup.json")["lucina-medius"]
    source: CardSource = resolve_source(ROOT)
    original = subprocess.Popen
    launches: list[dict[str, object]] = []

    def checked_popen(*args: object, **kwargs: object) -> subprocess.Popen:
        launches.append(kwargs)
        assert kwargs.get("preexec_fn") is None
        return original(*args, **kwargs)

    monkeypatch.setattr(subprocess, "Popen", checked_popen)
    with DuelTransport(setup, source) as transport:
        with ThreadPoolExecutor(max_workers=1) as executor:
            status: int
            message: bytes
            status, message = executor.submit(transport.start).result(timeout=70)
        assert status == 1 and message
        assert launches


def test_bundle_check_rejects_missing_non_lucina_gameplay_row(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import importlib.util

    root: Path = make_root(tmp_path)
    database: Path = root / "cards.db"
    make_database(database)
    complete_omega_database(root, database)
    omitted: int = 14558127
    with sqlite3.connect(database) as connection:
        connection.execute('DELETE FROM datas WHERE id = ?', (omitted,))
        connection.execute('DELETE FROM texts WHERE id = ?', (omitted,))
    ids: set[int] = set().union(*(setup.required_ids() for setup in load_setups(root / 'data/duel/setup.json').values()))
    source: CardSource = CardSource('omega', (database,))
    assert omitted in ids
    assert set(read_cards(source, ids - {omitted})) == ids - {omitted}
    with pytest.raises(ValueError, match=f'unknown card {omitted}'):
        read_cards(source, ids)
    (root / "config.json").write_text(json.dumps({"database": str(database)}))
    spec = importlib.util.spec_from_file_location("duel_setup_candidate", ROOT / "scripts/setup_duel.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "ROOT", root)
    monkeypatch.setattr(module, "CACHE", root)
    lock: dict = json.loads((ROOT / "native/duel/lock.json").read_text())
    bundle: Path = (ROOT / ".cache/duel/current").resolve(strict=True)
    with pytest.raises((RuntimeError, ValueError), match=f"unknown card {omitted}"):
        module.check(bundle, lock)


def test_verified_candidate_rejects_invalid_worker(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import CoreError, DuelTransport, load_setups

    bundle: Path = tmp_path / "candidate"
    (bundle / "bin").mkdir(parents=True)
    (bundle / "scripts").mkdir()
    worker: Path = bundle / "bin/worker"
    worker.write_text("#!/bin/sh\nprintf 'not-json\\n'\n")
    worker.chmod(0o700)
    source: CardSource = resolve_source(ROOT)
    setup = load_setups(ROOT / "data/duel/setup.json")["lucina-medius"]
    with DuelTransport(setup, source) as transport:
        with pytest.raises(CoreError, match="invalid worker response"):
            transport._start_verified_bundle(bundle)
        assert transport.process is None


def test_bundle_check_rejects_missing_auxiliary_row(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import importlib.util

    root: Path = make_root(tmp_path)
    database: Path = root / "cards.db"
    make_database(database)
    complete_omega_database(root, database)
    with sqlite3.connect(database) as connection:
        connection.execute('DELETE FROM datas WHERE id = ?', (27204312,))
        connection.execute('DELETE FROM texts WHERE id = ?', (27204312,))
    ids: set[int] = set().union(*(setup.required_ids() for setup in load_setups(root / 'data/duel/setup.json').values()))
    source: CardSource = CardSource('omega', (database,))
    assert 27204312 in ids
    assert set(read_cards(source, ids - {27204312})) == ids - {27204312}
    with pytest.raises(ValueError, match='unknown card 27204312'):
        read_cards(source, ids)
    (root / "config.json").write_text(json.dumps({"database": str(database)}))
    spec = importlib.util.spec_from_file_location("duel_setup_auxiliary", ROOT / "scripts/setup_duel.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "ROOT", root)
    monkeypatch.setattr(module, "CACHE", root)
    lock: dict = json.loads((ROOT / "native/duel/lock.json").read_text())
    with pytest.raises((RuntimeError, ValueError), match="unknown card 27204312"):
        module.check((ROOT / ".cache/duel/current").resolve(strict=True), lock)
