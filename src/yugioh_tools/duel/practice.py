"""Private local practice inventory and fixed native launcher."""
import hashlib
import json
import os
import subprocess
import selectors
import signal
import tempfile
import time
import threading
import sqlite3
from collections import Counter
from datetime import date

from yugioh_tools.banlists import normalized_name, copy_limit
from yugioh_tools.handtraps import active_banlist
from yugioh_tools.models import BanlistEntry, BanlistSnapshot
from pathlib import Path
from typing import Literal, Annotated

from pydantic import BaseModel, ConfigDict, Field

from yugioh_tools.duel.guided import inventory, replay_player
from yugioh_tools.lessons import CardCopy, LessonDocument, Seat, Setup, Slug, parse_lesson


def read_local_record(path: Path) -> bytes:
    try:
        if path.is_symlink() or path.resolve(strict=True) != path or not path.is_file() or path.stat().st_size > 1048576:
            raise ValueError('Invalid local practice record.')
        return path.read_bytes()
    except (OSError, RuntimeError) as error:
        raise ValueError('Invalid local practice record.') from error


class LaunchRequest(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    lessonId: Slug
    revision: int = Field(ge=1)
    sha256: str | None = Field(default=None, pattern=r'^[0-9a-f]{64}$')


class CardCheckRequest(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    main: list[Annotated[int, Field(gt=0, le=4294967295)]] = Field(max_length=60)
    extra: list[Annotated[int, Field(gt=0, le=4294967295)]] = Field(max_length=15)


class NativeEntry(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    id: Slug
    revision: int = Field(ge=1)
    sha256: str = Field(pattern=r'^[0-9a-f]{64}$')


class NativeManifest(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    version: int = Field(ge=1, le=1)
    lessons: list[NativeEntry] = Field(max_length=64)


class VariantEvidence(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    status: Literal['passed', 'failed']
    outcome: str


class ValidationEvidence(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    sha256: str = Field(pattern=r'^[0-9a-f]{64}$')
    engine: str
    unity: str
    variants: dict[Slug, VariantEvidence]
    art: list[int]


class PracticeError(Exception):
    def __init__(self, status: int, message: str) -> None:
        self.status: int = status
        super().__init__(message)


class Practice:
    def __init__(self, root: Path, package: Path | None) -> None:
        self.root: Path = root.resolve()
        self.package: Path | None = package.resolve() if package else None
        self.lock: threading.Lock = threading.Lock()
        self.process: subprocess.Popen | None = None
        self.validation_lock: threading.Lock = threading.Lock()

    def check_cards(self, seats: list[tuple[list[int], list[int]]]) -> None:
        package: Path | None = self.package
        if package is None:
            raise PracticeError(503, 'Card legality data unavailable.')
        database: Path = package / 'Data/locales/en-US/cards.cdb'
        if database.is_symlink() or not database.is_file():
            raise PracticeError(503, 'Card legality data unavailable.')
        try:
            today: date = date.today()
            snapshot: BanlistSnapshot = active_banlist(self.root / 'data', today)
            restrictions: dict[str, BanlistEntry] = {normalized_name(entry.name): entry for entry in snapshot.entries}
            with sqlite3.connect(database.resolve().as_uri() + '?mode=ro', uri=True) as connection:
                section: str
                cards: list[int]
                card: int
                for main, extra_cards in seats:
                    counts: Counter[int] = Counter()
                    names: dict[int, set[str]] = {}
                    for section, cards in (('main', main), ('extra', extra_cards)):
                        for card in cards:
                            row: tuple[int, int, str] | None = connection.execute('SELECT d.alias, d.type, t.name FROM datas d JOIN texts t ON t.id=d.id WHERE d.id=?', (card,)).fetchone()
                            if row is None:
                                raise PracticeError(422, f'Card {card} in {section} is missing from the card database.')
                            alias: int
                            card_type: int
                            name: str
                            alias, card_type, name = row
                            if card_type & 0x4000:
                                raise PracticeError(422, f'Card {card} in {section} is a token.')
                            extra: bool = bool(card_type & (0x40 | 0x2000 | 0x800000 | 0x4000000))
                            if extra != (section == 'extra'):
                                raise PracticeError(422, f'Card {card} is in the wrong deck section ({section}).')
                            canonical: int = alias or card
                            canonical_row: tuple[str] | None = connection.execute('SELECT name FROM texts WHERE id=?', (canonical,)).fetchone()
                            if canonical_row is None:
                                raise PracticeError(503, 'Card database is incomplete.')
                            counts[canonical] += 1
                            names.setdefault(canonical, set()).update((normalized_name(name), normalized_name(canonical_row[0])))
                    code: int
                    count: int
                    for code, count in counts.items():
                        entries: list[BanlistEntry] = [restrictions[name] for name in names[code] if name in restrictions]
                        if count > copy_limit(entries, today):
                            raise PracticeError(422, f'Card {code} has {count} copies; the permitted limit is {copy_limit(entries, today)}.')
        except PracticeError:
            raise
        except (OSError, ValueError, sqlite3.Error) as error:
            raise PracticeError(503, 'Card legality data unavailable.') from error

    def validate(self, data: bytes) -> None:
        try:
            document: LessonDocument = parse_lesson(data)
        except (ValueError, UnicodeError) as error:
            raise PracticeError(400, 'Invalid lesson document.') from error
        package: Path | None = self.package
        if package is None:
            raise PracticeError(503, 'Validation engine unavailable.')
        executable: Path = package / 'validate-lesson'
        database: Path = package / 'Data/locales/en-US/cards.cdb'
        if executable.is_symlink() or database.is_symlink() or not executable.is_file() or not os.access(executable, os.X_OK) or not database.is_file():
            raise PracticeError(503, 'Validation engine unavailable.')
        setups: list[Setup] = [document.setup] + [variant.setup for variant in document.graph.variants if variant.setup is not None]
        seats: list[tuple[list[int], list[int]]] = [([card.passcode for card in seat.main], [card.passcode for card in seat.extra]) for setup in setups for seat in (setup.player, setup.opponent)]
        self.check_cards(seats)
        if not self.validation_lock.acquire(blocking=False):
            raise PracticeError(409, 'Validation is busy.')
        try:
            try:
                with tempfile.TemporaryFile() as input_file:
                    input_file.write(data)
                    input_file.seek(0)
                    process: subprocess.Popen[bytes] = subprocess.Popen([str(executable)], stdin=input_file, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, start_new_session=True)
                    try:
                        output: bytearray = bytearray()
                        deadline: float = time.monotonic() + 30
                        assert process.stdout is not None
                        with selectors.DefaultSelector() as selector:
                            selector.register(process.stdout, selectors.EVENT_READ)
                            while True:
                                remaining: float = deadline - time.monotonic()
                                if remaining <= 0 or not selector.select(remaining):
                                    raise subprocess.TimeoutExpired(str(executable), 30)
                                chunk: bytes = os.read(process.stdout.fileno(), 16385 - len(output))
                                if not chunk:
                                    break
                                output.extend(chunk)
                                if len(output) > 16384:
                                    raise PracticeError(503, 'Validation engine failed.')
                        remaining = deadline - time.monotonic()
                        if remaining <= 0:
                            raise subprocess.TimeoutExpired(str(executable), 30)
                        if process.wait(timeout=remaining) != 0:
                            raise PracticeError(503, 'Validation engine failed.')
                    finally:
                        try:
                            os.killpg(process.pid, signal.SIGKILL)
                        except ProcessLookupError:
                            pass
                        process.stdout.close()
                        process.wait()
                def unique(pairs: list[tuple[str, object]]) -> dict[str, object]:
                    value: dict[str, object] = {}
                    for key, item in pairs:
                        if key in value:
                            raise ValueError('duplicate key')
                        value[key] = item
                    return value
                response: object = json.loads(output, object_pairs_hook=unique)
                if isinstance(response, dict) and set(response) == {'valid'} and response['valid'] is True:
                    return
                if isinstance(response, dict) and set(response) == {'valid', 'reason'} and response['valid'] is False and isinstance(response['reason'], str) and response['reason'].strip() and len(response['reason']) <= 1000:
                    raise PracticeError(422, response['reason'])
                raise PracticeError(503, 'Invalid validation engine response.')
            except subprocess.TimeoutExpired as error:
                raise PracticeError(504, 'Validation engine timed out.') from error
            except (OSError, ValueError, UnicodeError) as error:
                raise PracticeError(503, 'Validation engine unavailable.') from error
        finally:
            self.validation_lock.release()

    def catalog(self) -> dict[str, object]:
        manifest: NativeManifest = NativeManifest.model_validate_json(read_local_record(self.root / 'data/practice/native.json'))
        trusted: dict[str, NativeEntry] = {entry.id: entry for entry in manifest.lessons}
        if len(trusted) != len(manifest.lessons):
            raise ValueError('duplicate native lesson id')
        baseline: Path = self.root / 'engine/mdpro3/examples/herald-nibiru.ygolesson'
        files: list[Path] = [baseline] + sorted((self.root / 'data/practice').glob('*/*.ygolesson')) + sorted((self.root / 'data/practice').glob('*.ygolesson'))
        rows: list[dict[str, object]] = []
        package: Path | None = self.package
        available: bool = False
        try:
            available = package is not None and (package / 'MDPro3.app/Contents/MacOS/MDPro3').is_file() and os.access(package / 'MDPro3.app/Contents/MacOS/MDPro3', os.X_OK) and (package / 'Data').is_dir() and (package / 'Art').is_dir() and (package / 'Data/script.zip').is_file() and (package / 'Data/locales/en-US/cards.cdb').is_file() and (package / 'lesson-runtime-v2.txt').is_file() and (package / 'lesson-runtime-v2.txt').read_bytes() == b'lesson-runtime-v2\n'
        except OSError:
            available = False
        for path in files:
            try:
                if path.is_symlink() or path.resolve() != path or not path.is_file() or path.stat().st_size > 1048576:
                    continue
                data: bytes = path.read_bytes()
                document: LessonDocument = parse_lesson(data)
            except (OSError, ValueError):
                continue
            allowed: Path = baseline if document.id == 'herald-nibiru-exercise' else self.root / 'data/practice' / f'{document.id}.ygolesson'
            entry: NativeEntry | None = trusted.get(document.id) if path == allowed else None
            verified: bool = entry is not None and entry.revision == document.revision and hashlib.sha256(data).hexdigest() == entry.sha256
            evidence_valid: bool = False
            art: list[int] = []
            failed_variant: str | None = None
            if verified:
                try:
                    evidence: ValidationEvidence = ValidationEvidence.model_validate_json(read_local_record(self.root / 'data/practice/validation' / document.id / f'{document.revision}.json'))
                    setups: list[Setup] = [document.setup] + [variant.setup for variant in document.graph.variants if variant.setup is not None]
                    required_art: set[int] = {card.passcode for setup in setups for seat in (setup.player, setup.opponent) for card in seat.main + seat.extra}
                    failed_variant = next((variant_id for variant_id, result in evidence.variants.items() if result.status == 'failed'), None)
                    evidence_valid = (evidence.sha256 == hashlib.sha256(data).hexdigest()
                                      and evidence.engine == 'lesson-runtime-v2'
                                      and evidence.unity == '6000.0.24f1'
                                      and set(evidence.variants) == {variant.id for variant in document.graph.variants}
                                      and all(value.status == 'passed' and value.outcome.strip() for value in evidence.variants.values())
                                      and set(evidence.art) == required_art
                                      and len(evidence.art) == len(required_art))
                    art = evidence.art
                except (OSError, ValueError):
                    pass
            assets_available: bool = available and package is not None and all((package / 'Art' / f'{card}.jpg').is_file() for card in art)
            ready: bool = evidence_valid and assets_available
            gap: str = next((node.unresolved for node in document.graph.nodes if node.unresolved), f'No native validation for {document.title}; setup and outcomes require review.')
            reason: str = 'Native launch available.' if ready else 'Set YGOTOOLS_MDPRO3_ROOT to a compatible lesson-runtime-v2 package with MDPro3.app, Data/script.zip, Data/locales/en-US/cards.cdb and required Art.' if evidence_valid else gap if not verified else f'Validation failed for variant {failed_variant}.' if failed_variant else 'Validation evidence is missing or does not match this lesson and its variants.'
            rows.append({'kind': 'practice' if verified else 'study', 'id': document.id, 'title': document.title, 'revision': document.revision, 'objective': document.objective, 'provenance': document.provenance, 'ready': ready, 'reason': reason, 'steps': [node.note or node.unresolved or node.action for node in document.graph.nodes]})
            if verified and entry is not None:
                rows[-1]['sha256'] = entry.sha256
        rows.extend(row for row, _, _ in inventory(self.root))
        return {'lessons': rows}

    def launch(self, lesson_id: str, revision: int, sha256: str | None = None) -> None:
        with self.lock:
            rows: object = self.catalog()['lessons']
            assert isinstance(rows, list)
            matches: list[dict[str, object]] = [row for row in rows if row['id'] == lesson_id and row['ready']]
            if not any(row['id'] == lesson_id for row in rows):
                raise PracticeError(404, 'Lesson not found.')
            if not matches or matches[0]['revision'] != revision:
                matching: list[dict[str, object]] = [row for row in rows if row['id'] == lesson_id and row['revision'] == revision]
                if any(row.get('kind') in ('guided', 'replay') for row in matching):
                    raise PracticeError(503, str(matching[0]['reason']))
                if any(str(row['reason']).startswith('Set YGOTOOLS') for row in matching):
                    raise PracticeError(503, 'Set YGOTOOLS_MDPRO3_ROOT to a compatible lesson-runtime-v2 package with MDPro3.app, Data/script.zip, Data/locales/en-US/cards.cdb and Art.')
                raise PracticeError(409, 'Lesson is stale or unavailable; refresh the catalog.')
            if matches[0].get('kind') in ('guided', 'replay') and sha256 != matches[0].get('sha256'):
                raise PracticeError(409, 'Lesson changed; refresh the catalog.')
            if self.process is not None and self.process.poll() is None:
                raise PracticeError(409, 'A launched lesson is already running.')
            selected: tuple[dict[str, object], Path, Path] | None = next((item for item in inventory(self.root) if item[0]['id'] == lesson_id and item[0]['revision'] == revision and item[0]['ready']), None)
            if selected is not None:
                if selected[0]['sha256'] != matches[0].get('sha256'):
                    raise PracticeError(409, 'Lesson changed; refresh the catalog.')
                try:
                    cache: Path = Path(os.environ.get('LESSON_REPLAY_CACHE', str(self.root / 'data/cache/duelingbook'))).resolve()
                    data: bytes = read_local_record(selected[1])
                    if hashlib.sha256(data).hexdigest() != sha256:
                        raise PracticeError(409, 'Lesson changed; refresh the catalog.')
                    try:
                        with sqlite3.connect(cache / 'index.sqlite3') as db:
                            cached: tuple[bytes, str] | None = db.execute('SELECT data, sha256 FROM guided_lessons WHERE id=? AND revision=?', (lesson_id, revision)).fetchone()
                        if cached is not None and cached[1] == sha256 and hashlib.sha256(cached[0]).hexdigest() == sha256:
                            data = cached[0]
                    except sqlite3.Error:
                        pass
                    destination: Path = self.root / '.cache/native-lessons/playback'
                    destination.mkdir(parents=True, exist_ok=True)
                    with tempfile.NamedTemporaryFile(dir=destination, prefix='staging-', delete=False) as staged:
                        staged.write(data)
                        staged_path: Path = Path(staged.name)
                    source: Path = destination / (lesson_id + '-' + sha256 + '.ygolesson')
                    os.replace(staged_path, source)
                except (OSError, ValueError) as error:
                    raise PracticeError(503, 'Could not stage the lesson.') from error
                player: Path = replay_player()
                executable: Path = player / 'MDPro3.app/Contents/MacOS/MDPro3'
                try:
                    (self.root / '.cache/native-lessons').mkdir(parents=True, exist_ok=True)
                    self.process = subprocess.Popen([str(executable), '--lesson', str(source), '--lesson-data', str(selected[2]), '-screen-fullscreen', '0', '-screen-width', '1280', '-screen-height', '800', '-logFile', str(self.root / '.cache/native-lessons/player.log')], shell=False)
                    return
                except OSError as error:
                    raise PracticeError(503, 'Could not start MDPro3; check the local installation.') from error
            if matches[0].get('kind') in ('guided', 'replay'):
                raise PracticeError(409, 'Lesson changed; refresh the catalog.')
            package: Path | None = self.package
            if package is None:
                raise PracticeError(503, 'Set YGOTOOLS_MDPRO3_ROOT to the MDPro3 package folder.')
            executable: Path = package / 'MDPro3.app/Contents/MacOS/MDPro3'
            if not executable.is_file() or not os.access(executable, os.X_OK) or not (package / 'Data').is_dir() or not (package / 'Art').is_dir():
                raise PracticeError(503, 'MDPro3 app, Data, or Art is missing from the configured package.')
            log: Path = self.root / '.cache/native-lessons/player.log'
            try:
                log.parent.mkdir(parents=True, exist_ok=True)
                lesson: Path = self.root / 'engine/mdpro3/examples/herald-nibiru.ygolesson' if lesson_id == 'herald-nibiru-exercise' else self.root / 'data/practice' / f'{lesson_id}.ygolesson'
                self.process = subprocess.Popen([str(executable), '--lesson', str(lesson), '--lesson-data', str(package), '-screen-fullscreen', '0', '-screen-width', '1280', '-screen-height', '800', '-logFile', str(log)], shell=False)
            except OSError as error:
                raise PracticeError(503, 'Could not start MDPro3; check the local installation.') from error
