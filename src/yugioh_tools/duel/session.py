"""Public session boundary for a local, deterministic duel."""

import secrets
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator, Literal

from pydantic import BaseModel, ConfigDict, Field

from yugioh_tools.duel.core import Choice, Duel, Event, Frame, GameplayCard, InvalidChoice, Option, Prompt, Setup, SourceChanged, SourceError, SourceStamp, load_setups, read_cards, source_stamp
from yugioh_tools.duel.lessons import Decision, Lesson, RecordingError, equivalent, match, verify_recording

# REASON_COST in the pinned ygopro-core ocgapi_constants.h.
REASON_COST: int = 0x80


class SessionConflict(ValueError):
    """A command rejected before changing the session."""


class Command(BaseModel):
    model_config = ConfigDict(extra='forbid', frozen=True)
    action: Literal['confirm', 'continue', 'restart', 'next', 'seek', 'close']
    promptId: str | None = None
    picks: tuple[str, ...] | None = None
    step: int | None = None


class PublicCard(BaseModel):
    id: int
    name: str
    text: str
    position: int


class Zone(BaseModel):
    side: int
    location: int
    slot: int | None
    count: int
    cards: list[PublicCard]


class Board(BaseModel):
    zones: list[Zone]


class PromptOption(BaseModel):
    token: str
    label: str
    card: PublicCard | None = None


class Constraints(BaseModel):
    min: int
    max: int
    ordered: bool = False


class PublicPrompt(BaseModel):
    id: str
    kind: str
    label: str
    options: list[PromptOption]
    constraints: Constraints


class View(BaseModel):
    sessionId: str
    revision: int
    lessonId: str
    mode: Literal['watch', 'practice']
    state: Literal['watch', 'guided', 'deviation', 'free', 'complete', 'ended', 'incompatible']
    step: int
    total: int
    board: Board
    chain: list[str] = Field(default_factory=list)
    history: list[str] = Field(default_factory=list)
    prompt: PublicPrompt | None = None
    message: str = ''


class Session:
    def __init__(self, lesson: Lesson, mode: Literal['watch', 'practice'], expected: SourceStamp | None = None, setup: Setup | None = None) -> None:
        if mode not in ('watch', 'practice'):
            raise ValueError('invalid session mode')
        self.lesson: Lesson = lesson
        self.mode: Literal['watch', 'practice'] = mode
        self.session_id: str = secrets.token_urlsafe(32)
        self.revision: int = 0
        self.closed: bool = False
        root: Path = Path(__file__).resolve().parents[3]
        if setup is None:
            setup = load_setups(root / 'data/duel/setup.json')[lesson.setup]
        if setup.id != lesson.setup:
            raise RecordingError('recording fingerprint mismatch')
        self.setup: Setup = setup
        self.index: int = 0
        self.step: int = 0
        self.state: Literal['watch', 'guided', 'deviation', 'free', 'complete', 'ended', 'incompatible'] = 'watch' if mode == 'watch' else 'guided'
        self.history: list[str] = []
        self.chain: list[str] = []
        self.events: list[Event] = []
        self.message: str = ''
        self.pending: Choice | None = None
        self.public_prompt_id: str | None = None
        self.internal_prompt_id: str | None = None
        self.tokens: dict[str, str] = {}
        self.trigger_used: bool = False
        self.add_opportunity: bool = False
        self.outcome_reported: bool = False
        self.group_selected: set[int] = set()
        self.expected: SourceStamp | None = expected if expected is not None else source_stamp(root)
        self.duel_ready: bool = False
        try:
            with self.source_guard():
                self.duel: Duel = Duel(setup, expected=self.expected)
                self.duel_ready = True
                verify_recording(self.lesson, self.setup, self.duel.transport.source)
                self.check_source()
                self.frame: Frame = self.duel.start()
        except BaseException:
            self.close()
            raise

    def check_source(self) -> None:
        if self.expected is None:
            return
        try:
            unchanged: bool = source_stamp(Path(__file__).resolve().parents[3]) == self.expected
        except (OSError, SourceError):
            unchanged = False
        if not unchanged:
            try:
                self.close()
            finally:
                raise SourceChanged()

    @contextmanager
    def source_guard(self) -> Iterator[None]:
        self.check_source()
        try:
            yield
        finally:
            self.check_source()

    def view(self) -> View:
        with self.source_guard():
            if self.closed:
                raise ValueError('session is closed')
            zones: dict[tuple[int, int, int | None], list[PublicCard]] = {}
            counts: dict[tuple[int, int, int | None], int] = {}
            visible_ids: set[int] = {card.card_id for card in self.frame.board if card.location not in (1, 64) and (card.controller == 0 or (card.location != 2 and bool(card.position & 5)))}
            cards: dict[int, tuple[GameplayCard, str, str]] = read_cards(self.duel.transport.source, visible_ids) if visible_ids else {}
            for card in self.frame.board:
                hidden_pile: bool = card.location in (1, 64)
                visible: bool = not hidden_pile and (card.controller == 0 or (card.location != 2 and bool(card.position & 5)))
                slot: int | None = None if card.location in (1, 2, 16, 32, 64) else card.sequence
                key: tuple[int, int, int | None] = (card.controller, card.location, slot)
                counts[key] = counts.get(key, 0) + 1
                zones.setdefault(key, [])
                if visible:
                    row: tuple[GameplayCard, str, str] = cards[card.card_id]
                    zones[key].append(PublicCard(id=card.card_id, name=row[1], text=row[2], position=card.position))
            public_prompt: PublicPrompt | None = None
            prompt: Prompt | None = self.frame.prompt
            if self.mode == 'practice' and self.state in ('guided', 'free') and prompt is not None and prompt.actor == 'player':
                if self.internal_prompt_id != prompt.id:
                    self.internal_prompt_id = prompt.id
                    self.public_prompt_id = secrets.token_urlsafe(24)
                    self.tokens = {secrets.token_urlsafe(24): option.id for option in prompt.options}
                options: list[PromptOption] = []
                option_ids: set[int] = {option.card_id for option in prompt.options if option.card_id is not None and (option.controller in (None, 0) or (option.location not in (1, 2, 64) and option.position is not None and bool(option.position & 5)))}
                option_cards: dict[int, tuple[GameplayCard, str, str]] = read_cards(self.duel.transport.source, option_ids) if option_ids else {}
                for token, option in zip(self.tokens, prompt.options, strict=True):
                    card: PublicCard | None = None
                    # Options presented to the player are legal player choices. Never reveal an opponent's hidden card.
                    visible: bool = option.card_id is not None and (option.controller in (None, 0) or (option.location not in (1, 2, 64) and option.position is not None and bool(option.position & 5)))
                    if visible:
                        row = option_cards[option.card_id]
                        card = PublicCard(id=option.card_id, name=row[1], text=row[2], position=option.position or 0)
                    label: str = option.action.replace('_', ' ').capitalize()
                    if option.action == 'zone':
                        label = f'Zone {option.sequence + 1} (side {option.controller}, location {option.location})' if option.sequence is not None else 'Zone'
                    elif card is not None:
                        label += f': {card.name}'
                    if option.action == 'position':
                        label += ' — ' + {1: 'face-up attack', 2: 'face-down attack', 4: 'face-up defense', 8: 'face-down defense'}.get(option.position, 'other position')
                    if option.description is not None:
                        descriptions: list[int] = sorted({candidate.description for candidate in prompt.options if candidate.card_id == option.card_id and candidate.action == option.action and candidate.description is not None})
                        if len(descriptions) > 1:
                            label += f' — effect {descriptions.index(option.description) + 1}'
                    options.append(PromptOption(token=token, label=label, card=card))
                duplicate_labels: set[str] = {item.label for item in options if sum(other.label == item.label for other in options) > 1}
                for item, option in zip(options, prompt.options, strict=True):
                    if item.label in duplicate_labels and item.card is not None and option.controller in (0, 1) and option.location in (4, 8) and option.sequence is not None:
                        side: str = 'Player' if option.controller == 0 else 'Opponent'
                        location: str = 'Monster zone' if option.location == 4 else 'Spell/Trap zone'
                        item.label += f' — {side} {location} {option.sequence + 1}'
                if any(option.location in (1, 64) for option in prompt.options):
                    options.sort(key=lambda item: (item.label, item.card.id if item.card is not None else -1, item.token))
                public_prompt = PublicPrompt(id=self.public_prompt_id, kind=prompt.kind, label=prompt.kind.replace('_', ' ').capitalize(), options=options, constraints=Constraints(min=1, max=1, ordered=False))
            return View(sessionId=self.session_id, revision=self.revision, lessonId=self.lesson.id, mode=self.mode, state=self.state, step=self.step, total=sum(decision.actor == 'player' for decision in self.lesson.decisions), board=Board(zones=[Zone(side=side, location=location, slot=slot, count=counts[(side, location, slot)], cards=cards) for (side, location, slot), cards in zones.items()]), history=list(self.history), chain=list(self.chain), prompt=public_prompt, message=self.message)

    def apply(self, command: Command) -> View:
        with self.source_guard():
            if self.closed:
                raise ValueError('session is closed')
            if command.action == 'close':
                self.close()
                raise ValueError('session is closed')
            if self.mode == 'practice':
                return self.practice(command)
            total: int = sum(decision.actor == 'player' for decision in self.lesson.decisions)
            if command.action not in ('next', 'seek', 'restart'):
                raise SessionConflict('action is not available in watch mode')
            if command.action == 'seek' and (command.step is None or command.step < 0 or command.step > total):
                raise SessionConflict('invalid seek step')
            try:
                verify_recording(self.lesson, self.setup, self.duel.transport.source)
                self.check_source()
            except RecordingError:
                self.state = 'incompatible'
                self.message = 'The recording no longer matches this installation.'
                self.revision += 1
                return self.view()
            if command.action == 'next' and self.step >= total:
                raise SessionConflict('already at the end of the recording')
            if command.action in ('restart', 'seek'):
                self.duel.close()
                self.check_source()
                self.duel = Duel(self.setup, expected=self.expected) if self.expected is not None else Duel(self.setup)
                self.frame = self.duel.start()
                self.index = 0
                self.step = 0
                self.state = 'watch'
                self.history = []
                self.chain = []
                self.events = []
                self.trigger_used = False
                self.add_opportunity = False
                self.message = ''
            target: int = 0 if command.action == 'restart' else command.step if command.action == 'seek' else self.step + 1

            automatic_transitions: int = 0
            while self.step < target and self.state == 'watch':
                # Replay the next player decision and all following opponent decisions.
                while self.index < len(self.lesson.decisions):
                    decision: Decision = self.lesson.decisions[self.index]
                    if decision.actor == 'opponent':
                        if automatic_transitions >= 256:
                            self.state = 'incompatible'
                            self.message = 'The duel exceeded the automatic transition limit.'
                            break
                        automatic_transitions += 1
                    try:
                        choice: Choice = match(decision, self.frame)
                        if decision.actor == 'opponent':
                            trigger_choice: Choice | None = self.legal_trigger()
                            if trigger_choice is not None and choice != trigger_choice:
                                raise RecordingError('recorded response missed legal trigger')
                        if decision.actor == 'opponent' and decision.selection.action != 'pass' and (decision.selection.action != 'activate' or decision.selection.card_id != self.lesson.trigger.get('card_id')):
                            raise RecordingError('unsupported opponent response')
                        if decision.actor == 'opponent' and decision.selection.card_id == self.lesson.trigger.get('card_id') and decision.selection.action == 'activate':
                            if self.legal_trigger() != choice:
                                raise RecordingError('recorded trigger was not observed')
                            self.trigger_used = True
                            self.add_opportunity = False
                    except RecordingError:
                        self.state = 'incompatible'
                        self.message = 'The recorded decision is not available.'
                        break
                    if decision.actor == 'player' and choice.options[0].action != 'pass':
                        self.add_opportunity = False
                    if decision.actor == 'opponent':
                        self.add_opportunity = False
                    self.frame = self.duel.submit(choice)
                    self.index += 1
                    if decision.actor == 'player':
                        self.step += 1
                    if decision.explanation:
                        self.history.append(decision.explanation)
                    self.events.extend(self.frame.events)
                    for event in self.frame.events:
                        if event.message_id == 50 and event.card_id == self.lesson.trigger.get('added_card_id') and event.previous is not None and event.previous.location == 1 and event.current is not None and event.current.controller == 0 and event.current.location == 2:
                            self.add_opportunity = True
                        if event.message_id == 70:
                            self.chain.append(f'Chain link {event.chain_link}: {self.chain_card_name(event)} activated')
                        elif event.message_id == 73:
                            self.history.append(f'Chain link {event.chain_link} finished')
                        elif event.message_id in (75, 76):
                            self.history.append(f'Chain link {event.chain_link} was negated')
                        elif event.message_id == 74:
                            self.chain = []
                    if self.frame.stop is not None and self.index < len(self.lesson.decisions):
                        self.state = 'incompatible'
                        self.message = 'The duel ended before the recorded endpoint.'
                        break
                    if self.index == len(self.lesson.decisions) or self.lesson.decisions[self.index].actor == 'player':
                        break
                if self.index == len(self.lesson.decisions) and self.state == 'watch':
                    if self.outcome_verified():
                        self.state = 'complete'
                        self.message = self.outcome_message()
                    else:
                        self.state = 'incompatible'
                        self.message = 'The recorded outcome did not resolve as expected.'

            self.revision += 1
            return self.view()

    def chain_card_name(self, event: Event) -> str:
        with self.source_guard():
            if event.card_id is None:
                return 'An effect'
            return read_cards(self.duel.transport.source, {event.card_id})[event.card_id][1]

    def outcome_message(self) -> str:
        endpoint: object = self.lesson.completion.get('endpoint')
        messages: dict[str, str] = {
            'ash_resolved': 'Ash Blossom resolved, negating Lucina’s search; the intended add was lost.',
            'droll_resolved': 'Droll & Lock Bird resolved; the added card remains in hand, but further adds from the Main Deck are restricted this turn.',
            'purification_added_medius': 'Purification resolved and added Theorealized Medius to the hand.',
        }
        return messages.get(str(endpoint), 'The recorded outcome resolved.')

    def outcome_verified(self) -> bool:
        completion: dict[str, object] = self.lesson.completion
        endpoint: object = completion.get('endpoint')
        resolved: object = completion.get('resolved_chain_link')
        negated: object = completion.get('negated_chain_link')
        move: object = completion.get('move') or completion.get('discard')
        card_id: object = 31822037 if endpoint == 'purification_added_medius' else self.lesson.trigger.get('card_id')
        actor: int = 0 if endpoint == 'purification_added_medius' else 1
        expected: list[Decision] = [decision for decision in self.lesson.decisions if decision.actor == ('player' if actor == 0 else 'opponent') and decision.selection.card_id == card_id and decision.selection.action == ('yes' if actor == 0 else 'activate')]
        if len(expected) != 1:
            return False
        selection = expected[0].selection
        # Yes/no prompts use a generic confirmation description; the actual effect
        # identifier in the engine is the card's first indexed effect.
        description: int | None = int(card_id) << 20 if actor == 0 and isinstance(card_id, int) else selection.description
        starts: list[int] = [i for i, event in enumerate(self.events) if event.message_id == 70 and event.card_id == card_id and event.chain_link == resolved and event.description == description and event.previous is not None and event.previous.controller == actor and event.previous.location == selection.location and event.previous.sequence == selection.sequence]
        if not starts:
            return False
        start: int = starts[-1]
        ends: list[int] = [i for i in range(start, len(self.events)) if self.events[i].message_id == 74]
        if not ends:
            return False
        chain: list[Event] = self.events[start:ends[0] + 1]
        solving: list[int] = [i for i, event in enumerate(chain) if event.message_id == 72 and event.chain_link == resolved]
        if len(solving) != 1:
            return False
        solving_index: int = solving[0]
        finishes: list[int] = [i for i in range(solving_index + 1, len(chain)) if chain[i].message_id == 73 and chain[i].chain_link == resolved]
        if not finishes:
            return False
        finish: int = finishes[0]
        interval: list[Event] = chain[solving_index:finish + 1]
        if any(event.message_id == 72 for event in interval[1:]) or any(event.message_id in (75, 76) and event.chain_link == resolved for event in chain):
            return False
        if negated is not None and not any(event.message_id in (75, 76) and event.chain_link == negated for event in interval):
            return False
        if not isinstance(move, dict):
            return False
        activation_ends: list[int] = [i for i, event in enumerate(chain[:solving_index]) if event.message_id == 71 and event.chain_link == resolved]
        if 'discard' in completion and len(activation_ends) != 1:
            return False
        move_interval: list[Event] = chain[:activation_ends[0]] if 'discard' in completion else interval
        source: int = 2 if 'discard' in completion else int(move.get('from', -1))
        move_ok: bool = any(event.message_id == move.get('message_id') and event.card_id == move.get('card_id') and event.previous is not None and event.previous.controller == actor and event.previous.location == source and ('discard' not in completion or (event.previous.sequence == selection.sequence and event.reason is not None and bool(event.reason & REASON_COST))) and event.current is not None and event.current.controller == actor and event.current.location == move.get('to') for event in move_interval)
        retained: object = completion.get('retained_in_hand')
        retained_ok: bool = retained is None or any(card.card_id == retained and card.controller == 0 and card.location == 2 for card in self.frame.board)
        return move_ok and retained_ok

    def trigger_opportunity(self) -> bool:
        trigger_kind: object = self.lesson.trigger.get('kind')
        last_end: int = max((i for i, event in enumerate(self.events) if event.message_id == 74), default=-1)
        active: list[Event] = self.events[last_end + 1:]
        search_decisions: list[Decision] = [decision for decision in self.lesson.decisions if decision.actor == 'player' and decision.selection.action == 'activate' and decision.selection.card_id == 13597785]
        search_description: int | None = search_decisions[0].selection.description if search_decisions else None
        opportunity: bool = (trigger_kind == 'chain_to_lucina_search' and bool(active) and next((event.card_id == 13597785 and event.description == search_description for event in reversed(active) if event.message_id == 70), False)) or (trigger_kind == 'after_successful_add' and self.add_opportunity)
        return opportunity

    def legal_trigger(self) -> Choice | None:
        if self.trigger_used or not self.trigger_opportunity():
            return None
        responses: list[Decision] = [decision for decision in self.lesson.decisions if decision.actor == 'opponent' and decision.selection.action == 'activate' and decision.selection.card_id == self.lesson.trigger.get('card_id')]
        if len(responses) != 1:
            return None
        try:
            return match(responses[0], self.frame)
        except RecordingError:
            return None

    def practice(self, command: Command) -> View:
        with self.source_guard():
            try:
                verify_recording(self.lesson, self.setup, self.duel.transport.source)
                self.check_source()
            except RecordingError:
                self.state = 'incompatible'
                self.message = 'The recording no longer matches this installation.'
                self.revision += 1
                return self.view()
            if command.action == 'restart':
                self.duel.close()
                self.check_source()
                self.duel = Duel(self.setup, expected=self.expected) if self.expected is not None else Duel(self.setup)
                self.frame = self.duel.start()
                self.index = 0
                self.step = 0
                self.state = 'guided'
                self.history = []
                self.chain = []
                self.events = []
                self.message = ''
                self.pending = None
                self.internal_prompt_id = None
                self.tokens = {}
                self.trigger_used = False
                self.add_opportunity = False
                self.outcome_reported = False
                self.group_selected = set()
                self.revision += 1
                return self.view()
            if command.action == 'continue' and self.state == 'deviation' and self.pending is not None:
                choice: Choice = self.pending
                self.pending = None
                self.state = 'free'
                self.message = 'Continuing without guidance.'
            elif command.action == 'confirm' and self.state in ('guided', 'free'):
                if command.promptId != self.public_prompt_id or command.picks is None or len(command.picks) != 1 or command.picks[0] not in self.tokens or self.frame.prompt is None or self.frame.prompt.id != self.internal_prompt_id:
                    raise InvalidChoice('stale or invalid choice')
                choice = self.duel.confirm(self.frame.prompt.id, (self.tokens[command.picks[0]],))
                if self.state == 'guided':
                    if self.index >= len(self.lesson.decisions):
                        raise InvalidChoice('recorded decision unavailable')
                    decision: Decision = self.lesson.decisions[self.index]
                    group: tuple[Decision, ...] = self.lesson.decisions[self.index:self.index + 2]
                    fixed_group: bool = (len(group) == 2 and all(item.actor == 'player' and item.kind == 'select_unselect' and item.selection.action == 'select' for item in group) and self.index + 2 < len(self.lesson.decisions) and self.lesson.decisions[self.index + 2].kind == 'zone' and self.frame.prompt.kind == 'select_unselect')
                    if fixed_group:
                        selected_option: Option = choice.options[0]
                        matches: list[int] = [i for i, item in enumerate(group) if all(getattr(selected_option, key) == value for key, value in item.selection.model_dump(exclude_unset=True).items() if key != 'action')]
                        if len(matches) != 1 or selected_option.action not in ('select', 'unselect') or (selected_option.action == 'select') == (matches[0] in self.group_selected):
                            self.pending = choice
                            self.state = 'deviation'
                            self.message = decision.missed_goal or 'This choice changes the recorded line.'
                            self.revision += 1
                            return self.view()
                        if selected_option.action == 'select':
                            self.group_selected.add(matches[0])
                        else:
                            self.group_selected.remove(matches[0])
                    else:
                        try:
                            match(decision, self.frame)
                        except RecordingError:
                            self.state = 'free'
                            self.message = 'The recorded opportunity is no longer available.'
                        else:
                            if not equivalent(decision, choice, self.frame):
                                self.pending = choice
                                self.state = 'deviation'
                                self.message = decision.missed_goal or 'This choice changes the recorded line.'
                                self.revision += 1
                                return self.view()
                            self.index += 1
                            self.step += 1
                            if decision.explanation:
                                self.history.append(decision.explanation)
            else:
                raise SessionConflict('action is not available in this state')
            if choice.options[0].action != 'pass':
                self.add_opportunity = False
            self.frame = self.duel.submit(choice)
            self.internal_prompt_id = None
            if self.state == 'guided' and self.group_selected and (self.frame.prompt is None or self.frame.prompt.kind != 'select_unselect'):
                if self.group_selected == {0, 1}:
                    for item in self.lesson.decisions[self.index:self.index + 2]:
                        if item.explanation:
                            self.history.append(item.explanation)
                    self.index += 2
                    self.step += 2
                else:
                    self.state = 'incompatible'
                    self.message = 'The recorded material group ended unexpectedly.'
                self.group_selected = set()
            for _ in range(256):
                self.events.extend(self.frame.events)
                for event in self.frame.events:
                    if event.message_id == 50 and event.card_id == self.lesson.trigger.get('added_card_id') and event.previous is not None and event.previous.location == 1 and event.current is not None and event.current.controller == 0 and event.current.location == 2:
                        self.add_opportunity = True
                    if event.message_id == 70:
                        self.chain.append(f'Chain link {event.chain_link}: {self.chain_card_name(event)} activated')
                    elif event.message_id == 73:
                        self.history.append(f'Chain link {event.chain_link} finished')
                    elif event.message_id in (75, 76):
                        self.history.append(f'Chain link {event.chain_link} was negated')
                    elif event.message_id == 74:
                        self.chain = []
                if self.state == 'free' and self.trigger_used and not self.outcome_reported and any(event.message_id == 74 for event in self.frame.events):
                    activations: list[int] = [i for i, event in enumerate(self.events) if event.message_id == 70 and event.card_id == self.lesson.trigger.get('card_id') and event.previous is not None and event.previous.controller == 1]
                    if activations:
                        activation: int = activations[-1]
                        link: int | None = self.events[activation].chain_link
                        chain_end: int | None = next((i for i in range(activation, len(self.events)) if self.events[i].message_id == 74), None)
                        if chain_end is not None:
                            chain_events: list[Event] = self.events[activation:chain_end + 1]
                            if self.outcome_verified():
                                self.message = self.outcome_message()
                            elif link is not None and any(event.message_id in (75, 76) and event.chain_link == link for event in chain_events):
                                self.message = 'The interruption was countered and did not resolve.'
                            else:
                                self.message = 'The interruption outcome could not be verified.'
                            self.history.append(self.message)
                            self.outcome_reported = True
                if self.frame.stop is not None:
                    if self.state == 'free' and not self.trigger_used and not self.outcome_reported and self.lesson.trigger.get('kind') in ('chain_to_lucina_search', 'after_successful_add'):
                        self.message = 'The scripted interruption did not occur.'
                        self.history.append(self.message)
                        self.outcome_reported = True
                    self.state = 'ended'
                    self.message = (self.message + ' ' if self.outcome_reported else '') + 'The duel ended.'
                    break
                prompt: Prompt | None = self.frame.prompt
                if prompt is None:
                    self.state = 'incompatible'
                    self.message = 'The duel did not provide a supported prompt.'
                    break
                if self.state == 'guided' and self.index == len(self.lesson.decisions):
                    self.state = 'free'
                    self.message = self.outcome_message() + ' Continue playing freely.' if self.outcome_verified() else 'The recorded outcome did not resolve as expected; continue playing freely.'
                    self.outcome_reported = True
                if prompt.actor == 'player':
                    if self.state == 'guided' and not self.group_selected:
                        try:
                            match(self.lesson.decisions[self.index], self.frame)
                        except RecordingError:
                            self.state = 'free'
                            self.message = 'The recorded opportunity is no longer available.'
                    break
                trigger_kind: object = self.lesson.trigger.get('kind')
                trigger_choice = self.legal_trigger()
                if self.state == 'guided':
                    try:
                        opponent_choice: Choice = match(self.lesson.decisions[self.index], self.frame)
                        if opponent_choice.options[0].action != 'pass' and (opponent_choice.options[0].action != 'activate' or opponent_choice.options[0].card_id != self.lesson.trigger.get('card_id')):
                            raise RecordingError('unsupported opponent response')
                        if opponent_choice.options[0].action == 'activate' and opponent_choice != trigger_choice:
                            raise RecordingError('recorded trigger was not observed')
                        if trigger_choice is not None and opponent_choice != trigger_choice:
                            raise RecordingError('recorded response missed observed opportunity')
                    except (RecordingError, IndexError):
                        self.state = 'free'
                        self.message = 'The recorded opportunity is no longer available.'
                    else:
                        self.index += 1
                        if opponent_choice.options[0].action == 'activate':
                            self.trigger_used = True
                        self.add_opportunity = False
                        self.frame = self.duel.submit(opponent_choice)
                        continue
                if trigger_choice is not None:
                    self.trigger_used = True
                    self.add_opportunity = False
                    self.frame = self.duel.submit(trigger_choice)
                    continue
                if trigger_kind == 'after_successful_add':
                    self.add_opportunity = False
                passing: list[Option] = [option for option in prompt.options if option.action == 'pass']
                if len(passing) != 1:
                    self.state = 'incompatible'
                    self.message = 'The opponent has no supported legal response.'
                    break
                self.frame = self.duel.submit(self.duel.confirm(prompt.id, (passing[0].id,)))
            else:
                self.state = 'incompatible'
                self.message = 'The duel exceeded the automatic transition limit.'
            self.revision += 1
            return self.view()

    def close(self) -> None:
        if not self.closed:
            self.closed = True
            if self.duel_ready:
                self.duel.close()
