"""Local-only static server; duel API dispatch is not yet implemented."""

import errno
import json
import mimetypes
import os
import pickle
import re
import sqlite3
from contextlib import closing
import select
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from multiprocessing.connection import Connection
from pathlib import Path
from typing import Annotated, Callable, Literal
from urllib.parse import unquote, urlsplit

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from yugioh_tools.duel.replay_glossary import ReplayGlossary, ID
from yugioh_tools.duel.core import Duel, GameplayCard, InvalidChoice, Setup, SourceChanged, SourceError, SourceStamp, source_stamp, load_setups, read_cards, resolve_database
from yugioh_tools.duel.lessons import Lesson, lesson_catalog, load_lessons
from yugioh_tools.duel.session import Command, Session, SessionConflict, View
from yugioh_tools.duel.guided import inventory
from yugioh_tools.duel.practice import CardCheckRequest, LaunchRequest, Practice, PracticeError


class CreateRequest(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    lessonId: str = Field(min_length=1)
    mode: Literal['watch', 'practice']


class CommandRequest(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    sessionId: str = Field(min_length=1)
    revision: int = Field(ge=0)


class ConfirmRequest(CommandRequest):
    action: Literal['confirm']
    promptId: str = Field(min_length=1)
    picks: list[str]


class SeekRequest(CommandRequest):
    action: Literal['seek']
    step: int = Field(ge=0)


class SimpleRequest(CommandRequest):
    action: Literal['continue', 'restart', 'next', 'close']


command_adapter: TypeAdapter = TypeAdapter(Annotated[ConfirmRequest | SeekRequest | SimpleRequest, Field(discriminator='action')])


def source_unchanged(root: Path, expected: SourceStamp) -> bool:
    try:
        return source_stamp(root) == expected
    except (OSError, SourceError):
        return False


def _session_process(connection: Connection, lesson: Lesson, mode: Literal['watch', 'practice'], factory: Callable, expected: SourceStamp | None = None, setup: Setup | None = None) -> None:
    session: Session | None = None
    try:
        connection.send(('ready', os.getpid()))
        root: Path = Path(__file__).resolve().parents[3]
        if expected is not None and not source_unchanged(root, expected):
            raise SourceChanged()
        session = factory(lesson, mode, expected=expected, setup=setup) if expected is not None else factory(lesson, mode)
        if expected is None and isinstance(session, Session):
            expected = session.expected
        view: View = session.view()
        if expected is not None and not source_unchanged(root, expected):
            raise SourceChanged()
        connection.send(('view', (view, expected) if expected is not None else view))
        while True:
            operation, command = connection.recv()
            if operation == 'close':
                session.close()
                session = None
                connection.send(('closed', None))
                break
            try:
                if expected is not None and not source_unchanged(root, expected):
                    raise SourceChanged()
                result: View = session.apply(command)
                if expected is not None and not source_unchanged(root, expected):
                    raise SourceChanged()
                connection.send(('view', result))
            except InvalidChoice:
                connection.send(('illegal', None))
            except SessionConflict:
                connection.send(('conflict', None))
    except (EOFError, BrokenPipeError):
        pass
    except SourceChanged:
        try:
            connection.send(('source_changed', None))
        except (OSError, EOFError):
            pass
    except BaseException:
        try:
            connection.send(('unavailable', None))
            connection.recv()
        except (OSError, EOFError):
            pass
    finally:
        if session is not None:
            try:
                session.close()
            except BaseException:
                pass
        connection.close()


class _SessionProxy:
    initialization_timeout: float = 30

    def __init__(self, lesson: Lesson, mode: Literal['watch', 'practice'], factory: Callable = Session, expected: SourceStamp | None = None, setup: Setup | None = None) -> None:
        self.expected: SourceStamp | None = expected
        self.scratch: tempfile.TemporaryDirectory[str] = tempfile.TemporaryDirectory(prefix='duel-session-')
        parent_socket, child_socket = socket.socketpair()
        self.connection: Connection = Connection(parent_socket.detach())
        self.current: View | None = None
        self.closed: bool = False
        try:
            self.process: subprocess.Popen = subprocess.Popen(
                [sys.executable, '-c', "import sys; from multiprocessing.connection import Connection; c = Connection(int(sys.argv[1])); sys.path[:] = c.recv(); from yugioh_tools.duel.__main__ import _session_process; _session_process(c, *c.recv())", str(child_socket.fileno())],
                pass_fds=(child_socket.fileno(),), start_new_session=True, stderr=subprocess.DEVNULL,
                env={**os.environ, 'TMPDIR': self.scratch.name},
            )
        except BaseException:
            child_socket.close()
            self.connection.close()
            self.scratch.cleanup()
            raise
        child_socket.close()
        try:
            self.connection.send(sys.path)
            self.connection.send((lesson, mode, factory, expected, setup))
            deadline: float = time.monotonic() + self.initialization_timeout
            status, pid = self.receive(deadline)
            if status != 'ready' or pid != self.process.pid:
                raise RuntimeError('invalid session handshake')
            status, result = self.receive(deadline)
            if status == 'source_changed':
                raise SourceChanged()
            if status == 'view' and isinstance(result, tuple) and len(result) == 2 and isinstance(result[0], View) and isinstance(result[1], SourceStamp):
                if self.expected is not None and self.expected != result[1]:
                    raise SourceChanged()
                self.expected = result[1]
                result = result[0]
            if status != 'view' or not isinstance(result, View):
                raise RuntimeError('invalid session response')
            self.current = result
        except BaseException:
            self.close(force=True)
            raise

    def receive(self, deadline: float) -> object:
        buffer: bytearray = bytearray()
        target: int = 4
        size: int | None = None
        while len(buffer) < target:
            remaining: float = deadline - time.monotonic()
            if remaining <= 0 or not select.select([self.connection.fileno()], [], [], remaining)[0]:
                raise TimeoutError('session response timed out')
            chunk: bytes = os.read(self.connection.fileno(), min(target - len(buffer), 65536))
            if not chunk:
                raise EOFError('session response ended')
            buffer.extend(chunk)
            if size is None and len(buffer) == 4:
                size = struct.unpack('!i', buffer)[0]
                if size < 0 or size > 16777216:
                    raise RuntimeError('invalid session response length')
                target = 4 + size
        try:
            result: object = pickle.loads(buffer[4:])
        except Exception as error:
            raise RuntimeError('invalid session response') from error
        if not isinstance(result, tuple) or len(result) != 2 or not isinstance(result[0], str):
            raise RuntimeError('invalid session response')
        return result

    def view(self) -> View:
        if self.current is None:
            raise RuntimeError('session unavailable')
        return self.current

    def apply(self, command: Command) -> View:
        try:
            self.connection.send(('apply', command))
            status, result = self.receive(time.monotonic() + (self.initialization_timeout if command.action == 'restart' else 30 if command.action == 'seek' else 5))
        except (OSError, EOFError, RuntimeError, ValueError):
            self.close(force=True)
            raise
        if status == 'source_changed':
            self.close(force=True)
            raise SourceChanged()
        if status == 'illegal':
            raise InvalidChoice('illegal choice')
        if status == 'conflict':
            raise SessionConflict('invalid action')
        if status != 'view' or not isinstance(result, View):
            self.close(force=True)
            raise RuntimeError('invalid session response')
        self.current = result
        return result

    def close(self, force: bool = False) -> None:
        if self.closed:
            return
        self.closed = True

        try:
            if not force:
                try:
                    self.connection.send(('close', None))
                    status, _ = self.receive(time.monotonic() + 1)
                    if status != 'closed':
                        raise RuntimeError('invalid close response')
                except (OSError, EOFError, RuntimeError, ValueError):
                    pass
        finally:
            try:
                try:
                    os.killpg(self.process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                self.process.wait()
            finally:
                self.connection.close()
                self.current = None
                self.scratch.cleanup()


class DuelServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, address: tuple[str, int], dist: Path, lessons: object = None) -> None:
        if address[0] != '127.0.0.1':
            raise ValueError('The duel server must bind to IPv4 loopback')
        self.dist: Path = dist.resolve()
        package: str | None = os.environ.get('YGOTOOLS_MDPRO3_ROOT')
        self.practice: Practice = Practice(Path(__file__).resolve().parents[3], Path(package) if package else None)
        if lessons is None:
            inventory(self.practice.root)
        self.lessons: dict[str, Lesson] | None = lessons  # type: ignore[assignment]
        self.registry_lock: threading.RLock = threading.RLock()
        self.startup_condition: threading.Condition = threading.Condition(self.registry_lock)
        self.sessions: dict[str, tuple[_SessionProxy, threading.Lock]] = {}
        self.session_times: dict[str, tuple[float, float]] = {}
        self.starting: int = 0
        self.closing: bool = False
        super().__init__(address, DuelHandler)

    def service_actions(self) -> None:
        now: float = time.monotonic()
        with self.registry_lock:
            expired: list[tuple[str, tuple[_SessionProxy, threading.Lock]]] = [
                (key, entry) for key, entry in self.sessions.items()
                if key in self.session_times and (
                    now - self.session_times[key][0] >= 1800
                    or now - self.session_times[key][1] >= 600
                )
            ]
        for key, entry in expired:
            session, lock = entry
            if not lock.acquire(blocking=False):
                continue
            try:
                with self.registry_lock:
                    times: tuple[float, float] | None = self.session_times.get(key)
                    if self.sessions.get(key) is not entry or times is None or (now - times[0] < 1800 and now - times[1] < 600):
                        continue
                    del self.sessions[key]
                    del self.session_times[key]
                try:
                    session.close()
                except Exception:
                    pass
            finally:
                lock.release()

    def server_close(self) -> None:
        super().server_close()
        with self.registry_lock:
            self.closing = True
            while self.starting:
                self.startup_condition.wait()
            entries: list[tuple[_SessionProxy, threading.Lock]] = list(self.sessions.values())
            self.sessions.clear()
            self.session_times.clear()
        for session, lock in entries:
            with lock:
                try:
                    session.close()
                except Exception:
                    pass


class DuelHandler(BaseHTTPRequestHandler):
    server: DuelServer

    def log_message(self, format: str, *args: object) -> None:
        pass

    def reject(self, status: int, code: str, message: str) -> None:
        body: bytes = json.dumps({'error': code, 'message': message}).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Connection', 'close')
        self.end_headers()
        self.wfile.write(body)
        self.close_connection = True

    def respond_json(self, status: int, value: object) -> None:
        data: bytes = json.dumps(value).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def check_origin(self, post: bool) -> bool:
        expected: str = f'127.0.0.1:{self.server.server_address[1]}'
        host: list[str] = self.headers.get_all('Host', [])
        origin: list[str] = self.headers.get_all('Origin', [])
        fetch: list[str] = self.headers.get_all('Sec-Fetch-Site', [])
        if host != [expected] or len(origin) > 1 or (post and not origin) or (origin and origin != [f'http://{expected}']) or any(value not in ('same-origin', 'none') for value in fetch):
            self.reject(403, 'forbidden', 'Local same-origin requests only.')
            return False
        return True

    def do_GET(self) -> None:
        if not self.check_origin(False):
            return
        path: str = urlsplit(self.path).path
        if path == '/api/replays' or (path.startswith('/api/replays/') and re.fullmatch(ID, path.removeprefix('/api/replays/'))):
            try:
                cache: Path = Path(os.environ.get('LESSON_REPLAY_CACHE', str(Path(__file__).resolve().parents[3] / 'data/cache/duelingbook')))
                glossary: ReplayGlossary = ReplayGlossary(cache)
                if path == '/api/replays':
                    recordings: list[dict] = glossary.list()
                    with closing(glossary.connect()) as db:
                        selections: list[tuple[str, int, int]] = db.execute(
                            'SELECT replay_id, match_no, game FROM replay_bookmarks UNION SELECT replay_id, match_no, game FROM replay_urls'
                        ).fetchall()
                    self.respond_json(200, {'replays': recordings, 'selections': selections})
                else:
                    moves: list[dict] | None = glossary.get(path.rsplit('/', 1)[1])
                    if moves is None:
                        self.reject(404, 'not_found', 'Replay not found.')
                    else:
                        self.respond_json(200, {'moves': moves})
            except (OSError, ValueError, sqlite3.Error):
                self.reject(503, 'unavailable', 'Replay index unavailable.')
            return
        if path == '/api/practice':
            try:
                self.respond_json(200, self.server.practice.catalog())
            except (OSError, ValueError):
                self.reject(503, 'unavailable', 'Practice catalog is unavailable.')
            return
        if path == '/api/duel/lessons':
            try:
                if self.server.lessons is None:
                    root: Path = Path(__file__).resolve().parents[3]
                    try:
                        expected: SourceStamp | None = source_stamp(root)
                    except (OSError, SourceError):
                        expected = None
                    try:
                        catalog = lesson_catalog(source=expected.source if expected is not None else None, expected=expected)
                    except Exception:
                        if expected is None or source_unchanged(root, expected):
                            raise
                        self.respond_json(200, {'version': 1, 'source': 'busy', 'provider': expected.source.provider.title(), 'lessons': []})
                        return
                    if (expected is not None and not source_unchanged(root, expected)) or (expected is None and catalog.source == 'ready'):
                        catalog.source = 'busy'
                        for row in catalog.rows:
                            row.availability = 'source_unavailable'
                            row.hand = []
                    payload: dict[str, object] = {'version': 1, 'source': catalog.source, 'lessons': [row.model_dump(mode='json') for row in catalog.rows]}
                    if catalog.provider is not None:
                        payload['provider'] = catalog.provider
                    self.respond_json(200, payload)
                    return
                with self.server.registry_lock:
                    if self.server.lessons is None:
                        self.server.lessons = load_lessons()
                    lessons: list[Lesson] = list(self.server.lessons.values())
                root: Path = Path(__file__).resolve().parents[3]
                expected = source_stamp(root) if lessons else None
                setups = load_setups(root / 'data/duel/setup.json') if lessons else {}
                summaries: list[dict[str, object]] = []
                for lesson in lessons:
                    setup = setups[lesson.setup]
                    if expected is None or not source_unchanged(root, expected):
                        raise SourceChanged()
                    duel: Duel = Duel(setup, expected=expected)
                    cards: dict[int, tuple[GameplayCard, str, str]] = read_cards(duel.transport.source, set(setup.player.opening_hand))
                    hand: list[dict[str, object]] = [{'id': card_id, 'name': cards[card_id][1], 'text': cards[card_id][2], 'position': 0} for card_id in setup.player.opening_hand]
                    summaries.append({'id': lesson.id, 'title': lesson.title, 'objective': lesson.objective, 'scope': lesson.scope, 'sources': list(lesson.sources), 'hand': hand, 'training': 'Fixed training openings are selected from the full Hank decks; four unspecified player-hand cards are replaced by training selections, not source-deck substitutions. Decks are deterministic rather than shuffled, and the opponent follows a scripted response policy.', 'guideId': None, 'comboId': None})
                if expected is not None and not source_unchanged(root, expected):
                    raise SourceChanged()
                self.respond_json(200, {'version': 1, 'lessons': summaries})
            except Exception:
                self.reject(503, 'unavailable', 'Lesson data is unavailable; check the local setup.')
            return
        if path.startswith('/api/'):
            self.reject(404, 'not_found', 'Route not found.')
            return
        try:
            decoded: str = unquote(path, errors='strict')
            parts: list[str] = decoded.split('/')
            if '\x00' in decoded or '\\' in decoded or any(part in ('.', '..') for part in parts):
                raise ValueError('invalid path')
            target: Path = (self.server.dist / decoded.lstrip('/')).resolve(strict=True)
            if not target.is_relative_to(self.server.dist):
                raise ValueError('outside static root')
            if target == self.server.dist:
                target = (target / 'index.html').resolve(strict=True)
            if not target.is_relative_to(self.server.dist) or not target.is_file():
                raise ValueError('not a regular file')
            name: str = target.name.lower()
            if name.endswith(('-wal', '-shm', '-journal', '.db', '.sqlite', '.sqlite3', '.cdb')):
                raise ValueError('database file')
            root: Path = Path(__file__).resolve().parents[3]
            paths: list[str] = []
            config_path: Path | None = next((path for path in (root / 'config.local.json', root / 'config.json') if path.exists()), None)
            for candidate_config, keys in ((root / '.cache/duel-provider.json', ('main', 'release')), (config_path, ('database',))):
                if candidate_config is None:
                    continue
                try:
                    pairs: object = json.loads(candidate_config.read_text(), object_pairs_hook=lambda items: items)
                except (OSError, UnicodeError, ValueError):
                    continue
                if isinstance(pairs, list):
                    for pair in pairs:
                        if isinstance(pair, tuple) and len(pair) == 2:
                            key: object = pair[0]
                            value: object = pair[1]
                            if key in keys and isinstance(value, str) and value and '\x00' not in value:
                                paths.append(value)
            if config_path is None:
                try:
                    paths.append(str(resolve_database(root)))
                except SourceError:
                    pass
            for value in paths:
                try:
                    candidate: Path = (root / value).resolve()
                    is_database: bool = target == candidate or (candidate.is_file() and target.samefile(candidate))
                except (OSError, RuntimeError, ValueError):
                    continue
                if is_database:
                    raise ValueError('configured database file')
            body: bytes = target.read_bytes()
            if body.startswith((b'SQLite format 3\x00', b'\x37\x7f\x06\x82', b'\x37\x7f\x06\x83', b'\xd9\xd5\x05\xf9\x20\xa1\x63\xd7')):
                raise ValueError('database content')
        except (OSError, UnicodeError, ValueError):
            self.reject(404, 'not_found', 'File not found.')
            return
        self.send_response(200)
        self.send_header('Content-Type', mimetypes.guess_type(target.name)[0] or 'application/octet-stream')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:
        path: str = urlsplit(self.path).path
        if not self.check_origin(True):
            return
        quick: bool = path == '/api/practice/check-cards'
        if self.headers.get_all('Transfer-Encoding', []):
            if quick:
                self.respond_json(400, {'cardsValid': False, 'reason': 'Invalid request body.'})
            elif path == '/api/practice/validate':
                self.respond_json(400, {'valid': False, 'reason': 'Invalid request body.'})
            else:
                self.reject(400, 'malformed', 'Invalid request body.')
            return
        lengths: list[str] = self.headers.get_all('Content-Length', [])
        if len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdigit():
            if quick:
                self.respond_json(400, {'cardsValid': False, 'reason': 'A valid Content-Length is required.'})
            elif path == '/api/practice/validate':
                self.respond_json(400, {'valid': False, 'reason': 'A valid Content-Length is required.'})
            else:
                self.reject(400, 'malformed', 'A valid Content-Length is required.')
            return
        length: int = int(lengths[0])
        limit: int = 1048576 if path == '/api/practice/validate' else 16384
        if length > limit or self.headers.get_content_type() != 'application/json' or len(self.headers.get_all('Content-Type', [])) != 1:
            if quick:
                self.respond_json(400, {'cardsValid': False, 'reason': 'Expected a JSON body of at most 16 KiB.'})
            elif path == '/api/practice/validate':
                self.respond_json(400, {'valid': False, 'reason': 'Expected a JSON body of at most 1 MiB.'})
            else:
                self.reject(400, 'malformed', 'Expected a JSON body of at most 16 KiB.')
            return
        raw: bytes = self.rfile.read(length)
        if quick:
            try:
                def unique_cards(pairs: list[tuple[str, object]]) -> dict[str, object]:
                    result: dict[str, object] = {}
                    for key, value in pairs:
                        if key in result:
                            raise ValueError('Duplicate key.')
                        result[key] = value
                    return result
                request: CardCheckRequest = CardCheckRequest.model_validate(json.loads(raw, object_pairs_hook=unique_cards))
            except (ValueError, UnicodeError):
                self.respond_json(400, {'cardsValid': False, 'reason': 'Invalid card request.'})
                return
            try:
                self.server.practice.check_cards([(request.main, request.extra)])
            except PracticeError as error:
                self.respond_json(error.status, {'cardsValid': False, 'reason': str(error)})
                return
            self.respond_json(200, {'cardsValid': True})
            return
        if path == '/api/practice/validate':
            try:
                self.server.practice.validate(raw)
            except PracticeError as error:
                self.respond_json(error.status, {'valid': False, 'reason': str(error)})
                return
            self.respond_json(200, {'valid': True})
            return
        try:
            body: object = json.loads(raw)
            if not isinstance(body, dict):
                raise ValueError('JSON object required')
        except (ValueError, UnicodeError):
            self.reject(400, 'malformed', 'Expected a JSON object.')
            return
        path: str = urlsplit(self.path).path
        try:
            if path == '/api/practice/launch':
                LaunchRequest.model_validate(body)
            elif path == '/api/duel/sessions':
                CreateRequest.model_validate(body)
            elif path == '/api/duel/command':
                command_adapter.validate_python(body)
            else:
                self.reject(404, 'not_found', 'Route not found.')
                return
        except ValidationError:
            self.reject(400, 'malformed', 'Invalid request fields.')
            return
        try:
            if path == '/api/practice/launch':
                launch: LaunchRequest = LaunchRequest.model_validate(body)
                try:
                    self.server.practice.launch(launch.lessonId, launch.revision, launch.sha256) if launch.sha256 is not None else self.server.practice.launch(launch.lessonId, launch.revision)
                except PracticeError as error:
                    self.reject(error.status, 'unavailable', str(error))
                    return
                self.respond_json(202, {'status': 'launched', 'lessonId': launch.lessonId, 'revision': launch.revision})
                return
            if path == '/api/duel/sessions':
                request: CreateRequest = CreateRequest.model_validate(body)
                expected: SourceStamp | None = None
                selected_setup: Setup | None = None
                root: Path = Path(__file__).resolve().parents[3]
                if self.server.lessons is None:
                    try:
                        expected = source_stamp(root)
                    except (OSError, SourceError):
                        pass
                    catalog = lesson_catalog(source=expected.source if expected is not None else None, expected=expected)
                    if expected is not None and not source_unchanged(root, expected):
                        raise SourceChanged()
                    if not any(row.id == request.lessonId for row in catalog.rows):
                        self.reject(404, 'not_found', 'Lesson not found.')
                        return
                    if catalog.source != 'ready':
                        self.reject(503, 'source_unavailable', 'The local card source is unavailable.')
                        return
                    if expected is None or not source_unchanged(root, expected):
                        raise SourceChanged()
                    lesson: Lesson | None = catalog.playable.get(request.lessonId)
                    if lesson is None:
                        self.reject(409, 'lesson_incompatible', 'This lesson is incompatible with the local setup.')
                        return
                    selected_setup = catalog.setups[request.lessonId]
                else:
                    lesson = self.server.lessons.get(request.lessonId)
                with self.server.registry_lock:
                    if lesson is None:
                        self.reject(404, 'not_found', 'Lesson not found.')
                        return
                    if self.server.closing or len(self.server.sessions) + self.server.starting >= 4:
                        self.reject(503, 'unavailable', 'The session limit has been reached.')
                        return
                    self.server.starting += 1
                try:
                    session: _SessionProxy = _SessionProxy(lesson, request.mode, expected=expected, setup=selected_setup) if expected is not None else _SessionProxy(lesson, request.mode)
                    try:
                        if expected is None:
                            expected = getattr(session, 'expected', None)
                        if expected is not None and not source_unchanged(root, expected):
                            raise SourceChanged()
                        view = session.view()
                        if expected is not None and not source_unchanged(root, expected):
                            raise SourceChanged()
                        with self.server.registry_lock:
                            if self.server.closing or view.sessionId in self.server.sessions:
                                raise RuntimeError('session cannot be registered')
                            lock: threading.Lock = threading.Lock()
                            lock.acquire()
                            entry = (session, lock)
                            self.server.sessions[view.sessionId] = entry
                            now: float = time.monotonic()
                            self.server.session_times[view.sessionId] = (now, now)
                    except BaseException:
                        session.close()
                        raise
                    try:
                        self.respond_json(200, view.model_dump(mode='json'))
                    except (OSError, ConnectionError):
                        with self.server.registry_lock:
                            if self.server.sessions.get(view.sessionId) is entry:
                                del self.server.sessions[view.sessionId]
                                self.server.session_times.pop(view.sessionId, None)
                        try:
                            session.close()
                        except Exception:
                            pass
                    finally:
                        lock.release()
                finally:
                    with self.server.registry_lock:
                        self.server.starting -= 1
                        self.server.startup_condition.notify_all()
                return
            request_command = command_adapter.validate_python(body)
            with self.server.registry_lock:
                entry = self.server.sessions.get(request_command.sessionId)
            if entry is None:
                self.reject(410, 'expired', 'Session not available.')
                return
            session, lock = entry
            with lock:
                try:
                    with self.server.registry_lock:
                        if self.server.sessions.get(request_command.sessionId) is not entry:
                            self.reject(410, 'expired', 'Session not available.')
                            return
                        created, last_active = self.server.session_times[request_command.sessionId]
                        now = time.monotonic()
                        expired: bool = now - created >= 1800 or now - last_active >= 600
                        if expired:
                            self.server.sessions.pop(request_command.sessionId)
                            self.server.session_times.pop(request_command.sessionId)
                        else:
                            self.server.session_times[request_command.sessionId] = (created, now)
                    if expired:
                        try:
                            session.close()
                        except Exception:
                            pass
                        self.reject(410, 'expired', 'Session not available.')
                        return
                    expected = getattr(session, 'expected', None)
                    root = Path(__file__).resolve().parents[3]
                    if request_command.action != 'close' and expected is not None and not source_unchanged(root, expected):
                        raise SourceChanged()
                    current = session.view()
                    if request_command.action != 'close' and expected is not None and not source_unchanged(root, expected):
                        raise SourceChanged()
                    if current.revision != request_command.revision and not (request_command.action == 'close' and request_command.revision < current.revision):
                        self.reject(409, 'conflict', 'Session revision is stale.')
                        return
                    if request_command.action == 'close':
                        session.close()
                        with self.server.registry_lock:
                            self.server.sessions.pop(request_command.sessionId, None)
                            self.server.session_times.pop(request_command.sessionId, None)
                        self.send_response(204)
                        self.send_header('Cache-Control', 'no-store')
                        self.end_headers()
                        return
                    command_data: dict[str, object] = request_command.model_dump(exclude={'sessionId', 'revision'})
                    if 'picks' in command_data:
                        command_data['picks'] = tuple(command_data['picks'])
                    try:
                        result = session.apply(Command.model_validate(command_data))
                    except InvalidChoice:
                        if expected is not None and not source_unchanged(root, expected):
                            raise SourceChanged()
                        self.reject(422, 'illegal', 'The selected choice is not legal.')
                        return
                    except SessionConflict:
                        if expected is not None and not source_unchanged(root, expected):
                            raise SourceChanged()
                        self.reject(409, 'conflict', 'Action is unavailable in this state.')
                        return
                    if expected is not None and not source_unchanged(root, expected):
                        raise SourceChanged()
                    if result.revision <= current.revision:
                        raise RuntimeError('revision did not advance')
                    self.respond_json(200, result.model_dump(mode='json'))
                except Exception:
                    with self.server.registry_lock:
                        if self.server.sessions.get(request_command.sessionId) is entry:
                            self.server.sessions.pop(request_command.sessionId, None)
                            self.server.session_times.pop(request_command.sessionId, None)
                    try:
                        session.close()
                    except Exception:
                        pass
                    raise
        except Exception as error:
            changed: bool = path in ('/api/duel/command', '/api/duel/sessions') and 'expected' in locals() and expected is not None and not source_unchanged(root, expected)
            if changed or isinstance(error, SourceChanged):
                self.reject(409, 'source_changed', 'The local card source changed; start a new session.')
            elif isinstance(error, TimeoutError):
                self.reject(504, 'timeout', 'The duel session timed out.')
            else:
                self.reject(503, 'unavailable', 'The duel session is unavailable.')


def main() -> None:
    dist: Path = Path(__file__).resolve().parents[3] / 'web' / 'dist'
    if not (dist / 'index.html').is_file():
        raise SystemExit('Missing web/dist/index.html. Build content and run npm --prefix web run build first.')
    open_site: bool = '--open' in sys.argv[1:]
    server: DuelServer
    try:
        server = DuelServer(('127.0.0.1', 8765), dist)
    except OSError as error:
        if not open_site or error.errno != errno.EADDRINUSE:
            raise
        server = DuelServer(('127.0.0.1', 0), dist)
    try:
        url: str = f'http://127.0.0.1:{server.server_port}/'
        print(f'Serving {url} — press Ctrl+C to stop', flush=True)
        if open_site:
            webbrowser.open(url)
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
