"""Real-recording session acceptance checks."""

import http.client
import json
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path
from typing import Callable

import pytest

from yugioh_tools.duel.lessons import Decision, Lesson, load_lessons
from yugioh_tools.duel.session import Board, PromptOption, PublicPrompt, Session, View, Zone
from yugioh_tools.duel.core import Choice, Event, Frame, Option, Prompt


@pytest.mark.parametrize('lesson_id', ['lucina-medius', 'lucina-ash', 'lucina-droll'])
@pytest.mark.parametrize('mode', ['watch', 'practice'])
def test_session_opens_recorded_lesson(lesson_id: str, mode: str) -> None:
    from yugioh_tools.duel.session import Session

    lesson: Lesson = load_lessons()[lesson_id]
    session: Session = Session(lesson, mode)
    try:
        view: View = session.view()
        assert view.lessonId == lesson_id
        assert view.mode == mode
        assert view.step == 0
    finally:
        session.close()


@pytest.mark.parametrize('lesson_id', ['lucina-medius', 'lucina-ash', 'lucina-droll'])
def test_watch_replay_restart_and_seek(lesson_id: str) -> None:
    from yugioh_tools.duel.session import Command, Session

    session: Session = Session(load_lessons()[lesson_id], 'watch')
    try:
        opening: View = session.view()
        snapshots: list[View] = [opening]
        for step in range(1, opening.total + 1):
            current: View = session.apply(Command(action='next'))
            assert current.step == step
            snapshots.append(current)
        assert current.state == 'complete'
        assert current.message
        public_cards: set[int] = {card.id for zone in current.board.zones for card in zone.cards}
        if lesson_id == 'lucina-medius':
            assert 90875418 in public_cards
        elif lesson_id == 'lucina-ash':
            assert 14558127 in public_cards
            assert 12375297 not in public_cards
        else:
            assert 94145021 in public_cards
            assert 12375297 in public_cards
        assert session.apply(Command(action='seek', step=1)).board == snapshots[1].board
        assert session.view().history == snapshots[1].history
        assert session.apply(Command(action='seek', step=opening.total)).board == snapshots[-1].board
        assert session.view().history == snapshots[-1].history
        restarted: View = session.apply(Command(action='restart'))
        assert restarted.step == 0
        assert restarted.board == opening.board
        assert restarted.chain == []
        assert restarted.history == []
    finally:
        session.close()


def test_watch_recording_mismatch_is_incompatible() -> None:
    from yugioh_tools.duel.lessons import RecordingError
    from yugioh_tools.duel.session import Command, Session

    lesson: Lesson = load_lessons()['lucina-ash']
    altered: Lesson = lesson.model_copy(update={'fingerprint': {**lesson.fingerprint, 'worker': '0' * 64}})
    with pytest.raises(RecordingError, match='recording fingerprint mismatch'):
        Session(altered, 'watch')
    session: Session = Session(lesson, 'watch')
    try:
        opening: View = session.view()
        session.lesson = altered
        result: View = session.apply(Command(action='next'))
        assert result.state == 'incompatible'
        assert result.step == 0
        assert result.board == opening.board
    finally:
        session.close()


@pytest.mark.parametrize('lesson_id', ['lucina-medius', 'lucina-ash', 'lucina-droll'])
def test_practice_guided_real_outcome(lesson_id: str) -> None:
    from yugioh_tools.duel.lessons import match
    from yugioh_tools.duel.session import Command, Session

    session: Session = Session(load_lessons()[lesson_id], 'practice')
    try:
        view: View = session.view()
        for _ in range(100):
            if view.state != 'guided':
                break
            assert view.prompt is not None
            frame_prompt: Prompt | None = session.frame.prompt
            assert frame_prompt is not None
            decision_index: int = session.index + (1 if session.group_selected == {0} else 0)
            expected: Choice = match(session.lesson.decisions[decision_index], session.frame)
            index: int = next(i for i, option in enumerate(frame_prompt.options) if option.id == expected.picks[0])
            option: PromptOption = next(o for o in view.prompt.options if session.tokens[o.token] == session.frame.prompt.options[index].id)
            assert option.token != expected.picks[0]
            view = session.apply(Command(action='confirm', promptId=view.prompt.id, picks=(option.token,)))
        assert view.state == 'free'
        assert view.prompt is not None
        cards: set[int] = {card.id for zone in view.board.zones for card in zone.cards}
        assert {'lucina-medius': 90875418, 'lucina-ash': 14558127, 'lucina-droll': 94145021}[lesson_id] in cards
    finally:
        session.close()


def test_real_link_material_reverse_and_undo_stays_guided() -> None:
    from yugioh_tools.duel.lessons import match
    from yugioh_tools.duel.session import Command

    session: Session = Session(load_lessons()['lucina-medius'], 'practice')
    try:
        view: View = session.view()
        edits: list[tuple[str, int]] = [('select', 85976588), ('unselect', 85976588), ('select', 85976588), ('select', 42302563)]
        reached: bool = False
        for _ in range(120):
            if view.state != 'guided':
                break
            assert view.prompt is not None and session.frame.prompt is not None
            if session.frame.prompt.kind == 'select_unselect' and any(option.card_id == 85976588 and option.action == 'select' for option in session.frame.prompt.options):
                reached = True
                group_step: int = view.step
                for action, card_id in edits:
                    assert view.prompt is not None and session.frame.prompt is not None
                    option: Option = next(option for option in session.frame.prompt.options if option.action == action and option.card_id == card_id)
                    token: str = next(token for token, internal in session.tokens.items() if internal == option.id)
                    view = session.apply(Command(action='confirm', promptId=view.prompt.id, picks=(token,)))
                    assert view.state == 'guided'
                    assert view.step == group_step + (2 if (action, card_id) == edits[-1] else 0)
                assert view.prompt is not None and view.prompt.kind == 'zone'
                break
            decision_index: int = session.index + (1 if session.group_selected == {0} else 0)
            expected: Choice = match(session.lesson.decisions[decision_index], session.frame)
            token = next(token for token, internal in session.tokens.items() if internal == expected.picks[0])
            view = session.apply(Command(action='confirm', promptId=view.prompt.id, picks=(token,)))
        assert reached
        for _ in range(80):
            if view.state != 'guided':
                break
            assert view.prompt is not None
            expected = match(session.lesson.decisions[session.index], session.frame)
            token = next(token for token, internal in session.tokens.items() if internal == expected.picks[0])
            view = session.apply(Command(action='confirm', promptId=view.prompt.id, picks=(token,)))
        assert view.state == 'free' and session.outcome_verified()
    finally:
        session.close()


def test_practice_deviation_continue_to_turn_end() -> None:
    from yugioh_tools.duel.session import Command, Session

    session: Session = Session(load_lessons()['lucina-medius'], 'practice')
    try:
        view: View = session.view()
        assert view.prompt is not None
        while view.prompt.kind == 'chain':
            option: PromptOption | None = next(option for option in view.prompt.options if option.label == 'Pass')
            view = session.apply(Command(action='confirm', promptId=view.prompt.id, picks=(option.token,)))
            assert view.prompt is not None
        option = next(option for option in view.prompt.options if option.card is not None and option.card.id == 97268402 and option.label.startswith('Summon'))
        before: Board = view.board
        paused: View = session.apply(Command(action='confirm', promptId=view.prompt.id, picks=(option.token,)))
        assert paused.state == 'deviation' and paused.prompt is None and paused.board == before
        view = session.apply(Command(action='continue'))
        assert view.state == 'free'
        for _ in range(100):
            if view.state == 'ended':
                break
            assert view.prompt is not None
            option = next((o for o in view.prompt.options if o.label == 'End phase'), None)
            option = option or next((o for o in view.prompt.options if o.label == 'Pass'), None)
            option = option or next((o for o in view.prompt.options if o.label.startswith('Zone')), None)
            assert option is not None
            view = session.apply(Command(action='confirm', promptId=view.prompt.id, picks=(option.token,)))
        assert view.state == 'ended'
    finally:
        session.close()


def test_practice_does_not_report_unobserved_outcome() -> None:
    from yugioh_tools.duel.lessons import match
    from yugioh_tools.duel.session import Command, Session

    lesson: Lesson = load_lessons()['lucina-ash']
    lesson = lesson.model_copy(update={'completion': {**lesson.completion, 'resolved_chain_link': 9}})
    session: Session = Session(lesson, 'practice')
    try:
        view: View = session.view()
        for _ in range(100):
            if view.state != 'guided':
                break
            assert view.prompt is not None and session.frame.prompt is not None
            choice: Choice = match(lesson.decisions[session.index], session.frame)
            index: int = next(i for i, option in enumerate(session.frame.prompt.options) if option.id == choice.picks[0])
            view = session.apply(Command(action='confirm', promptId=view.prompt.id, picks=(next(o for o in view.prompt.options if session.tokens[o.token] == session.frame.prompt.options[index].id).token,)))
        assert view.state == 'free'
        assert 'did not' in view.message
    finally:
        session.close()


@pytest.mark.parametrize('lesson_id', ['lucina-ash', 'lucina-droll'])
def test_practice_opponent_trigger_after_deviation(lesson_id: str) -> None:
    from yugioh_tools.duel.session import Command, Session

    session: Session = Session(load_lessons()[lesson_id], 'practice')
    try:
        view: View = session.view()
        from yugioh_tools.duel.lessons import Selection
        assert view.prompt is not None and session.frame.prompt is not None
        alternative: Option = next(option for option in session.frame.prompt.options if option.action == 'activate')
        first: Decision = session.lesson.decisions[0].model_copy(update={'selection': Selection(**alternative.model_dump(exclude={'id'}))})
        session.lesson = session.lesson.model_copy(update={'decisions': (first,) + session.lesson.decisions[1:]})
        index: int = next(i for i, option in enumerate(session.frame.prompt.options) if option.action == 'pass')
        paused: View = session.apply(Command(action='confirm', promptId=view.prompt.id, picks=(next(o for o in view.prompt.options if session.tokens[o.token] == session.frame.prompt.options[index].id).token,)))
        assert paused.state == 'deviation'
        next_decision: int = 1
        view = session.apply(Command(action='continue'))
        cost_prompt_seen: bool = False
        for _ in range(80):
            if any(event.message_id == 50 and event.card_id == session.lesson.trigger['card_id'] and event.reason is not None and event.reason & 0x80 for event in session.events):
                if view.state == 'free' and view.prompt is not None:
                    cost_prompt_seen = True
            activations: list[int] = [i for i, event in enumerate(session.events) if event.message_id == 70 and event.card_id == session.lesson.trigger['card_id']]
            if activations and any(event.message_id == 74 for event in session.events[activations[-1]:]):
                break
            assert view.state == 'free' and view.prompt is not None
            while session.lesson.decisions[next_decision].actor != 'player':
                next_decision += 1
            selection: Selection = session.lesson.decisions[next_decision].selection
            options: tuple[Option, ...] = session.frame.prompt.options
            candidates: list[int] = [i for i, option in enumerate(options) if option.action == selection.action and (selection.card_id is None or option.card_id == selection.card_id)]
            assert candidates, (next_decision, selection, options)
            index = candidates[0]
            view = session.apply(Command(action='confirm', promptId=view.prompt.id, picks=(next(o for o in view.prompt.options if session.tokens[o.token] == session.frame.prompt.options[index].id).token,)))
            next_decision += 1
        assert sum(e.message_id == 70 and e.card_id == session.lesson.trigger['card_id'] for e in session.events) == 1
        assert cost_prompt_seen
        assert session.outcome_verified()
        assert view.state == 'free' and view.prompt is not None
        assert session.outcome_message() in view.message
    finally:
        session.close()


def test_practice_illegal_and_restart_pending() -> None:
    from yugioh_tools.duel.core import InvalidChoice
    from yugioh_tools.duel.session import Command, Session

    session: Session = Session(load_lessons()['lucina-medius'], 'practice')
    try:
        opening: View = session.view()
        assert opening.prompt is not None
        with pytest.raises(InvalidChoice):
            session.apply(Command(action='confirm', promptId=opening.prompt.id, picks=('invalid',)))
        assert session.view() == opening
        alternate: PromptOption = next(option for option in opening.prompt.options if option.label != 'Pass')
        paused: View = session.apply(Command(action='confirm', promptId=opening.prompt.id, picks=(alternate.token,)))
        assert paused.state == 'deviation' and paused.prompt is None
        assert paused.board == opening.board and paused.chain == opening.chain
        restarted: View = session.apply(Command(action='restart'))
        assert restarted.state == 'guided' and restarted.step == 0
        assert restarted.board == opening.board and restarted.chain == []
        assert restarted.prompt is not None and restarted.prompt.id != opening.prompt.id
        with pytest.raises(ValueError):
            session.apply(Command(action='continue'))
    finally:
        session.close()


from yugioh_tools.duel.core import BoardCard


def test_own_facedown_card_is_inspectable_without_revealing_opponent() -> None:
    session: Session = Session(load_lessons()['lucina-medius'], 'practice')
    try:
        session.frame = session.frame.model_copy(update={'board': session.frame.board + (
            BoardCard(instance_id='own-set', card_id=97268402, controller=0, location=4, sequence=0, position=8),
            BoardCard(instance_id='opponent-set', card_id=14558127, controller=1, location=4, sequence=0, position=8),
        )})
        board: Board = session.view().board
        own: Zone = next(zone for zone in board.zones if zone.side == 0 and zone.location == 4 and zone.slot == 0)
        opponent: Zone = next(zone for zone in board.zones if zone.side == 1 and zone.location == 4 and zone.slot == 0)
        assert [card.id for card in own.cards] == [97268402]
        assert opponent.count == 1 and opponent.cards == []
    finally:
        session.close()


def test_search_options_do_not_expose_deck_sequence() -> None:
    from yugioh_tools.duel.core import Option, Prompt

    session: Session = Session(load_lessons()['lucina-medius'], 'practice')
    try:
        choices: tuple[Option, ...] = (
            Option(id='a', action='select', card_id=97268402, controller=0, location=1, sequence=0),
            Option(id='b', action='select', card_id=13597785, controller=0, location=1, sequence=1),
        )
        prompt: Prompt = Prompt(id='first', actor='player', kind='select_card', options=choices, constraints={'min': 1, 'max': 1})
        session.frame = session.frame.model_copy(update={'prompt': prompt})
        first: PublicPrompt | None = session.view().prompt
        session.frame = session.frame.model_copy(update={'prompt': prompt.model_copy(update={'id': 'second', 'options': tuple(reversed(choices))})})
        second: PublicPrompt | None = session.view().prompt
        assert first is not None and second is not None
        assert [o.card.id for o in first.options] == [o.card.id for o in second.options]
    finally:
        session.close()


def test_position_and_effect_options_have_distinct_labels() -> None:
    from yugioh_tools.duel.core import Option, Prompt

    session: Session = Session(load_lessons()['lucina-medius'], 'practice')
    try:
        choices: tuple[Option, ...] = (
            Option(id='a', action='position', card_id=13597785, position=1),
            Option(id='b', action='position', card_id=13597785, position=4),
        )
        prompt: Prompt = Prompt(id='position', actor='player', kind='position', options=choices, constraints={'min': 1, 'max': 1})
        session.frame = session.frame.model_copy(update={'prompt': prompt})
        projected: PublicPrompt | None = session.view().prompt
        assert projected is not None
        assert len({option.label for option in projected.options}) == 2
    finally:
        session.close()


def test_outcome_messages_describe_actual_effect() -> None:
    from yugioh_tools.duel.session import Command
    from yugioh_tools.duel.lessons import match

    lesson: Lesson = load_lessons()['lucina-ash']
    session: Session = Session(lesson, 'practice')
    try:
        view: View = session.view()
        while view.state == 'guided':
            assert view.prompt is not None and session.frame.prompt is not None
            choice: Choice = match(lesson.decisions[session.index], session.frame)
            token: str = next(token for token, internal in session.tokens.items() if internal == choice.picks[0])
            view = session.apply(Command(action='confirm', promptId=view.prompt.id, picks=(token,)))
        assert view.state == 'free'
        assert 'Ash Blossom' in view.message and 'search' in view.message.lower()
    finally:
        session.close()


def test_guided_opponent_trigger_requires_observed_activation() -> None:
    from yugioh_tools.duel.lessons import match
    from yugioh_tools.duel.session import Command

    lesson: Lesson = load_lessons()['lucina-ash']
    session: Session = Session(lesson, 'practice')
    original: Callable[[Choice], Frame] = session.duel.submit

    def without_activation(choice: Choice) -> Frame:
        frame: Frame = original(choice)
        events: tuple[Event, ...] = tuple(event for event in frame.events if not (event.message_id == 70 and event.card_id == 13597785))
        return frame.model_copy(update={'events': events})

    session.duel.submit = without_activation
    try:
        view: View = session.view()
        for _ in range(100):
            if view.state != 'guided':
                break
            assert view.prompt is not None
            choice: Choice = match(lesson.decisions[session.index], session.frame)
            token: str = next(token for token, internal in session.tokens.items() if internal == choice.picks[0])
            view = session.apply(Command(action='confirm', promptId=view.prompt.id, picks=(token,)))
        assert view.state == 'free'
        assert not any(event.message_id == 70 and event.card_id == 14558127 for event in session.events)
    finally:
        session.close()


def test_built_host_subprocess_smoke() -> None:
    root: Path = Path(__file__).resolve().parents[1]
    index: bytes = (root / 'web/dist/index.html').read_bytes()
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 8765))
    process: subprocess.Popen[bytes] = subprocess.Popen(
        [sys.executable, '-m', 'yugioh_tools.duel'], cwd=root,
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    try:
        deadline: float = time.monotonic() + 10
        while True:
            assert process.poll() is None, f'host exited: {process.returncode}'
            try:
                with socket.create_connection(('127.0.0.1', 8765), timeout=0.2):
                    break
            except OSError:
                assert time.monotonic() < deadline, 'host did not start in 10 seconds'
                time.sleep(0.05)
        connection: http.client.HTTPConnection = http.client.HTTPConnection('127.0.0.1', 8765, timeout=60)
        try:
            connection.request('GET', '/')
            response: http.client.HTTPResponse = connection.getresponse()
            assert response.status == 200
            assert response.read() == index
            connection.request('GET', '/api/duel/lessons')
            response = connection.getresponse()
            data: bytes = response.read()
            assert response.status == 200, (response.status, data)
            lessons: dict = json.loads(data)
            assert {item['id'] for item in lessons['lessons']} == {'lucina-medius', 'lucina-ash', 'lucina-droll'}
            headers: dict[str, str] = {'Content-Type': 'application/json', 'Origin': 'http://127.0.0.1:8765'}
            connection.request('POST', '/api/duel/sessions', json.dumps({'lessonId': 'lucina-medius', 'mode': 'watch'}), headers)
            response = connection.getresponse()
            data = response.read()
            assert response.status == 200, (response.status, data)
            view: dict = json.loads(data)
            connection.request('POST', '/api/duel/command', json.dumps({'sessionId': view['sessionId'], 'revision': view['revision'], 'action': 'next'}), headers)
            response = connection.getresponse()
            data = response.read()
            assert response.status == 200, (response.status, data)
            advanced: dict = json.loads(data)
            assert advanced['step'] == 1 and advanced['revision'] > view['revision']
            connection.request('POST', '/api/duel/command', json.dumps({'sessionId': advanced['sessionId'], 'revision': advanced['revision'], 'action': 'close'}), headers)
            response = connection.getresponse()
            data = response.read()
            assert response.status == 204, (response.status, data)
        finally:
            connection.close()
    finally:
        if process.poll() is None:
            process.send_signal(signal.SIGINT)
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)
