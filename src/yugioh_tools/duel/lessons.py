"""Versioned lesson records and fail-closed semantic choice matching."""

import hashlib
import json
import os
import re
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from yugioh_tools.duel.core import CardSource, Choice, Frame, GameplayCard, Option, Setup, SourceChanged, SourceError, SourceStamp, check_source, load_setups, read_cards, resolve_source, source_stamp, stamp_source


class RecordingError(ValueError):
    """A recording cannot be safely applied to the current frame."""


class Selection(BaseModel):
    model_config = ConfigDict(frozen=True, extra='forbid')
    action: str
    card_id: int | None = None
    controller: int | None = None
    location: int | None = None
    sequence: int | None = None
    position: int | None = None
    description: int | None = None
    flag: int | None = None


class Decision(BaseModel):
    model_config = ConfigDict(frozen=True, extra='forbid')
    actor: Literal['player', 'opponent']
    kind: Literal['chain', 'idle', 'zone', 'position', 'select_card', 'select_unselect', 'yes_no']
    selection: Selection
    equivalent_sequences: tuple[int, ...] = ()
    explanation: str = ''
    missed_goal: str = ''
    checkpoint: dict[str, object] = Field(default_factory=dict)

    @model_validator(mode='after')
    def validate_equivalence(self) -> 'Decision':
        if self.equivalent_sequences and (self.kind != 'zone' or self.selection.sequence is None or self.selection.controller is None or self.selection.location is None):
            raise ValueError('zone equivalence requires a concrete controller, location and sequence')
        return self


class Lesson(BaseModel):
    model_config = ConfigDict(frozen=True, extra='forbid')
    id: str
    version: Literal[1]
    setup: str
    title: str
    objective: str
    scope: str
    sources: tuple[str, ...]
    decisions: tuple[Decision, ...]
    trigger: dict[str, object]
    completion: dict[str, object]
    fingerprint: dict[str, str]


class PublicCard(BaseModel):
    id: int
    name: str
    text: str
    position: int


class LessonContext(BaseModel):
    format: str
    date: str
    banlist: str


class LessonSummary(BaseModel):
    id: str
    title: str
    objective: str
    scope: str
    sources: tuple[str, ...]
    hand: list[PublicCard] = Field(default_factory=list)
    training: str = 'Fixed training openings are selected from the full Hank decks; four unspecified player-hand cards are replaced by training selections, not source-deck substitutions. Decks are deterministic rather than shuffled, and the opponent follows a scripted response policy.'
    guideId: str | None = None
    comboId: str | None = None
    availability: Literal['ready', 'source_unavailable', 'incompatible'] = 'incompatible'
    context: LessonContext | None = None


Source = Literal['ready', 'missing', 'unreadable', 'busy', 'incompatible']


class Catalog(BaseModel):
    source: Source
    provider: Literal['Omega', 'Ignis'] | None = None
    rows: list[LessonSummary]
    playable: dict[str, Lesson]
    setups: dict[str, Setup] = Field(default_factory=dict)


def recording_fingerprint(setup: Setup, source: CardSource | None = None) -> dict[str, str]:
    root: Path = Path(__file__).resolve().parents[3]
    selected: CardSource = source if source is not None else resolve_source(root)
    cards: dict[int, tuple[GameplayCard, str, str]] = read_cards(selected, setup.required_ids())
    scripts: Path = root / '.cache/duel/current/scripts'
    script_hash = hashlib.sha256()
    script_paths: list[tuple[str, ...]] = []
    pending: list[tuple[str, ...]] = [()]
    while pending:
        directory: tuple[str, ...] = pending.pop()
        with os.scandir(os.path.join(scripts, *directory)) as entries:
            for entry in entries:
                parts: tuple[str, ...] = (*directory, entry.name)
                if entry.is_dir(follow_symlinks=False):
                    pending.append(parts)
                elif entry.is_file():
                    script_paths.append(parts)
    for parts in sorted(script_paths):
        script_hash.update('/'.join(parts).encode() + b'\0')
        with open(os.path.join(scripts, *parts), 'rb') as script:
            script_hash.update(hashlib.sha256(script.read()).digest())
    return {
        'setup': hashlib.sha256(setup.model_dump_json().encode()).hexdigest(),
        'lock': hashlib.sha256((root / 'native/duel/lock.json').read_bytes()).hexdigest(),
        'worker': hashlib.sha256((root / 'native/duel/worker.cpp').read_bytes()).hexdigest(),
        'scripts': script_hash.hexdigest(),
        f'{selected.provider}_rows': hashlib.sha256(json.dumps([cards[card][0].model_dump(mode='json') for card in sorted(cards)], sort_keys=True, separators=(',', ':')).encode()).hexdigest(),
    }


def verify_recording(lesson: Lesson, setup: Setup, source: CardSource) -> None:
    keys: set[str] = {'setup', 'lock', 'worker', 'scripts', 'omega_rows'}
    fingerprint: dict[str, str] = lesson.fingerprint
    if set(fingerprint) not in (keys, keys | {'ignis_rows'}) or any(re.fullmatch(r'[0-9a-f]{64}', value) is None for value in fingerprint.values()):
        raise RecordingError('invalid recording fingerprint')
    active: set[str] = {'setup', 'lock', 'worker', 'scripts', f'{source.provider}_rows'}
    if not active <= fingerprint.keys() or {key: fingerprint[key] for key in active} != recording_fingerprint(setup, source):
        raise RecordingError('recording fingerprint mismatch')


def load_lessons(directory: Path | None = None) -> dict[str, Lesson]:
    root: Path = directory if directory is not None else Path(__file__).resolve().parents[3] / 'data' / 'duel'
    lessons: dict[str, Lesson] = {}
    project_root: Path = Path(__file__).resolve().parents[3]
    stamp: SourceStamp | None = None
    try:
        for path in sorted(root.glob('*.json')):
            if path.name == 'setup.json':
                continue
            try:
                raw: object = json.loads(path.read_text())
                if not isinstance(raw, dict) or raw.get('version') != 1:
                    raise RecordingError(f'{path}: unsupported lesson version')
                lesson: Lesson = Lesson.model_validate(raw)
            except (OSError, ValueError, ValidationError) as error:
                raise RecordingError(f'{path}: invalid lesson: {error}') from error
            if lesson.id in lessons:
                raise RecordingError(f'{path}: duplicate lesson id {lesson.id}')
            try:
                setups: dict[str, Setup] = load_setups(root / 'setup.json')
                if lesson.setup not in setups:
                    raise RecordingError(f'{path}: recording fingerprint mismatch')
                if stamp is None:
                    stamp = source_stamp(project_root)
                verify_recording(lesson, setups[lesson.setup], stamp.source)
            except RecordingError:
                raise
            except (OSError, ValueError, KeyError, SourceError) as error:
                raise RecordingError(f'{path}: cannot verify recording fingerprint: {error}; check .cache/duel-provider.json and, for Omega, config.local.json, config.json or data/sources.json') from error
            lessons[lesson.id] = lesson
    finally:
        if stamp is not None:
            try:
                if source_stamp(project_root) != stamp:
                    raise SourceChanged()
            except (OSError, SourceError) as error:
                raise SourceChanged() from error

    return lessons


def lesson_catalog(directory: Path | None = None, source: CardSource | None = None, expected: SourceStamp | None = None) -> Catalog:
    root: Path = Path(__file__).resolve().parents[3]
    folder: Path = directory if directory is not None else root / 'data/duel'
    if not folder.is_dir():
        raise RecordingError(f'{folder}: lesson directory unavailable')
    entries: list[tuple[dict, LessonSummary]] = []
    counts: dict[str, int] = {}
    for path in sorted(folder.glob('*.json')):
        if path.name == 'setup.json':
            continue
        try:
            raw: object = json.loads(path.read_text())
            if not isinstance(raw, dict):
                continue
            identifier: object = raw.get('id')
            if not isinstance(identifier, str) or not identifier:
                continue
            counts[identifier] = counts.get(identifier, 0) + 1
            summary: LessonSummary = LessonSummary.model_validate({key: raw[key] for key in ('id', 'title', 'objective', 'scope', 'sources')})
            entries.append((raw, summary))
        except (OSError, ValueError, KeyError, ValidationError):
            continue
    entries = [(raw, row) for raw, row in entries if counts[row.id] == 1]
    try:
        setup_data: object = json.loads((folder / 'setup.json').read_text())
        if not isinstance(setup_data, dict) or setup_data.get('schema_version') != 1 or not isinstance(setup_data.get('setups'), dict):
            raise ValueError('invalid setup schema')
    except (OSError, ValueError):
        setup_data = {}
    try:
        context: LessonContext | None = LessonContext.model_validate(setup_data)
    except ValidationError:
        context = None
    for _, row in entries:
        row.context = context
    selected: CardSource | None = source
    try:
        selected = selected if selected is not None else resolve_source(root)
        check_source(selected)
    except SourceError as error:
        provider: Literal['Omega', 'Ignis'] | None = None
        if selected is not None:
            provider = 'Omega' if selected.provider == 'omega' else 'Ignis'
        else:
            provider = error.provider
        for _, row in entries:
            row.availability = 'source_unavailable'
        return Catalog(source=error.code, provider=provider, rows=[row for _, row in entries], playable={})
    try:
        captured: SourceStamp = expected if expected is not None else stamp_source(selected)
        if captured.source != selected or stamp_source(selected) != captured:
            raise SourceChanged()
    except OSError as error:
        raise SourceChanged() from error
    playable: dict[str, Lesson] = {}
    selected_setups: dict[str, Setup] = {}
    try:
        for raw, row in entries:
            try:
                lesson: Lesson = Lesson.model_validate(raw)
                values: object = setup_data['setups'][lesson.setup]
                if not isinstance(values, dict):
                    raise ValueError('invalid setup')
                setup: Setup = Setup(id=lesson.setup, format=setup_data['format'], date=setup_data['date'], banlist=setup_data['banlist'], deck_source_id=setup_data['deck_source_id'], auxiliary_ids=setup_data['auxiliary_ids'], rules=setup_data['rules'], **values)
                verify_recording(lesson, setup, selected)
                cards: dict[int, tuple[GameplayCard, str, str]] = read_cards(selected, setup.required_ids())
                hand: list[PublicCard] = [PublicCard(id=card_id, name=cards[card_id][1], text=cards[card_id][2], position=0) for card_id in setup.player.opening_hand]
                row.hand = hand
                row.availability = 'ready'
                playable[lesson.id] = lesson
                selected_setups[lesson.id] = setup
            except (OSError, ValueError, KeyError, TypeError, ValidationError):
                continue
    except SourceError as error:
        for _, row in entries:
            row.availability = 'source_unavailable'
            row.hand = []
        return Catalog(source=error.code, provider=selected.provider.title(), rows=[row for _, row in entries], playable={})
    finally:
        try:
            current: SourceStamp = source_stamp(root) if source is None else stamp_source(selected)
        except (OSError, SourceError) as error:
            raise SourceChanged() from error
        if current != captured:
            raise SourceChanged()
    return Catalog(source='ready', provider=selected.provider.title(), rows=[row for _, row in entries], playable=playable, setups=selected_setups)


def match(decision: Decision, frame: Frame) -> Choice:
    prompt = frame.prompt
    if prompt is None or prompt.actor != decision.actor or prompt.kind != decision.kind:
        raise RecordingError('expected prompt is absent or changed')
    selected: dict[str, object] = decision.selection.model_dump(exclude_unset=True)
    candidates: list[Option] = [option for option in prompt.options if all(getattr(option, key) == value for key, value in selected.items())]
    if len(candidates) != 1:
        raise RecordingError('missing recorded choice' if not candidates else 'ambiguous recorded choice')
    return Choice(prompt_id=prompt.id, picks=(candidates[0].id,), options=(candidates[0],))


def equivalent(decision: Decision, choice: Choice, frame: Frame) -> bool:
    prompt = frame.prompt
    if prompt is None or prompt.actor != decision.actor or prompt.kind != decision.kind or choice.prompt_id != prompt.id or len(choice.picks) != 1:
        return False
    try:
        match(decision, frame)
    except RecordingError:
        return False
    options: list[Option] = [option for option in prompt.options if option.id == choice.picks[0]]
    if len(options) != 1 or choice.options != (options[0],):
        return False
    selected: dict[str, object] = decision.selection.model_dump(exclude_unset=True)
    option: Option = options[0]
    return all(getattr(option, key) == value or (key == 'sequence' and option.sequence in decision.equivalent_sequences) for key, value in selected.items())
