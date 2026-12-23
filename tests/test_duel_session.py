"""Synthetic session boundary tests."""

import sqlite3
from pathlib import Path
from typing import Literal

import pytest

from yugioh_tools.duel.core import Choice, Frame, Prompt
from yugioh_tools.duel.lessons import Decision, Lesson
from yugioh_tools.duel.session import PublicPrompt, Session, View


@pytest.fixture(autouse=True)
def synthetic_recording_guard(monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.session as session_module
    from yugioh_tools.duel.core import CardSource, Setup

    verify = session_module.verify_recording
    def verify_if_setup(lesson: Lesson, setup: Setup | None, source: CardSource) -> None:
        if setup is not None:
            verify(lesson, setup, source)
    monkeypatch.setattr(session_module, 'verify_recording', verify_if_setup)


class SyntheticDuel:
    def __init__(self, database: Path, frames: list[Frame]) -> None:
        from types import SimpleNamespace
        from yugioh_tools.duel.core import CardSource
        self.transport = SimpleNamespace(database=database, source=CardSource('omega', (database,)))
        self.frames: list[Frame] = list(frames)
        self.submissions: list[Choice] = []

    def confirm(self, prompt_id: str, picks: tuple[str, ...]) -> Choice:
        from yugioh_tools.duel.core import Choice
        prompt: Prompt | None = self.current.prompt
        assert prompt is not None
        options: tuple = tuple(option for option in prompt.options if option.id in picks)
        return Choice(prompt_id=prompt_id, picks=picks, options=options)

    def submit(self, choice: Choice) -> Frame:
        self.submissions.append(choice)
        self.current = self.frames.pop(0)
        return self.current

    def close(self) -> None:
        pass


def synthetic_session(tmp_path: Path, mode: Literal['watch', 'practice'], decisions: list[Decision], frame: Frame, following: list[Frame], trigger: dict[str, object] | None = None) -> Session:
    database: Path = tmp_path / 'cards.db'
    connection: sqlite3.Connection = sqlite3.connect(database)
    connection.execute('CREATE TABLE texts (id INTEGER, name TEXT, desc TEXT)')
    connection.execute('CREATE TABLE datas (id INTEGER, alias INTEGER, setcode BLOB, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
    connection.executemany('INSERT INTO datas VALUES (?, 0, ?, 1, 0, 0, 1, 1, 1)', [(card_id, b'') for card_id in (13597785, 14558127, 1, 2)])
    connection.executemany('INSERT INTO texts VALUES (?, ?, ?)', [(13597785, 'Lucina', ''), (14558127, 'Ash', ''), (1, 'Target A', ''), (2, 'Target B', '')])
    connection.commit()
    connection.close()
    lesson: Lesson = Lesson.model_validate_json(Path('data/duel/lucina-ash.json').read_text())
    lesson = lesson.model_copy(update={'decisions': tuple(decisions), 'trigger': trigger or lesson.trigger})
    session: Session = Session.__new__(Session)
    session.lesson, session.mode = lesson, mode
    session.session_id, session.revision, session.closed = 'session', 0, False
    session.expected, session.duel_ready = None, True
    session.setup = None
    session.index, session.step = 0, 0
    session.state = 'watch' if mode == 'watch' else 'guided'
    session.history, session.chain, session.events = [], [], []
    session.message, session.pending = '', None
    session.public_prompt_id, session.internal_prompt_id, session.tokens = None, None, {}
    session.trigger_used, session.add_opportunity = False, False
    session.outcome_reported = False
    session.group_selected = set()
    session.duel = SyntheticDuel(database, following)
    session.frame = session.duel.current = frame
    return session


def test_synthetic_pending_after_cost_keeps_worker_and_chain(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import Event, Frame, Option, Prompt
    from yugioh_tools.duel.lessons import Decision, Selection
    from yugioh_tools.duel.session import Command

    options: tuple[Option, ...] = (Option(id='a', action='select', card_id=1, controller=0, location=4), Option(id='b', action='select', card_id=2, controller=0, location=4))
    frame: Frame = Frame(events=(), prompt=Prompt(id='target', actor='player', kind='select_card', options=options, constraints={'min': 1, 'max': 1}))
    finished: Frame = Frame(events=(Event(message_id=74, raw=b''),), prompt=None, stop='turn_end')
    decision: Decision = Decision(actor='player', kind='select_card', selection=Selection(action='select', card_id=1), missed_goal='Wrong target')
    session: Session = synthetic_session(tmp_path, 'practice', [decision], frame, [finished])
    session.chain = ['cost paid']
    before: View = session.view()
    token: str = next(token for token, internal in session.tokens.items() if internal == 'b')
    paused: View = session.apply(Command(action='confirm', promptId=before.prompt.id, picks=(token,)))
    assert paused.state == 'deviation' and paused.prompt is None
    assert session.duel.submissions == [] and paused.chain == ['cost paid']
    resumed: View = session.apply(Command(action='continue'))
    assert resumed.state == 'ended' and len(session.duel.submissions) == 1
    assert session.duel.submissions[0].picks == ('b',)


def test_synthetic_paid_cost_deviation_continues_to_actionable_prompt(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import Option
    from yugioh_tools.duel.lessons import Selection
    from yugioh_tools.duel.session import Command

    options: tuple[Option, ...] = (Option(id='a', action='select', card_id=1, controller=0, location=4), Option(id='b', action='select', card_id=2, controller=0, location=4))
    frame: Frame = Frame(events=(), prompt=Prompt(id='target', actor='player', kind='select_card', options=options, constraints={'min': 1, 'max': 1}))
    next_frame: Frame = Frame(events=(), prompt=Prompt(id='next', actor='player', kind='idle', options=(Option(id='end', action='end_phase'),), constraints={'min': 1, 'max': 1}))
    decision: Decision = Decision(actor='player', kind='select_card', selection=Selection(action='select', card_id=1))
    session: Session = synthetic_session(tmp_path, 'practice', [decision], frame, [next_frame])
    session.history = ['Cost paid']
    session.chain = ['Chain active']
    opening: PublicPrompt | None = session.view().prompt
    assert opening is not None
    token: str = next(token for token, internal in session.tokens.items() if internal == 'b')
    paused: View = session.apply(Command(action='confirm', promptId=opening.id, picks=(token,)))
    assert paused.state == 'deviation' and paused.prompt is None and not session.duel.submissions
    worker: SyntheticDuel = session.duel
    result: View = session.apply(Command(action='continue'))
    assert session.duel is worker and [choice.picks for choice in worker.submissions] == [('b',)]
    assert result.state == 'free' and result.prompt is not None and result.prompt.kind == 'idle'
    assert result.history[:len(paused.history)] == paused.history and result.chain == paused.chain


def test_group_non_recorded_choice_is_held(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import Option
    from yugioh_tools.duel.lessons import Selection
    from yugioh_tools.duel.session import Command

    options: tuple[Option, ...] = (Option(id='a', action='select', card_id=1), Option(id='b', action='select', card_id=2), Option(id='cancel', action='cancel'))
    frame: Frame = Frame(events=(), prompt=Prompt(id='group', actor='player', kind='select_unselect', options=options, constraints={'min': 1, 'max': 1}))
    decisions: list[Decision] = [Decision(actor='player', kind='select_unselect', selection=Selection(action='select', card_id=1)), Decision(actor='player', kind='select_unselect', selection=Selection(action='select', card_id=2)), Decision(actor='player', kind='zone', selection=Selection(action='zone'))]
    session: Session = synthetic_session(tmp_path, 'practice', decisions, frame, [])
    opening: PublicPrompt | None = session.view().prompt
    assert opening is not None
    token: str = next(token for token, internal in session.tokens.items() if internal == 'cancel')
    paused: View = session.apply(Command(action='confirm', promptId=opening.id, picks=(token,)))
    assert paused.state == 'deviation' and paused.prompt is None
    assert session.duel.submissions == [] and session.step == 0


def test_synthetic_watch_rejects_unobserved_trigger(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from yugioh_tools.duel.core import Frame, Option, Prompt
    from yugioh_tools.duel.lessons import Decision, Selection
    from yugioh_tools.duel.session import Command

    player: Frame = Frame(events=(), prompt=Prompt(id='p', actor='player', kind='chain', options=(Option(id='pass', action='pass'),), constraints={'min': 1, 'max': 1}))
    opponent: Frame = Frame(events=(), prompt=Prompt(id='o', actor='opponent', kind='chain', options=(Option(id='ash', action='activate', card_id=14558127),), constraints={'min': 1, 'max': 1}))
    end: Frame = Frame(events=(), prompt=None, stop='turn_end')
    decisions: list[Decision] = [Decision(actor='player', kind='chain', selection=Selection(action='pass')), Decision(actor='opponent', kind='chain', selection=Selection(action='activate', card_id=14558127))]
    session: Session = synthetic_session(tmp_path, 'watch', decisions, player, [opponent, end])
    monkeypatch.setattr('yugioh_tools.duel.session.verify_recording', lambda lesson, setup, source: None)
    result: View = session.apply(Command(action='next'))
    assert result.state == 'incompatible'
    assert len(session.duel.submissions) == 1


def test_synthetic_countered_trigger_is_not_success(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import Event, Frame, Location

    frame: Frame = Frame(events=(), prompt=None)
    session: Session = synthetic_session(tmp_path, 'watch', [], frame, [])
    session.events = [
        Event(message_id=70, raw=b'', card_id=14558127, chain_link=2),
        Event(message_id=50, raw=b'', card_id=14558127, current=Location(controller=1, location=16, sequence=0, position=1)),
        Event(message_id=76, raw=b'', chain_link=1),
        Event(message_id=76, raw=b'', chain_link=2),
        Event(message_id=73, raw=b'', chain_link=2),
        Event(message_id=74, raw=b''),
    ]
    assert not session.outcome_verified()
    session.events = session.events[:1]
    assert not session.outcome_verified()


def test_synthetic_forced_opponent_never_gets_passed(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import Frame, Option, Prompt
    from yugioh_tools.duel.lessons import Decision, Selection
    from yugioh_tools.duel.session import Command

    player: Frame = Frame(events=(), prompt=Prompt(id='p', actor='player', kind='chain', options=(Option(id='pass', action='pass'),), constraints={'min': 1, 'max': 1}))
    forced: Frame = Frame(events=(), prompt=Prompt(id='o', actor='opponent', kind='chain', options=(Option(id='forced', action='activate', card_id=14558127),), constraints={'min': 1, 'max': 1}))
    decision: Decision = Decision(actor='player', kind='chain', selection=Selection(action='pass'))
    session: Session = synthetic_session(tmp_path, 'practice', [decision], player, [forced])
    session.state = 'free'
    prompt: PublicPrompt | None = session.view().prompt
    result: View = session.apply(Command(action='confirm', promptId=prompt.id, picks=(prompt.options[0].token,)))
    assert result.state == 'incompatible'
    assert len(session.duel.submissions) == 1


def test_synthetic_automatic_transition_limit(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import Frame, Option, Prompt
    from yugioh_tools.duel.lessons import Decision, Selection
    from yugioh_tools.duel.session import Command

    player: Frame = Frame(events=(), prompt=Prompt(id='p', actor='player', kind='chain', options=(Option(id='pass', action='pass'),), constraints={'min': 1, 'max': 1}))
    opponent: Frame = Frame(events=(), prompt=Prompt(id='o', actor='opponent', kind='chain', options=(Option(id='pass', action='pass'),), constraints={'min': 1, 'max': 1}))
    decision: Decision = Decision(actor='player', kind='chain', selection=Selection(action='pass'))
    session: Session = synthetic_session(tmp_path, 'practice', [decision], player, [opponent] * 257)
    session.state = 'free'
    prompt: PublicPrompt | None = session.view().prompt
    result: View = session.apply(Command(action='confirm', promptId=prompt.id, picks=(prompt.options[0].token,)))
    assert result.state == 'incompatible' and 'limit' in result.message
    assert len(session.duel.submissions) == 257


def test_synthetic_watch_automatic_transition_limit(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from yugioh_tools.duel.core import Frame, Option, Prompt
    from yugioh_tools.duel.lessons import Decision, Selection
    from yugioh_tools.duel.session import Command

    player: Frame = Frame(events=(), prompt=Prompt(id='p', actor='player', kind='chain', options=(Option(id='pass', action='pass'),), constraints={'min': 1, 'max': 1}))
    opponent: Frame = Frame(events=(), prompt=Prompt(id='o', actor='opponent', kind='chain', options=(Option(id='pass', action='pass'),), constraints={'min': 1, 'max': 1}))
    player_decision: Decision = Decision(actor='player', kind='chain', selection=Selection(action='pass'))
    opponent_decision: Decision = Decision(actor='opponent', kind='chain', selection=Selection(action='pass'))
    session: Session = synthetic_session(tmp_path, 'watch', [player_decision] + [opponent_decision] * 257, player, [opponent] * 258)
    monkeypatch.setattr('yugioh_tools.duel.session.verify_recording', lambda lesson, setup, source: None)
    result: View = session.apply(Command(action='next'))
    assert result.state == 'incompatible' and 'limit' in result.message
    assert len(session.duel.submissions) <= 257


def test_synthetic_watch_never_silently_chooses_unsupported_forced_response(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from yugioh_tools.duel.core import Frame, Option, Prompt
    from yugioh_tools.duel.lessons import Decision, Selection
    from yugioh_tools.duel.session import Command

    player: Frame = Frame(events=(), prompt=Prompt(id='p', actor='player', kind='chain', options=(Option(id='pass', action='pass'),), constraints={'min': 1, 'max': 1}))
    forced: Frame = Frame(events=(), prompt=Prompt(id='o', actor='opponent', kind='chain', options=(Option(id='other', action='activate', card_id=2),), constraints={'min': 1, 'max': 1}))
    decisions: list[Decision] = [Decision(actor='player', kind='chain', selection=Selection(action='pass')), Decision(actor='opponent', kind='chain', selection=Selection(action='activate', card_id=2))]
    session: Session = synthetic_session(tmp_path, 'watch', decisions, player, [forced, Frame(events=(), prompt=None, stop='turn_end')])
    monkeypatch.setattr('yugioh_tools.duel.session.verify_recording', lambda lesson, setup, source: None)
    result: View = session.apply(Command(action='next'))
    assert result.state == 'incompatible'
    assert len(session.duel.submissions) == 1


def test_synthetic_interruption_never_claims_success(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import Event, Frame, Location, Option, Prompt
    from yugioh_tools.duel.lessons import Decision, Selection
    from yugioh_tools.duel.session import Command

    initial: Frame = Frame(events=(), prompt=Prompt(id='p', actor='player', kind='chain', options=(Option(id='pass', action='pass'),), constraints={'min': 1, 'max': 1}))
    location: Location = Location(controller=1, location=16, sequence=0, position=1)
    events: tuple[Event, ...] = (Event(message_id=70, raw=b'', card_id=14558127, chain_link=2), Event(message_id=50, raw=b'', card_id=14558127, current=location), Event(message_id=76, raw=b'', chain_link=2), Event(message_id=73, raw=b'', chain_link=2), Event(message_id=74, raw=b''))
    next_prompt: Prompt = Prompt(id='q', actor='player', kind='chain', options=(Option(id='pass', action='pass'),), constraints={'min': 1, 'max': 1})
    for index, observed in enumerate((events, ())):
        path: Path = tmp_path / str(index)
        path.mkdir()
        session: Session = synthetic_session(path, 'practice', [Decision(actor='player', kind='chain', selection=Selection(action='pass'))], initial, [Frame(events=observed, prompt=next_prompt)])
        prompt: PublicPrompt | None = session.view().prompt
        result: View = session.apply(Command(action='confirm', promptId=prompt.id, picks=(prompt.options[0].token,)))
        assert result.state == 'free' and result.prompt is not None
        assert 'did not resolve' in result.message
        assert 'negating Lucina' not in result.message


def test_free_untriggered_interruption_reported_at_turn_end(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import Option
    from yugioh_tools.duel.session import Command

    lesson: Lesson = Lesson.model_validate_json(Path('data/duel/lucina-ash.json').read_text())
    prompt: Prompt = Prompt(id='p', actor='player', kind='idle', options=(Option(id='end', action='end_phase'),), constraints={'min': 1, 'max': 1})
    session: Session = synthetic_session(tmp_path, 'practice', list(lesson.decisions), Frame(events=(), prompt=prompt), [Frame(events=(), prompt=None, stop='turn_end')])
    session.state = 'free'
    current: PublicPrompt | None = session.view().prompt
    assert current is not None
    result: View = session.apply(Command(action='confirm', promptId=current.id, picks=(current.options[0].token,)))
    assert result.state == 'ended'
    assert 'did not occur' in result.message
    assert 'resolved' not in result.message


@pytest.mark.parametrize('countered', [False, True])
def test_free_interruption_outcome_reported_once(tmp_path: Path, countered: bool) -> None:
    from yugioh_tools.duel.core import Event, Location, Option
    from yugioh_tools.duel.session import Command

    lesson: Lesson = Lesson.model_validate_json(Path('data/duel/lucina-ash.json').read_text())
    passed: Option = Option(id='pass', action='pass')
    prompt: Prompt = Prompt(id='p', actor='player', kind='chain', options=(passed,), constraints={'min': 1, 'max': 1})
    next_prompt: Prompt = prompt.model_copy(update={'id': 'q'})
    hand: Location = Location(controller=1, location=2, sequence=0, position=10)
    grave: Location = Location(controller=1, location=16, sequence=0, position=5)
    events: list[Event] = [Event(message_id=70, raw=b'', card_id=14558127, chain_link=2, description=15265302577152, previous=hand), Event(message_id=50, raw=b'', card_id=14558127, previous=hand, current=grave, reason=0x4080), Event(message_id=71, raw=b'', chain_link=2), Event(message_id=72, raw=b'', chain_link=2), Event(message_id=76, raw=b'', chain_link=2 if countered else 1), Event(message_id=73, raw=b'', chain_link=2), Event(message_id=74, raw=b'')]
    initial: Frame = Frame(events=(), prompt=prompt)
    session: Session = synthetic_session(tmp_path, 'practice', list(lesson.decisions), initial, [Frame(events=tuple(events), prompt=next_prompt), Frame(events=(), prompt=next_prompt.model_copy(update={'id': 'r'}))])
    session.state = 'free'
    session.trigger_used = True
    first: PublicPrompt | None = session.view().prompt
    assert first is not None
    result: View = session.apply(Command(action='confirm', promptId=first.id, picks=(first.options[0].token,)))
    assert result.state == 'free' and result.prompt is not None
    assert ('countered' if countered else 'Ash Blossom resolved') in result.message
    assert ('Ash Blossom resolved' not in result.message) if countered else session.outcome_verified()
    assert result.history.count(result.message) == 1
    again: View = session.apply(Command(action='confirm', promptId=result.prompt.id, picks=(result.prompt.options[0].token,)))
    assert again.history.count(result.message) == 1


@pytest.mark.parametrize('mode', ['watch', 'practice'])
@pytest.mark.parametrize('defect', ['effect', 'actor', 'other_link', 'cost_controller', 'cost_source'])
def test_outcome_rejects_wrong_effect_or_interval(tmp_path: Path, mode: Literal['watch', 'practice'], defect: str) -> None:
    from yugioh_tools.duel.core import Event, Location

    lesson: Lesson = Lesson.model_validate_json(Path('data/duel/lucina-ash.json').read_text())
    session: Session = synthetic_session(tmp_path, mode, list(lesson.decisions), Frame(events=(), prompt=None), [])
    hand: Location = Location(controller=1, location=2, sequence=0, position=10)
    grave: Location = Location(controller=1, location=16, sequence=0, position=5)
    activation: Event = Event(message_id=70, raw=b'', card_id=14558127, chain_link=2, description=15265302577152, previous=hand)
    cost: Event = Event(message_id=50, raw=b'', card_id=14558127, previous=hand, current=grave)
    if defect == 'effect':
        activation = activation.model_copy(update={'description': activation.description + 1})
    if defect == 'actor':
        activation = activation.model_copy(update={'previous': hand.model_copy(update={'controller': 0})})
    if defect == 'cost_controller':
        cost = cost.model_copy(update={'current': grave.model_copy(update={'controller': 0})})
    if defect == 'cost_source':
        cost = cost.model_copy(update={'previous': hand.model_copy(update={'location': 1})})
    events: list[Event] = [activation, cost, Event(message_id=71, raw=b'', chain_link=2), Event(message_id=72, raw=b'', chain_link=2), Event(message_id=76, raw=b'', chain_link=1), Event(message_id=73, raw=b'', chain_link=2), Event(message_id=74, raw=b'')]
    if defect == 'other_link':
        events = [activation, Event(message_id=71, raw=b'', chain_link=2), Event(message_id=72, raw=b'', chain_link=2), Event(message_id=76, raw=b'', chain_link=1), Event(message_id=73, raw=b'', chain_link=2), Event(message_id=72, raw=b'', chain_link=1), cost, Event(message_id=73, raw=b'', chain_link=1), Event(message_id=74, raw=b'')]
    session.events = events
    assert not session.outcome_verified()


def test_watch_rejects_recorded_pass_over_legal_trigger(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from yugioh_tools.duel.core import Event, Location, Option
    from yugioh_tools.duel.lessons import Selection
    from yugioh_tools.duel.session import Command

    passed: Option = Option(id='pass', action='pass')
    ash: Option = Option(id='ash', action='activate', card_id=14558127, controller=1, location=2, sequence=0, position=10, description=15265302577152, flag=0)
    first: Frame = Frame(events=(), prompt=Prompt(id='p', actor='player', kind='chain', options=(passed,), constraints={'min': 1, 'max': 1}))
    activation: Event = Event(message_id=70, raw=b'', card_id=13597785, chain_link=1, description=14258311004161, previous=Location(controller=0, location=4, sequence=2, position=1))
    opponent: Frame = Frame(events=(activation,), prompt=Prompt(id='o', actor='opponent', kind='chain', options=(passed, ash), constraints={'min': 1, 'max': 1}))
    decisions: list[Decision] = [Decision(actor='player', kind='chain', selection=Selection(action='pass')), Decision(actor='opponent', kind='chain', selection=Selection(action='pass')), Decision(actor='opponent', kind='chain', selection=Selection(**ash.model_dump(exclude={'id'}))), Decision(actor='player', kind='idle', selection=Selection(action='activate', card_id=13597785, description=14258311004161))]
    session: Session = synthetic_session(tmp_path, 'watch', decisions, first, [opponent, opponent])
    monkeypatch.setattr('yugioh_tools.duel.session.verify_recording', lambda lesson, setup, source: None)
    view: View = session.apply(Command(action='next'))
    assert view.state == 'incompatible'
    assert len(session.duel.submissions) == 1


def test_droll_opportunity_closes_after_other_player_action(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import Option
    from yugioh_tools.duel.lessons import Selection
    from yugioh_tools.duel.session import Command

    summon: Option = Option(id='summon', action='summon')
    player: Frame = Frame(events=(), prompt=Prompt(id='p', actor='player', kind='idle', options=(summon,), constraints={'min': 1, 'max': 1}))
    droll: Option = Option(id='droll', action='activate', card_id=94145021, controller=1, location=2, sequence=0, position=10, description=98718209540096, flag=0)
    opponent: Frame = Frame(events=(), prompt=Prompt(id='o', actor='opponent', kind='chain', options=(Option(id='pass', action='pass'), droll), constraints={'min': 1, 'max': 1}))
    next_player: Frame = Frame(events=(), prompt=player.prompt)
    decisions: list[Decision] = [Decision(actor='player', kind='idle', selection=Selection(action='summon')), Decision(actor='opponent', kind='chain', selection=Selection(**droll.model_dump(exclude={'id'})))]
    session: Session = synthetic_session(tmp_path, 'practice', decisions, player, [opponent, next_player], {'kind': 'after_successful_add', 'added_card_id': 12375297, 'card_id': 94145021})
    session.state = 'free'
    session.add_opportunity = True
    prompt: PublicPrompt | None = session.view().prompt
    assert prompt is not None
    view: View = session.apply(Command(action='confirm', promptId=prompt.id, picks=(prompt.options[0].token,)))
    assert view.state == 'free'
    assert [choice.picks for choice in session.duel.submissions] == [('summon',), ('pass',)]


@pytest.mark.parametrize('mode', ['watch', 'practice'])
@pytest.mark.parametrize('defect', ['effect', 'other_link', 'move_controller'])
def test_medius_search_must_be_attributed_to_correct_effect(tmp_path: Path, mode: Literal['watch', 'practice'], defect: str) -> None:
    from yugioh_tools.duel.core import Event, Location

    lesson: Lesson = Lesson.model_validate_json(Path('data/duel/lucina-medius.json').read_text())
    session: Session = synthetic_session(tmp_path, mode, list(lesson.decisions), Frame(events=(), prompt=None), [])
    session.lesson = lesson
    field: Location = Location(controller=0, location=4, sequence=5, position=1)
    deck: Location = Location(controller=0, location=1, sequence=0, position=8)
    hand: Location = Location(controller=0, location=2, sequence=0, position=10)
    activation: Event = Event(message_id=70, raw=b'', card_id=31822037, chain_link=1, description=(31822037 << 20), previous=field)
    moved: Event = Event(message_id=50, raw=b'', card_id=90875418, previous=deck, current=hand)
    if defect == 'effect':
        activation = activation.model_copy(update={'description': (31822037 << 20) + 1})
    if defect == 'move_controller':
        moved = moved.model_copy(update={'current': hand.model_copy(update={'controller': 1})})
    if defect == 'other_link':
        session.events = [activation, Event(message_id=71, raw=b'', chain_link=1), Event(message_id=72, raw=b'', chain_link=2), moved, Event(message_id=73, raw=b'', chain_link=2), Event(message_id=72, raw=b'', chain_link=1), Event(message_id=73, raw=b'', chain_link=1), Event(message_id=74, raw=b'')]
    else:
        session.events = [activation, Event(message_id=71, raw=b'', chain_link=1), Event(message_id=72, raw=b'', chain_link=1), moved, Event(message_id=73, raw=b'', chain_link=1), Event(message_id=74, raw=b'')]
    assert not session.outcome_verified()


def test_duel_end_takes_priority_over_recorded_prompt(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import Option
    from yugioh_tools.duel.lessons import Selection
    from yugioh_tools.duel.session import Command

    frame: Frame = Frame(events=(), prompt=Prompt(id='p', actor='player', kind='chain', options=(Option(id='pass', action='pass'),), constraints={'min': 1, 'max': 1}))
    terminal: Frame = Frame(events=(), prompt=None, stop='duel_end')
    decision: Decision = Decision(actor='player', kind='chain', selection=Selection(action='pass'))
    session: Session = synthetic_session(tmp_path, 'practice', [decision, decision], frame, [terminal])
    prompt: PublicPrompt | None = session.view().prompt
    assert prompt is not None
    result: View = session.apply(Command(action='confirm', promptId=prompt.id, picks=(prompt.options[0].token,)))
    assert result.state == 'ended' and result.prompt is None


@pytest.mark.parametrize('mode', ['watch', 'practice'])
@pytest.mark.parametrize('lesson_id,card_id,description,link,reason', [('lucina-ash', 14558127, 15265302577152, 2, 0x4080), ('lucina-droll', 94145021, 98718209540096, 1, 0x80)])
@pytest.mark.parametrize('cost_reason', [None, 0, 0x40])
def test_interruption_requires_cost_reason(tmp_path: Path, mode: Literal['watch', 'practice'], lesson_id: str, card_id: int, description: int, link: int, reason: int, cost_reason: int | None) -> None:
    from yugioh_tools.duel.core import BoardCard, Event, Location

    lesson: Lesson = Lesson.model_validate_json(Path(f'data/duel/{lesson_id}.json').read_text())
    session: Session = synthetic_session(tmp_path, mode, list(lesson.decisions), Frame(events=(), prompt=None), [])
    session.lesson = lesson
    session.frame = Frame(events=(), prompt=None, board=(BoardCard(instance_id='added', card_id=12375297, controller=0, location=2, sequence=0, position=10),))
    hand: Location = Location(controller=1, location=2, sequence=0, position=10)
    grave: Location = Location(controller=1, location=16, sequence=0, position=5)
    activation: Event = Event(message_id=70, raw=b'', card_id=card_id, chain_link=link, description=description, previous=hand)
    cost: Event = Event(message_id=50, raw=b'', card_id=card_id, previous=hand, current=grave, reason=reason)
    session.events = [activation, cost, Event(message_id=71, raw=b'', chain_link=link), Event(message_id=72, raw=b'', chain_link=link)]
    if lesson_id == 'lucina-ash':
        session.events.append(Event(message_id=76, raw=b'', chain_link=1))
    session.events.extend([Event(message_id=73, raw=b'', chain_link=link), Event(message_id=74, raw=b'')])
    assert session.outcome_verified()
    session.events[1] = cost.model_copy(update={'reason': cost_reason})
    assert not session.outcome_verified()


@pytest.mark.parametrize('raises', [False, True])
def test_provider_direct_start_rejects_drift_during_verification(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, raises: bool) -> None:
    import json
    from types import SimpleNamespace
    import yugioh_tools.duel.session as session_module
    from yugioh_tools.duel.core import SourceChanged, SourceStamp, load_setups

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    (root / '.cache').mkdir()
    (root / 'main').write_bytes(b'main')
    (root / 'release').write_bytes(b'release')
    selector: Path = root / '.cache/duel-provider.json'
    selector.write_text(json.dumps({'provider': 'ignis', 'main': 'main', 'release': 'release'}))
    lesson: Lesson = Lesson.model_validate_json(Path('data/duel/lucina-ash.json').read_text())
    setup = load_setups(Path('data/duel/setup.json'))[lesson.setup]
    workers: list[object] = []
    class StubDuel:
        def __init__(self, setup: object, expected: SourceStamp) -> None:
            self.transport = SimpleNamespace(source=expected.source)
            self.closed: bool = False
            self.started: bool = False
            workers.append(self)
        def start(self) -> Frame:
            self.started = True
            return Frame(events=(), prompt=None)
        def close(self) -> None:
            self.closed = True
    def verify(lesson: Lesson, setup: object, source: object) -> None:
        selector.write_text('{invalid')
        if raises:
            raise ValueError('verification failure')
    monkeypatch.setattr(session_module, '__file__', str(root / 'src/yugioh_tools/duel/session.py'))
    monkeypatch.setattr(session_module, 'Duel', StubDuel)
    monkeypatch.setattr(session_module, 'verify_recording', verify)
    with pytest.raises(SourceChanged):
        Session(lesson, 'watch', setup=setup)
    assert len(workers) == 1 and workers[0].closed and not workers[0].started


@pytest.mark.parametrize('change', ['wal', 'read_error', 'selector_restart', 'selector_seek', 'close_drift'])
def test_provider_direct_session_rejects_source_drift(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, change: str) -> None:
    import json
    from types import SimpleNamespace
    import yugioh_tools.duel.session as session_module
    from yugioh_tools.duel.core import BoardCard, SourceChanged, SourceStamp, load_setups, resolve_source
    from yugioh_tools.duel.session import Command

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    (root / '.cache').mkdir()
    for filename in ('main', 'release', 'other'):
        with sqlite3.connect(root / filename) as connection:
            connection.execute('CREATE TABLE datas (id INTEGER, alias INTEGER, setcode INTEGER, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
            connection.execute('CREATE TABLE texts (id INTEGER, name TEXT, desc TEXT)')
            connection.execute('INSERT INTO datas VALUES (1, 0, 0, 1, 0, 0, 1, 1, 1)')
            connection.execute("INSERT INTO texts VALUES (1, 'Original', 'Original text')")
    selector: Path = root / '.cache/duel-provider.json'
    selector.write_text(json.dumps({'provider': 'ignis', 'main': 'main', 'release': 'release'}))
    lesson: Lesson = Lesson.model_validate_json(Path('data/duel/lucina-ash.json').read_text())
    setup = load_setups(Path('data/duel/setup.json'))[lesson.setup]
    workers: list[object] = []
    class StubDuel:
        def __init__(self, setup: object, expected: SourceStamp | None = None) -> None:
            self.transport = SimpleNamespace(source=expected.source if expected is not None else resolve_source(root))
            self.closed: bool = False
            workers.append(self)
        def start(self) -> Frame:
            return Frame(events=(), board=(BoardCard(instance_id='a', card_id=1, controller=0, location=4, sequence=0, position=1),), prompt=None)
        def close(self) -> None:
            self.closed = True
            if change == 'close_drift':
                selector.write_text(json.dumps({'provider': 'ignis', 'main': 'other', 'release': 'release'}))
    monkeypatch.setattr(session_module, '__file__', str(root / 'src/yugioh_tools/duel/session.py'))
    monkeypatch.setattr(session_module, 'Duel', StubDuel)
    monkeypatch.setattr(session_module, 'verify_recording', lambda lesson, setup, source: None)
    wal_connection: sqlite3.Connection | None = None
    if change == 'wal':
        wal_connection = sqlite3.connect(root / 'main')
        wal_connection.execute('PRAGMA journal_mode=WAL')
        wal_connection.execute("UPDATE texts SET name = 'Original' WHERE id = 1")
        wal_connection.commit()
    session: Session = Session(lesson, 'watch', setup=setup)
    assert session.view().board.zones[0].cards[0].name == 'Original'
    if change == 'wal':
        assert wal_connection is not None
        wal_connection.execute("UPDATE texts SET name = 'Changed' WHERE id = 1")
        wal_connection.commit()
    elif change == 'read_error':
        def failed_read(source: object, ids: set[int]) -> dict:
            (root / 'main-wal').write_bytes(b'changed')
            raise ValueError('read failure')
        monkeypatch.setattr(session_module, 'read_cards', failed_read)
    elif change != 'close_drift':
        selector.write_text(json.dumps({'provider': 'ignis', 'main': 'other', 'release': 'release'}))
    with pytest.raises(SourceChanged):
        if change in ('wal', 'read_error'):
            session.view()
        else:
            session.apply(Command(action='seek' if change == 'selector_seek' else 'restart', step=0 if change == 'selector_seek' else None))
    assert session.closed and workers[0].closed and len(workers) == 1
    if wal_connection is not None:
        wal_connection.close()


def test_provider_release_public_text_hides_opponent_cards(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import BoardCard, CardSource, Event, Option

    main: Path = tmp_path / 'main.cdb'
    release: Path = tmp_path / 'release.cdb'
    for path in (main, release):
        with sqlite3.connect(path) as connection:
            connection.execute('CREATE TABLE datas (id INTEGER, alias INTEGER, setcode INTEGER, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
            connection.execute('CREATE TABLE texts (id INTEGER, name TEXT, desc TEXT)')
    with sqlite3.connect(release) as connection:
        connection.execute('INSERT INTO datas VALUES (1, 0, 0, 1, 0, 0, 1, 1, 1)')
        connection.execute("INSERT INTO texts VALUES (1, 'Release card', 'Release text')")
    option: Option = Option(id='visible', action='select', card_id=1, controller=0, location=4, position=1)
    hidden: Option = Option(id='hidden', action='select', card_id=999, controller=1, location=2, position=8)
    frame: Frame = Frame(events=(), board=(BoardCard(instance_id='a', card_id=1, controller=0, location=4, sequence=0, position=1), BoardCard(instance_id='b', card_id=999, controller=1, location=2, sequence=0, position=8)), prompt=Prompt(id='p', actor='player', kind='select_card', options=(option, hidden), constraints={}))
    session: Session = synthetic_session(tmp_path, 'practice', [], frame, [])
    session.duel.transport.source = CardSource('ignis', (main, release))
    view: View = session.view()
    assert view.board.zones[0].cards[0].name == 'Release card'
    assert view.board.zones[0].cards[0].text == 'Release text'
    assert view.board.zones[1].cards == []
    assert view.prompt is not None
    assert view.prompt.options[0].label == 'Select: Release card'
    assert view.prompt.options[1].card is None
    assert session.chain_card_name(Event(message_id=70, raw=b'', card_id=1)) == 'Release card'


def test_duplicate_public_field_targets_include_location_without_hidden_order(tmp_path: Path) -> None:
    from yugioh_tools.duel.core import Option
    from yugioh_tools.duel.session import Command

    options: tuple[Option, ...] = (
        Option(id='left', action='select', card_id=1, controller=0, location=4, sequence=0, position=1),
        Option(id='right', action='select', card_id=1, controller=1, location=4, sequence=2, position=1),
        Option(id='hidden1', action='select', card_id=2, controller=1, location=2, sequence=4, position=8),
        Option(id='hidden2', action='select', card_id=2, controller=1, location=2, sequence=5, position=8),
    )
    frame: Frame = Frame(events=(), prompt=Prompt(id='target', actor='player', kind='select_card', options=options, constraints={}))
    finished: Frame = Frame(events=(), prompt=None, stop='turn_end')
    session: Session = synthetic_session(tmp_path, 'practice', [], frame, [finished])
    session.state = 'free'
    view: View = session.view()
    assert view.prompt is not None
    labels: dict[str, str] = {session.tokens[option.token]: option.label for option in view.prompt.options}
    assert labels['left'] == 'Select: Target A — Player Monster zone 1'
    assert labels['right'] == 'Select: Target A — Opponent Monster zone 3'
    assert labels['hidden1'] == labels['hidden2'] == 'Select'
    selected: str = next(option.token for option in view.prompt.options if option.label == labels['right'])
    session.apply(Command(action='confirm', promptId=view.prompt.id, picks=(selected,)))
    assert session.duel.submissions[0].picks == ('right',)


def test_provider_direct_action_rejects_drift_during_verification(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import json
    from types import SimpleNamespace
    import yugioh_tools.duel.session as session_module
    from yugioh_tools.duel.core import Option, SourceChanged, SourceStamp, load_setups
    from yugioh_tools.duel.session import Command

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    (root / '.cache').mkdir()
    (root / 'main').write_bytes(b'main')
    (root / 'release').write_bytes(b'release')
    selector: Path = root / '.cache/duel-provider.json'
    selector.write_text(json.dumps({'provider': 'ignis', 'main': 'main', 'release': 'release'}))
    lesson: Lesson = Lesson.model_validate_json(Path('data/duel/lucina-ash.json').read_text())
    setup = load_setups(Path('data/duel/setup.json'))[lesson.setup]
    workers: list[object] = []
    class StubDuel:
        def __init__(self, setup: object, expected: SourceStamp) -> None:
            self.transport = SimpleNamespace(source=expected.source)
            self.closed: bool = False
            self.confirmed: bool = False
            workers.append(self)
        def start(self) -> Frame:
            return Frame(events=(), prompt=Prompt(id='p', actor='player', kind='select_card', options=(Option(id='pick', action='select', card_id=1),), constraints={}))
        def confirm(self, prompt_id: str, picks: tuple[str, ...]) -> Choice:
            self.confirmed = True
            raise ValueError('must not confirm')
        def close(self) -> None:
            self.closed = True
    monkeypatch.setattr(session_module, '__file__', str(root / 'src/yugioh_tools/duel/session.py'))
    monkeypatch.setattr(session_module, 'Duel', StubDuel)
    monkeypatch.setattr(session_module, 'verify_recording', lambda lesson, setup, source: None)
    session: Session = Session(lesson, 'practice', setup=setup)
    session.public_prompt_id = 'public'
    session.internal_prompt_id = 'p'
    session.tokens = {'token': 'pick'}
    def change(lesson: Lesson, setup: object, source: object) -> None:
        selector.write_text('{invalid')
    monkeypatch.setattr(session_module, 'verify_recording', change)
    with pytest.raises(SourceChanged):
        session.apply(Command(action='confirm', promptId='public', picks=('token',)))
    assert len(workers) == 1 and workers[0].closed and not workers[0].confirmed and session.closed


def test_provider_practice_guard_checks_before_confirm(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.session as session_module
    from yugioh_tools.duel.core import Option
    from yugioh_tools.duel.session import Command

    frame: Frame = Frame(events=(), prompt=Prompt(id='p', actor='player', kind='select_card', options=(Option(id='pick', action='select', card_id=1),), constraints={}))
    session: Session = synthetic_session(tmp_path, 'practice', [], frame, [])
    prompt: PublicPrompt | None = session.view().prompt
    assert prompt is not None
    monkeypatch.setattr(session_module, 'verify_recording', lambda lesson, setup, source: (_ for _ in ()).throw(session_module.RecordingError('mismatch')))
    result: View = session.apply(Command(action='confirm', promptId=prompt.id, picks=(prompt.options[0].token,)))
    assert result.state == 'incompatible'
    assert session.duel.submissions == []


@pytest.mark.parametrize(('mode', 'action'), [('watch', 'seek'), ('practice', 'restart')])
def test_provider_recording_guard_blocks_replay(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, mode: Literal['watch', 'practice'], action: Literal['seek', 'restart']) -> None:
    import yugioh_tools.duel.session as session_module
    from yugioh_tools.duel.session import Command

    session: Session = synthetic_session(tmp_path, mode, [], Frame(events=(), prompt=None), [])
    calls: list[object] = []
    def reject(lesson: Lesson, setup: object, source: object) -> None:
        calls.append(source)
        raise session_module.RecordingError('fingerprint mismatch')
    monkeypatch.setattr(session_module, 'verify_recording', reject)
    view: View = session.apply(Command(action=action, step=0 if action == 'seek' else None))
    assert view.state == 'incompatible'
    assert calls == [session.duel.transport.source]
    assert session.duel.submissions == []


@pytest.mark.parametrize(('mode', 'action'), [('watch', 'seek'), ('practice', 'restart')])
def test_provider_restart_reuses_captured_stamp(monkeypatch: pytest.MonkeyPatch, tmp_path: Path, mode: Literal['watch', 'practice'], action: Literal['seek', 'restart']) -> None:
    import yugioh_tools.duel.session as session_module
    from yugioh_tools.duel.core import CardSource, Setup, SourceStamp, load_setups
    from yugioh_tools.duel.session import Command

    lesson: Lesson = Lesson.model_validate_json(Path('data/duel/lucina-ash.json').read_text())
    setup: Setup = load_setups(Path('data/duel/setup.json'))[lesson.setup]
    source: CardSource = CardSource('ignis', (tmp_path / 'main', tmp_path / 'release'))
    expected: SourceStamp = SourceStamp(source=source, files=())
    monkeypatch.setattr(session_module, 'source_stamp', lambda root: expected)
    created: list[SourceStamp] = []
    verified: list[CardSource] = []
    class StubDuel:
        def __init__(self, setup: Setup, expected: SourceStamp) -> None:
            from types import SimpleNamespace
            created.append(expected)
            self.transport = SimpleNamespace(source=expected.source)
        def start(self) -> Frame:
            return Frame(events=(), prompt=None)
        def close(self) -> None:
            pass
    monkeypatch.setattr(session_module, 'Duel', StubDuel)
    monkeypatch.setattr(session_module, 'verify_recording', lambda lesson, setup, source: verified.append(source))
    session: Session = Session(lesson, mode, expected=expected, setup=setup)
    session.apply(Command(action=action, step=0 if action == 'seek' else None))
    assert created == [expected, expected]
    assert verified == [source, source]


def test_provider_session_verifies_captured_source(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    import yugioh_tools.duel.session as session_module
    from yugioh_tools.duel.core import CardSource, Setup, SourceStamp, load_setups

    lesson: Lesson = Lesson.model_validate_json(Path('data/duel/lucina-ash.json').read_text())
    setup: Setup = load_setups(Path('data/duel/setup.json'))[lesson.setup]
    source: CardSource = CardSource('ignis', (tmp_path / 'main', tmp_path / 'release'))
    expected: SourceStamp = SourceStamp(source=source, files=())
    monkeypatch.setattr(session_module, 'source_stamp', lambda root: expected)
    verified: list[CardSource] = []
    class StubDuel:
        def __init__(self, setup: Setup, expected: SourceStamp) -> None:
            from types import SimpleNamespace
            self.transport = SimpleNamespace(source=expected.source)
        def start(self) -> Frame:
            return Frame(events=(), prompt=None)
        def close(self) -> None:
            pass
    monkeypatch.setattr(session_module, 'Duel', StubDuel)

    monkeypatch.setattr(session_module, 'verify_recording', lambda record, selected_setup, selected: verified.append(selected), raising=False)
    Session(lesson, 'watch', expected=expected, setup=setup)
    assert verified == [source]


def test_live_selected_setup_does_not_parse_sibling(monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.session as session_module
    from yugioh_tools.duel.core import Setup, load_setups

    lesson: Lesson = Lesson.model_validate_json(Path('data/duel/lucina-ash.json').read_text())
    setup: Setup = load_setups(Path('data/duel/setup.json'))[lesson.setup]
    class StubDuel:
        def __init__(self, setup: Setup, expected: object) -> None:
            from types import SimpleNamespace
            self.transport = SimpleNamespace(source=object())
        def start(self) -> Frame:
            return Frame(events=(), prompt=None)
        def close(self) -> None:
            pass
    monkeypatch.setattr(session_module, 'Duel', StubDuel)
    monkeypatch.setattr(session_module, 'verify_recording', lambda lesson, setup, source: None)
    monkeypatch.setattr(session_module, 'load_setups', lambda path: (_ for _ in ()).throw(ValueError('invalid sibling')))
    session: Session = Session(lesson, 'watch', setup=setup)
    assert session.setup == setup
    monkeypatch.setattr(session_module, 'verify_recording', lambda lesson, setup, source: (_ for _ in ()).throw(session_module.RecordingError('fingerprint mismatch')))
    with pytest.raises(session_module.RecordingError, match='fingerprint'):
        Session(lesson, 'watch', setup=setup)
