"""Loopback HTTP boundary tests with no native duel resources."""

import http.client
import json
import os
import secrets
import signal
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Callable, Iterator

import pytest

from yugioh_tools.duel.__main__ import DuelServer, _SessionProxy as RealSessionProxy
from yugioh_tools.duel.session import Command, View


class SpawnFixtureSession:
    def __init__(self, lesson: object, mode: str) -> None:
        from yugioh_tools.duel.session import Board, View

        self.current = View(sessionId='fixture', revision=0, lessonId='fixture', mode=mode, state='watch', step=0, total=1, board=Board(zones=[]))
        self.scratch: str = tempfile.mkdtemp(prefix='duel-')
        self.current.history = [self.scratch]
        self.child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'])
        self.current.message = str(self.child.pid)

    def view(self) -> View:
        return self.current

    def apply(self, command: Command) -> View:
        if command.action == 'next':
            os._exit(1)
        if command.action == 'restart':
            time.sleep(60)
        return self.current

    def close(self) -> None:
        self.child.terminate()
        self.child.wait(timeout=2)


@pytest.mark.parametrize('action, error', [('next', EOFError), ('restart', TimeoutError)])
def test_spawned_proxy_cleans_descendant_after_failure(action: str, error: type[Exception], monkeypatch: pytest.MonkeyPatch) -> None:
    from yugioh_tools.duel.__main__ import _SessionProxy
    monkeypatch.setattr(_SessionProxy, "initialization_timeout", 0.5)
    from yugioh_tools.duel.session import Command

    proxy = _SessionProxy(None, 'watch', factory=SpawnFixtureSession)
    child_pid: int = int(proxy.view().message)
    scratch: Path = Path(proxy.view().history[0])
    assert scratch.is_dir()
    result: subprocess.CompletedProcess[str] | None = None
    try:
        with pytest.raises(error):
            proxy.apply(Command(action=action))
        proxy.close(force=True)
        deadline: float = time.monotonic() + 2
        while time.monotonic() < deadline:
            result = subprocess.run(['ps', '-o', 'stat=', '-p', str(child_pid)], capture_output=True, text=True)
            if result.returncode != 0 or result.stdout.strip().startswith('Z'):
                break
            time.sleep(0.01)
        assert result.returncode != 0 or result.stdout.strip().startswith('Z')
        assert proxy.process.poll() is not None
        assert not scratch.exists()
    finally:
        proxy.close(force=True)
        if result is None or (result.returncode == 0 and not result.stdout.strip().startswith('Z')):
            try:
                os.kill(child_pid, signal.SIGKILL)
            except ProcessLookupError:
                pass


class ErrorFixtureSession:
    def __init__(self, lesson: object, mode: str) -> None:
        from yugioh_tools.duel.session import Board

        if lesson == 'startup':
            raise RuntimeError('private-sentinel-setup')
        self.current = View(sessionId='fixture', revision=0, lessonId='fixture', mode=mode, state='watch', step=0, total=1, board=Board(zones=[]))

    def view(self) -> View:
        return self.current

    def apply(self, command: Command) -> View:
        raise RuntimeError('private-sentinel-advance')

    def close(self) -> None:
        pass


@pytest.mark.parametrize('phase', ['startup', 'advance'])
def test_child_errors_do_not_leak_to_stderr(phase: str, capfd: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch) -> None:
    from yugioh_tools.duel.__main__ import _SessionProxy

    killpg = os.killpg
    def delayed_killpg(pid: int, sig: int) -> None:
        time.sleep(0.2)
        killpg(pid, sig)
    monkeypatch.setattr(os, 'killpg', delayed_killpg)
    if phase == 'startup':
        with pytest.raises(Exception):
            _SessionProxy('startup', 'watch', factory=ErrorFixtureSession)
    else:
        proxy = _SessionProxy('advance', 'watch', factory=ErrorFixtureSession)
        try:
            with pytest.raises(Exception):
                proxy.apply(Command(action='next'))
        finally:
            proxy.close(force=True)
    assert 'private-sentinel' not in capfd.readouterr().err


@pytest.mark.parametrize('phase', ['startup', 'advance'])
def test_child_errors_are_not_exposed_in_http(listener: DuelServer, monkeypatch: pytest.MonkeyPatch, phase: str, capfd: pytest.CaptureFixture[str]) -> None:
    import yugioh_tools.duel.__main__ as host_module

    listener.lessons = {'fixture': phase}
    monkeypatch.setattr(host_module, '_SessionProxy', lambda lesson, mode: RealSessionProxy(lesson, mode, factory=ErrorFixtureSession))
    status, body = request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})
    if phase == 'advance':
        assert status == 200
        status, body = request(listener, '/api/duel/command', {'sessionId': body['sessionId'], 'revision': 0, 'action': 'next'})
    assert status == 503
    assert 'private-sentinel' not in json.dumps(body)
    assert 'private-sentinel' not in capfd.readouterr().err


class MutatedValueErrorSession(ErrorFixtureSession):
    def apply(self, command: Command) -> View:
        self.current.revision += 1
        raise ValueError('public card text unavailable')


def test_mutated_value_error_evicts_session(listener: DuelServer, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.__main__ as host_module

    monkeypatch.setattr(host_module, '_SessionProxy', lambda lesson, mode: RealSessionProxy(lesson, mode, factory=MutatedValueErrorSession))
    status, body = request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})
    assert status == 200
    command: dict[str, object] = {'sessionId': body['sessionId'], 'revision': 0, 'action': 'next'}
    assert request(listener, '/api/duel/command', command)[0] == 503
    assert request(listener, '/api/duel/command', command)[0] == 410


class InvalidLengthSession(ErrorFixtureSession):
    def apply(self, command: Command) -> View:
        os.write(int(sys.argv[1]), self.length_header)
        time.sleep(60)
        return self.current

    def __init__(self, lesson: bytes, mode: str) -> None:
        super().__init__(lesson, mode)
        self.length_header: bytes = lesson


@pytest.mark.parametrize('header', [b'\xff\xff\xff\xff', b'\x01\x00\x00\x01'])
def test_invalid_command_response_length_evicts_session(listener: DuelServer, monkeypatch: pytest.MonkeyPatch, header: bytes) -> None:
    import yugioh_tools.duel.__main__ as host_module

    listener.lessons = {'fixture': header}
    monkeypatch.setattr(host_module, '_SessionProxy', lambda lesson, mode: RealSessionProxy(lesson, mode, factory=InvalidLengthSession))
    status, body = request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})
    assert status == 200
    session_id: str = body['sessionId']
    status, _ = request(listener, '/api/duel/command', {'sessionId': session_id, 'revision': 0, 'action': 'next'})
    assert status == 503
    assert session_id not in listener.sessions
    assert session_id not in listener.session_times
    assert request(listener, '/api/duel/command', {'sessionId': session_id, 'revision': 0, 'action': 'next'})[0] == 410


class PartialStartupSession:
    def __init__(self, lesson: str, mode: str) -> None:
        self.marker: Path = Path(lesson)

    def view(self) -> View:
        self.marker.write_text(str(os.getpid()))
        os.write(int(sys.argv[1]), b'\x00\x00\x00\x64x')
        time.sleep(60)
        raise RuntimeError('unreachable')

    def close(self) -> None:
        pass


def test_partial_startup_reply_does_not_block_shutdown(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.__main__ as host_module

    proxy_class = host_module._SessionProxy
    monkeypatch.setattr(proxy_class, 'initialization_timeout', 0.5)
    marker: Path = tmp_path / 'partial-pid'
    monkeypatch.setattr(host_module, '_SessionProxy', lambda lesson, mode: proxy_class(lesson, mode, factory=PartialStartupSession))
    server = DuelServer(('127.0.0.1', 0), tmp_path, lessons={'fixture': str(marker)})
    server_thread = threading.Thread(target=server.serve_forever, daemon=True)
    server_thread.start()
    def create() -> None:
        try:
            request(server, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})
        except OSError:
            pass
    request_thread = threading.Thread(target=create, daemon=True)
    request_thread.start()
    deadline: float = time.monotonic() + 3
    while not marker.exists() and time.monotonic() < deadline:
        time.sleep(0.01)
    assert marker.exists()
    pid: int = int(marker.read_text())
    server.shutdown()
    server_thread.join(timeout=3)
    closing = threading.Thread(target=server.server_close, daemon=True)
    closing.start()
    closing.join(timeout=7)
    try:
        assert not closing.is_alive()
        request_thread.join(timeout=2)
        assert not request_thread.is_alive()
        with pytest.raises(ProcessLookupError):
            os.kill(pid, 0)
    finally:
        if closing.is_alive():
            os.killpg(pid, signal.SIGKILL)
            closing.join(timeout=3)
            request_thread.join(timeout=3)


class PartialCloseSession(ErrorFixtureSession):
    def close(self) -> None:
        os.write(int(sys.argv[1]), b'\x00\x00\x00\x64x')
        time.sleep(60)


def test_partial_close_ack_is_bounded_and_reaped() -> None:
    proxy = RealSessionProxy('advance', 'watch', factory=PartialCloseSession)
    pid: int = proxy.process.pid
    start: float = time.monotonic()
    proxy.close()
    assert time.monotonic() - start < 3
    with pytest.raises(ProcessLookupError):
        os.kill(pid, 0)


class MalformedCloseSession(ErrorFixtureSession):
    def close(self) -> None:
        os.write(int(sys.argv[1]), b'\x00\x00\x00\x01x')
        time.sleep(60)


def test_malformed_close_ack_still_reaps_child() -> None:
    proxy = RealSessionProxy('advance', 'watch', factory=MalformedCloseSession)
    pid: int = proxy.process.pid
    try:
        proxy.close()
        assert proxy.connection.closed
        with pytest.raises(ProcessLookupError):
            os.kill(pid, 0)
    finally:
        if proxy.process.returncode is None:
            os.killpg(pid, signal.SIGKILL)
            proxy.process.wait(timeout=3)
            proxy.connection.close()


class BlockingStartupSession:
    def __init__(self, lesson: str, mode: str) -> None:
        child: subprocess.Popen = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'])
        Path(lesson).write_text(str(child.pid))
        time.sleep(60)


def test_shutdown_waits_for_blocked_spawn_startup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.__main__ as host_module

    proxy_class = host_module._SessionProxy
    monkeypatch.setattr(proxy_class, 'initialization_timeout', 0.5)
    marker: Path = tmp_path / 'child-pid'
    monkeypatch.setattr(host_module, '_SessionProxy', lambda lesson, mode: proxy_class(lesson, mode, factory=BlockingStartupSession))
    server = DuelServer(('127.0.0.1', 0), tmp_path, lessons={'fixture': str(marker)})
    server_thread = threading.Thread(target=server.serve_forever, daemon=True)
    server_thread.start()
    def create() -> None:
        try:
            request(server, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})
        except OSError:
            pass
    request_thread = threading.Thread(target=create)
    request_thread.start()
    deadline: float = time.monotonic() + 3
    while not marker.exists() and time.monotonic() < deadline:
        time.sleep(0.01)
    assert marker.exists()
    child_pid: int = int(marker.read_text())
    try:
        server.shutdown()
        server_thread.join(timeout=3)
        server.server_close()
        state = subprocess.run(['ps', '-o', 'stat=', '-p', str(child_pid)], capture_output=True, text=True)
        assert state.returncode != 0 or state.stdout.strip().startswith('Z')
    finally:
        request_thread.join(timeout=7)


class ListenerFixtureSession:
    def __init__(self, lesson: object, mode: str) -> None:
        from yugioh_tools.duel.session import Board, View

        self.current = View(sessionId=secrets.token_urlsafe(24), revision=0, lessonId='fixture', mode=mode, state='watch', step=0, total=1, board=Board(zones=[]))

    def view(self) -> View:
        return self.current

    def apply(self, command: Command) -> View:
        self.current = self.current.model_copy(update={'revision': self.current.revision + 1})
        return self.current

    def close(self) -> None:
        pass


@pytest.fixture
def listener(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[DuelServer]:
    import yugioh_tools.duel.__main__ as host_module

    monkeypatch.setattr(host_module, '_SessionProxy', ListenerFixtureSession)
    server = host_module.DuelServer(('127.0.0.1', 0), tmp_path, lessons={'fixture': object()})
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server
    finally:
        server.shutdown()
        thread.join(timeout=3)
        server.server_close()


def request(server: DuelServer, path: str, body: object, headers: dict[str, str] | None = None) -> tuple[int, object]:
    port: int = server.server_address[1]
    connection = http.client.HTTPConnection('127.0.0.1', port, timeout=10)
    values = {'Content-Type': 'application/json', 'Origin': f'http://127.0.0.1:{port}'}
    values.update(headers or {})
    connection.request('POST', path, body=json.dumps(body), headers=values)
    response = connection.getresponse()
    result = response.status, json.loads(response.read() or b'null')
    connection.close()
    return result


def test_duplicate_race_restart_isolation_and_cap(listener: DuelServer) -> None:
    created = [request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'}) for _ in range(4)]
    assert [item[0] for item in created] == [200] * 4
    assert request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})[0] == 503
    first, second = created[0][1], created[1][1]
    command = {'sessionId': first['sessionId'], 'revision': 0, 'action': 'next'}
    results: list[int] = []
    threads = [threading.Thread(target=lambda: results.append(request(listener, '/api/duel/command', command)[0])) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=3)
    assert sorted(results) == [200, 409]
    assert request(listener, '/api/duel/command', {'sessionId': first['sessionId'], 'revision': 1, 'action': 'restart'})[0] == 200
    assert request(listener, '/api/duel/command', {'sessionId': first['sessionId'], 'revision': 1, 'action': 'next'})[0] == 409
    status, other = request(listener, '/api/duel/command', {'sessionId': second['sessionId'], 'revision': 0, 'action': 'next'})
    assert status == 200 and other['revision'] == 1


def test_startup_does_not_hold_registry_lock(listener: DuelServer, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.__main__ as host_module

    started, release = threading.Event(), threading.Event()
    class SlowSession(ListenerFixtureSession):
        def __init__(self, lesson: object, mode: str) -> None:
            started.set()
            release.wait(3)
            super().__init__(lesson, mode)

    monkeypatch.setattr(host_module, '_SessionProxy', SlowSession)
    thread = threading.Thread(target=request, args=(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'}))
    thread.start()
    try:
        assert started.wait(2)
        assert listener.registry_lock.acquire(timeout=0.5)
        listener.registry_lock.release()
    finally:
        release.set()
        thread.join(timeout=3)


def test_pending_startups_count_toward_cap(listener: DuelServer, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.__main__ as host_module

    release = threading.Event()
    started = threading.Barrier(5)
    class SlowSession(ListenerFixtureSession):
        def __init__(self, lesson: object, mode: str) -> None:
            started.wait(timeout=3)
            release.wait(3)
            super().__init__(lesson, mode)

    monkeypatch.setattr(host_module, '_SessionProxy', SlowSession)
    results: list[int] = []
    threads = [threading.Thread(target=lambda: results.append(request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})[0])) for _ in range(4)]
    for thread in threads:
        thread.start()
    try:
        started.wait(timeout=3)
        assert request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})[0] == 503
    finally:
        release.set()
        for thread in threads:
            thread.join(timeout=3)
    assert sorted(results) == [200] * 4


@pytest.fixture
def host(tmp_path: Path) -> Iterator[tuple[str, int]]:
    from yugioh_tools.duel.__main__ import DuelServer

    (tmp_path / 'index.html').write_text('local site')
    server = DuelServer(('127.0.0.1', 0), tmp_path, lessons={})
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server.server_address
    finally:
        server.shutdown()
        thread.join(timeout=3)
        server.server_close()


def test_server_close_reaps_sessions(tmp_path: Path) -> None:
    from yugioh_tools.duel.__main__ import DuelServer

    class FakeSession:
        closed: bool = False

        def close(self) -> None:
            self.closed = True

    server = DuelServer(('127.0.0.1', 0), tmp_path, lessons={})
    session = FakeSession()
    server.sessions['fixture'] = (session, threading.Lock())
    server.server_close()
    assert session.closed
    assert not server.sessions


@pytest.mark.parametrize('age, idle', [(0, 601), (1801, 0)])
def test_expiry_runs_without_requests(tmp_path: Path, age: int, idle: int) -> None:
    from yugioh_tools.duel.__main__ import DuelServer

    class FakeSession:
        closed: bool = False

        def close(self) -> None:
            self.closed = True

    server = DuelServer(('127.0.0.1', 0), tmp_path, lessons={})
    session = FakeSession()
    server.sessions['fixture'] = (session, threading.Lock())
    now: float = time.monotonic()
    server.session_times['fixture'] = (now - age, now - idle)
    thread = threading.Thread(target=server.serve_forever, kwargs={'poll_interval': 0.01}, daemon=True)
    thread.start()
    try:
        deadline: float = time.monotonic() + 2
        while not session.closed and time.monotonic() < deadline:
            time.sleep(0.01)
        assert session.closed
        assert 'fixture' not in server.sessions
    finally:
        server.shutdown()
        thread.join(timeout=3)
        server.server_close()


def test_lesson_training_disclosure(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import sqlite3
    from types import SimpleNamespace
    import yugioh_tools.duel.__main__ as host_module

    database: Path = tmp_path / 'fixture.db'
    with sqlite3.connect(database) as connection:
        connection.execute('CREATE TABLE texts (id INTEGER, name TEXT, desc TEXT)')
        connection.execute('CREATE TABLE datas (id INTEGER, alias INTEGER, setcode BLOB, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
        connection.execute("INSERT INTO datas VALUES (1, 0, X'', 1, 0, 0, 1, 1, 1)")
        connection.execute("INSERT INTO texts VALUES (1, 'Public card', '')")
    (tmp_path / 'src/yugioh_tools/duel').mkdir(parents=True)
    (tmp_path / 'config.json').write_text(json.dumps({'database': str(database)}))
    monkeypatch.setattr(host_module, '__file__', str(tmp_path / 'src/yugioh_tools/duel/__main__.py'))
    lesson = SimpleNamespace(id='fixture', setup='fixture', title='Fixture', objective='Practice', scope='Fixture scope', sources=())
    listener.lessons = {'fixture': lesson}
    monkeypatch.setattr(host_module, 'load_setups', lambda path: {'fixture': SimpleNamespace(player=SimpleNamespace(opening_hand=(1,)), opponent=SimpleNamespace(opening_hand=('hidden-sentinel',)))})
    monkeypatch.setattr(host_module, 'Duel', lambda setup, expected: SimpleNamespace(transport=SimpleNamespace(source=expected.source)))
    connection = http.client.HTTPConnection('127.0.0.1', listener.server_address[1], timeout=3)
    connection.request('GET', '/api/duel/lessons')
    response = connection.getresponse()
    body: bytes = response.read()
    connection.close()
    assert response.status == 200
    entry = json.loads(body)['lessons'][0]
    assert 'fixed' in entry['training'].lower() and 'opponent' in entry['training'].lower()
    assert entry['training'] != entry['scope']
    assert b'hidden-sentinel' not in body


def test_provider_injected_get_uses_captured_release_source(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import sqlite3
    from types import SimpleNamespace
    import yugioh_tools.duel.__main__ as host_module
    from yugioh_tools.duel.core import SourceStamp

    root: Path = tmp_path / 'root'
    (root / '.cache').mkdir(parents=True)
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    for filename in ('main', 'release'):
        with sqlite3.connect(root / filename) as connection:
            connection.execute('CREATE TABLE datas (id INTEGER, alias INTEGER, setcode INTEGER, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
            connection.execute('CREATE TABLE texts (id INTEGER, name TEXT, desc TEXT)')
            if filename == 'release':
                connection.execute('INSERT INTO datas VALUES (1, 0, 0, 1, 0, 0, 1, 1, 1)')
                connection.execute("INSERT INTO texts VALUES (1, 'Release card', 'Release text')")
    (root / '.cache/duel-provider.json').write_text(json.dumps({'provider': 'ignis', 'main': 'main', 'release': 'release'}))
    monkeypatch.setattr(host_module, '__file__', str(root / 'src/yugioh_tools/duel/__main__.py'))
    listener.lessons = {'fixture': SimpleNamespace(id='fixture', setup='fixture', title='Fixture', objective='Practice', scope='Scope', sources=())}
    monkeypatch.setattr(host_module, 'load_setups', lambda path: {'fixture': SimpleNamespace(player=SimpleNamespace(opening_hand=(1,)))})
    def duel(setup: object, expected: SourceStamp | None = None) -> object:
        assert expected is not None
        return SimpleNamespace(transport=SimpleNamespace(source=expected.source))
    monkeypatch.setattr(host_module, 'Duel', duel)
    connection: http.client.HTTPConnection = http.client.HTTPConnection('127.0.0.1', listener.server_address[1], timeout=3)
    connection.request('GET', '/api/duel/lessons')
    response: http.client.HTTPResponse = connection.getresponse()
    body: dict = json.loads(response.read())
    connection.close()
    assert response.status == 200
    assert body['lessons'][0]['hand'] == [{'id': 1, 'name': 'Release card', 'text': 'Release text', 'position': 0}]
    assert str(root) not in json.dumps(body)


def test_boundary_rejections(host: tuple[str, int], tmp_path: Path) -> None:
    address, port = host
    outside: Path = tmp_path.parent / (tmp_path.name + '-outside')
    outside.write_text('private')
    (tmp_path / 'escape').symlink_to(outside)
    for path in ('/%2e%2e/secret', '/escape'):
        connection = http.client.HTTPConnection(address, port, timeout=3)
        connection.request('GET', path)
        response = connection.getresponse()
        assert response.status == 404
        response.read()
        connection.close()
    for body, content_type, fetch, expected in [('x' * 16385, 'application/json', 'same-origin', 400), ('{}', 'text/plain', 'same-origin', 400), ('{}', 'application/json', 'cross-site', 403)]:
        connection = http.client.HTTPConnection(address, port, timeout=3)
        connection.request('POST', '/api/duel/sessions', body=body, headers={'Origin': f'http://127.0.0.1:{port}', 'Content-Type': content_type, 'Sec-Fetch-Site': fetch})
        response = connection.getresponse()
        assert response.status == expected
        response.read()
        connection.close()


def test_api_rejects_extra_fields(host: tuple[str, int]) -> None:
    address, port = host
    connection = http.client.HTTPConnection(address, port, timeout=3)
    payload = json.dumps({'lessonId': 'test', 'mode': 'watch', 'extra': 'hidden sentinel'})
    connection.request('POST', '/api/duel/sessions', body=payload, headers={'Content-Type': 'application/json', 'Origin': f'http://127.0.0.1:{port}'})
    response = connection.getresponse()
    assert response.status == 400
    assert b'hidden sentinel' not in response.read()
    connection.close()


@pytest.mark.parametrize('field', ['provider', 'main', 'release', 'path'])
def test_provider_request_fields_rejected(listener: DuelServer, field: str) -> None:
    status: int
    body: dict
    status, body = request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch', field: '/private/sentinel'})
    assert (status, body['error']) == (400, 'malformed')
    assert '/private/sentinel' not in json.dumps(body)


def test_static_never_serves_database_or_sidecars(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import sqlite3
    import yugioh_tools.duel.__main__ as host

    database: Path = listener.dist / 'unexpected.js'
    with sqlite3.connect(database) as connection:
        connection.execute('CREATE TABLE private_data (value TEXT)')
        connection.execute("INSERT INTO private_data VALUES ('private-sentinel')")
    sidecar: Path = listener.dist / 'unexpected.js-wal'
    sidecar.write_bytes(b'private-sentinel')
    ordinary: Path = listener.dist / 'ordinary.js'
    ordinary.write_text('console.log("ok")')
    unusual: Path = listener.dist / 'secret.js'
    unusual.write_bytes(b'private-sentinel')
    (tmp_path / '.cache').mkdir()
    selector: Path = tmp_path / '.cache/duel-provider.json'
    selector.write_text(json.dumps({'provider': 'ignis', 'main': str(unusual), 'release': 'broken-target', 'invalid': True, 'metadata': {'path': str(ordinary)}}))
    (tmp_path / 'config.local.json').write_text(json.dumps({'database': 'private.db'}))
    (tmp_path / 'config.json').write_text(json.dumps({'database': str(ordinary)}))
    (tmp_path / 'data').mkdir()
    (tmp_path / 'data/sources.json').write_text(json.dumps([{'id': 'unrelated', 'path': str(ordinary)}]))
    monkeypatch.setattr(host, '__file__', str(tmp_path / 'src/yugioh_tools/duel/__main__.py'))
    original_resolve: Callable[..., Path] = Path.resolve
    def resolve_path(path: Path, *args: object, **kwargs: object) -> Path:
        if path.name == 'broken-target':
            raise OSError('unresolvable')
        return original_resolve(path, *args, **kwargs)
    monkeypatch.setattr(Path, 'resolve', resolve_path)
    original_read_text: Callable[..., str] = Path.read_text
    def read_text(path: Path, *args: object, **kwargs: object) -> str:
        if path == tmp_path / 'data/sources.json':
            raise AssertionError('inactive provenance should not be read')
        return original_read_text(path, *args, **kwargs)
    monkeypatch.setattr(Path, 'read_text', read_text)
    connection: http.client.HTTPConnection = http.client.HTTPConnection('127.0.0.1', listener.server_address[1], timeout=3)
    try:
        for path in ('/unexpected.js', '/unexpected.js-wal', '/secret.js'):
            connection.request('GET', path)
            response: http.client.HTTPResponse = connection.getresponse()
            body: bytes = response.read()
            assert response.status == 404
            assert b'private-sentinel' not in body
        connection.request('GET', '/ordinary.js')
        response = connection.getresponse()
        assert response.status == 200
        assert response.read() == b'console.log("ok")'
        selector.write_text('{unreadable')
        connection.request('GET', '/ordinary.js')
        response = connection.getresponse()
        assert response.status == 200
        assert response.read() == b'console.log("ok")'
        monkeypatch.setattr(Path, 'read_text', original_read_text)
        (tmp_path / 'config.local.json').unlink()
        (tmp_path / 'config.json').unlink()
        (tmp_path / 'data/sources.json').write_text(json.dumps([{'id': 'omega', 'path': str(unusual)}, {'id': 'unrelated', 'path': str(ordinary)}]))
        connection.request('GET', '/secret.js')
        response = connection.getresponse()
        assert response.status == 404
        response.read()
        connection.request('GET', '/ordinary.js')
        response = connection.getresponse()
        assert response.status == 200
        assert response.read() == b'console.log("ok")'
    finally:
        connection.close()


def test_origin_host_and_static_boundary(host: tuple[str, int]) -> None:
    address, port = host
    connection = http.client.HTTPConnection(address, port, timeout=3)
    connection.request('GET', '/')
    response = connection.getresponse()
    assert response.status == 200
    assert response.read() == b'local site'
    connection.request('POST', '/api/duel/sessions', body='{}', headers={'Content-Type': 'application/json'})
    response = connection.getresponse()
    assert response.status == 403
    response.read()
    connection.request('GET', '/', headers={'Host': 'evil.example'})
    response = connection.getresponse()
    assert response.status == 403
    response.read()
    connection.request('GET', '/%2e%2e/secret')
    response = connection.getresponse()
    assert response.status == 404
    response.read()
    connection.close()


def test_lost_confirm_response_allows_only_stale_close(listener: DuelServer) -> None:
    status, opened = request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'practice'})
    assert status == 200
    session_id: str = opened['sessionId']
    command: dict[str, object] = {'sessionId': session_id, 'revision': 0, 'action': 'confirm', 'promptId': 'prompt', 'picks': ['choice']}
    assert request(listener, '/api/duel/command', command)[0] == 200  # response is lost by the client
    assert request(listener, '/api/duel/command', command)[0] == 409
    assert request(listener, '/api/duel/command', {'sessionId': session_id, 'revision': 2, 'action': 'close'})[0] == 409
    assert request(listener, '/api/duel/command', {'sessionId': session_id, 'revision': 0, 'action': 'close'})[0] == 204
    assert request(listener, '/api/duel/command', command)[0] == 410


class SlowInitializationSession(ListenerFixtureSession):
    def __init__(self, lesson: object, mode: str) -> None:
        time.sleep(5.2)
        super().__init__(lesson, mode)

    def apply(self, command: Command) -> View:
        if command.action == 'restart':
            time.sleep(5.2)
        return super().apply(command)


def test_slow_initialization_and_restart_are_allowed() -> None:
    proxy: RealSessionProxy = RealSessionProxy(None, 'watch', factory=SlowInitializationSession)
    try:
        assert proxy.view().revision == 0
        assert proxy.apply(Command(action='restart')).revision == 1
    finally:
        proxy.close(force=True)


def test_failed_startup_delivery_reaps_and_releases_capacity(listener: DuelServer, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.__main__ as host_module

    proxies: list[RealSessionProxy] = []
    failed: threading.Event = threading.Event()
    rejects: list[int] = []
    original_respond = host_module.DuelHandler.respond_json
    original_reject = host_module.DuelHandler.reject

    def spawn(lesson: object, mode: str) -> RealSessionProxy:
        proxy: RealSessionProxy = RealSessionProxy(lesson, mode, factory=ListenerFixtureSession)
        proxies.append(proxy)
        return proxy

    def respond(handler: object, status: int, value: object) -> None:
        if not failed.is_set():
            failed.set()
            raise BrokenPipeError('disconnected')
        original_respond(handler, status, value)

    def reject(handler: object, status: int, code: str, message: str) -> None:
        rejects.append(status)
        original_reject(handler, status, code, message)

    monkeypatch.setattr(host_module, '_SessionProxy', spawn)
    monkeypatch.setattr(host_module.DuelHandler, 'respond_json', respond)
    monkeypatch.setattr(host_module.DuelHandler, 'reject', reject)
    try:
        with pytest.raises(http.client.RemoteDisconnected):
            request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})
        deadline: float = time.monotonic() + 3
        while time.monotonic() < deadline and proxies[0].process.poll() is None:
            time.sleep(0.01)
        assert proxies[0].process.poll() is not None
        assert not listener.sessions and not listener.session_times
        assert rejects == []
        assert [request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})[0] for _ in range(4)] == [200] * 4
    finally:
        for proxy in proxies:
            proxy.close(force=True)


class SlowAdvanceSession(ListenerFixtureSession):
    def apply(self, command: Command) -> View:
        time.sleep(5.5)
        return super().apply(command)


def test_gameplay_advance_retains_five_second_deadline() -> None:
    proxy: RealSessionProxy = RealSessionProxy(None, 'watch', factory=SlowAdvanceSession)
    start: float = time.monotonic()
    try:
        with pytest.raises(TimeoutError):
            proxy.apply(Command(action='next'))
        assert 4.5 <= time.monotonic() - start < 7
        assert proxy.process.poll() is not None
    finally:
        proxy.close(force=True)


def test_shutdown_waits_for_failed_startup_delivery(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.__main__ as host_module

    entered: threading.Event = threading.Event()
    release: threading.Event = threading.Event()
    proxies: list[RealSessionProxy] = []
    def spawn(lesson: object, mode: str) -> RealSessionProxy:
        proxy: RealSessionProxy = RealSessionProxy(lesson, mode, factory=ListenerFixtureSession)
        proxies.append(proxy)
        return proxy
    def respond(handler: object, status: int, value: object) -> None:
        entered.set()
        assert release.wait(3)
        raise BrokenPipeError('disconnected')
    monkeypatch.setattr(host_module, '_SessionProxy', spawn)
    monkeypatch.setattr(host_module.DuelHandler, 'respond_json', respond)
    server: DuelServer = DuelServer(('127.0.0.1', 0), tmp_path, lessons={'fixture': object()})
    server_thread: threading.Thread = threading.Thread(target=server.serve_forever, daemon=True)
    server_thread.start()
    def create() -> None:
        try:
            request(server, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})
        except (OSError, http.client.HTTPException):
            pass
    client: threading.Thread = threading.Thread(target=create)
    client.start()
    closing: threading.Thread | None = None
    try:
        assert entered.wait(3)
        server.shutdown()
        server_thread.join(timeout=3)
        closing = threading.Thread(target=server.server_close)
        closing.start()
        assert closing.is_alive()
        release.set()
        closing.join(timeout=3)
        client.join(timeout=3)
        assert not closing.is_alive() and not client.is_alive()
        assert proxies[0].process.poll() is not None
        assert not server.sessions and not server.session_times
    finally:
        release.set()
        if closing is not None:
            closing.join(timeout=3)
        for proxy in proxies:
            proxy.close(force=True)


def test_provider_label_on_unavailable_catalog(listener: DuelServer, monkeypatch: pytest.MonkeyPatch) -> None:
    from types import SimpleNamespace
    import yugioh_tools.duel.__main__ as host

    listener.lessons = None
    monkeypatch.setattr(host, 'lesson_catalog', lambda source=None, expected=None: SimpleNamespace(source='missing', provider='Ignis', rows=[]))
    connection: http.client.HTTPConnection = http.client.HTTPConnection('127.0.0.1', listener.server_address[1], timeout=10)
    connection.request('GET', '/api/duel/lessons')
    response: http.client.HTTPResponse = connection.getresponse()
    body: dict = json.loads(response.read())
    connection.close()
    assert response.status == 200
    assert body == {'version': 1, 'source': 'missing', 'provider': 'Ignis', 'lessons': []}


def test_live_warm_catalog_reports_missing_and_opaque_source(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.__main__ as host
    import yugioh_tools.duel.lessons as lessons_module

    directory: Path = tmp_path / 'data/duel'
    directory.mkdir(parents=True)
    (tmp_path / 'src/yugioh_tools/duel').mkdir(parents=True)
    original: Path = Path(__file__).resolve().parents[1] / 'data/duel'
    (directory / 'setup.json').write_bytes((original / 'setup.json').read_bytes())
    (directory / 'ash.json').write_bytes((original / 'lucina-ash.json').read_bytes())
    database: Path = tmp_path / 'omega.db'
    (tmp_path / 'config.json').write_text(json.dumps({'database': str(database)}))
    monkeypatch.setattr(lessons_module, '__file__', str(tmp_path / 'src/yugioh_tools/duel/lessons.py'))
    monkeypatch.setattr(host, '__file__', str(tmp_path / 'src/yugioh_tools/duel/__main__.py'))
    monkeypatch.setattr(host, 'lesson_catalog', lambda source=None, expected=None: lessons_module.lesson_catalog(directory, source, expected), raising=False)
    listener.lessons = None
    status: int
    body: dict
    connection: http.client.HTTPConnection = http.client.HTTPConnection('127.0.0.1', listener.server_address[1], timeout=10)
    connection.request('GET', '/api/duel/lessons')
    response: http.client.HTTPResponse = connection.getresponse()
    status, body = response.status, json.loads(response.read())
    connection.close()
    assert status == 200 and body['source'] == 'missing'
    assert body['lessons'] and body['lessons'][0]['availability'] == 'source_unavailable'
    database.write_bytes(b'opaque')
    connection = http.client.HTTPConnection('127.0.0.1', listener.server_address[1], timeout=10)
    connection.request('GET', '/api/duel/lessons')
    response = connection.getresponse()
    status, body = response.status, json.loads(response.read())
    connection.close()
    assert status == 200 and body['source'] == 'unreadable'
    status, body = request(listener, '/api/duel/sessions', {'lessonId': 'lucina-ash', 'mode': 'watch'})
    assert (status, body['error']) == (503, 'source_unavailable')
    import sqlite3
    database.unlink()
    sqlite: sqlite3.Connection = sqlite3.connect(database)
    sqlite.execute('CREATE TABLE datas (id INTEGER, ot INTEGER, alias INTEGER, setcode BLOB, type INTEGER, atk INTEGER, def INTEGER, level INTEGER, race INTEGER, attribute INTEGER)')
    sqlite.execute('CREATE TABLE texts (id INTEGER, name TEXT, [desc] TEXT)')
    sqlite.close()
    connection = http.client.HTTPConnection('127.0.0.1', listener.server_address[1], timeout=10)
    connection.request('GET', '/api/duel/lessons')
    response = connection.getresponse()
    status, body = response.status, json.loads(response.read())
    connection.close()
    assert status == 200 and body['source'] == 'ready'
    assert body['lessons'][0]['availability'] == 'incompatible'


def test_provider_catalog_uses_captured_source(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from types import SimpleNamespace
    import yugioh_tools.duel.__main__ as host
    from yugioh_tools.duel.core import CardSource

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    (root / '.cache').mkdir()
    (root / 'main').write_bytes(b'main')
    (root / 'release').write_bytes(b'release')
    (root / '.cache/duel-provider.json').write_text(json.dumps({'provider': 'ignis', 'main': 'main', 'release': 'release'}))
    monkeypatch.setattr(host, '__file__', str(root / 'src/yugioh_tools/duel/__main__.py'))
    observed: list[CardSource | None] = []
    observed_stamps: list[object] = []
    def catalog(directory: Path | None = None, source: CardSource | None = None, expected: object = None) -> object:
        observed.append(source)
        observed_stamps.append(expected)
        return SimpleNamespace(source='ready', provider='Ignis', rows=[], playable={}, setups={})
    monkeypatch.setattr(host, 'lesson_catalog', catalog)
    listener.lessons = None
    connection: http.client.HTTPConnection = http.client.HTTPConnection('127.0.0.1', listener.server_address[1], timeout=10)
    connection.request('GET', '/api/duel/lessons')
    response: http.client.HTTPResponse = connection.getresponse()
    body: dict = json.loads(response.read())
    connection.close()
    assert response.status == 200 and body['provider'] == 'Ignis'
    assert observed == [CardSource('ignis', ((root / 'main').resolve(), (root / 'release').resolve()))]
    assert observed_stamps == [host.source_stamp(root)]


def test_provider_catalog_exception_during_drift_is_busy(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.__main__ as host

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    database: Path = root / 'cards.db'
    database.write_bytes(b'initial')
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    monkeypatch.setattr(host, '__file__', str(root / 'src/yugioh_tools/duel/__main__.py'))
    def catalog(source: object = None, expected: object = None) -> object:
        database.unlink()
        raise ValueError('private path')
    monkeypatch.setattr(host, 'lesson_catalog', catalog)
    listener.lessons = None
    connection: http.client.HTTPConnection = http.client.HTTPConnection('127.0.0.1', listener.server_address[1], timeout=3)
    connection.request('GET', '/api/duel/lessons')
    response: http.client.HTTPResponse = connection.getresponse()
    body: dict = json.loads(response.read())
    connection.close()
    assert response.status == 200 and body['source'] == 'busy' and body['lessons'] == []
    assert str(root) not in json.dumps(body) and 'private path' not in json.dumps(body)


def test_provider_catalog_unavailable_during_drift_is_busy(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from types import SimpleNamespace
    import yugioh_tools.duel.__main__ as host

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    database: Path = root / 'cards.db'
    database.write_bytes(b'initial')
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    monkeypatch.setattr(host, '__file__', str(root / 'src/yugioh_tools/duel/__main__.py'))
    def catalog(source: object = None, expected: object = None) -> object:
        database.unlink()
        return SimpleNamespace(source='missing', provider='Omega', rows=[])
    monkeypatch.setattr(host, 'lesson_catalog', catalog)
    listener.lessons = None
    connection: http.client.HTTPConnection = http.client.HTTPConnection('127.0.0.1', listener.server_address[1], timeout=3)
    connection.request('GET', '/api/duel/lessons')
    response: http.client.HTTPResponse = connection.getresponse()
    body: dict = json.loads(response.read())
    connection.close()
    assert response.status == 200 and body['source'] == 'busy'


def test_provider_catalog_race_discards_playable_rows(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from types import SimpleNamespace
    import yugioh_tools.duel.__main__ as host

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    database: Path = root / 'cards.db'
    database.write_bytes(b'initial')
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    monkeypatch.setattr(host, '__file__', str(root / 'src/yugioh_tools/duel/__main__.py'))
    class Row:
        availability: str = 'ready'
        hand: list = [{'name': 'stale'}]
        def model_dump(self, mode: str) -> dict:
            return {'availability': self.availability, 'hand': self.hand}
    def catalog(source: object = None, expected: object = None) -> object:
        database.write_bytes(b'changed')
        return SimpleNamespace(source='ready', provider='Omega', rows=[Row()])
    monkeypatch.setattr(host, 'lesson_catalog', catalog)
    listener.lessons = None
    connection: http.client.HTTPConnection = http.client.HTTPConnection('127.0.0.1', listener.server_address[1], timeout=3)
    connection.request('GET', '/api/duel/lessons')
    response: http.client.HTTPResponse = connection.getresponse()
    body: dict = json.loads(response.read())
    connection.close()
    assert response.status == 200 and body['source'] == 'busy'
    assert body['lessons'] == [{'availability': 'source_unavailable', 'hand': []}]
    assert str(root) not in json.dumps(body)


@pytest.mark.parametrize('change', ['main_replace', 'release_replace', 'main_remove', 'release_remove', 'wal_create', 'wal_change', 'wal_remove', 'main_wal_create', 'main_wal_change', 'main_wal_remove', 'provider', 'path', 'invalid'])
def test_provider_drift_invalidates_session(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, change: str) -> None:
    from types import SimpleNamespace
    import yugioh_tools.duel.__main__ as host

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    (root / '.cache').mkdir()
    main: Path = root / 'main'
    release: Path = root / 'release'
    main.write_bytes(b'main')
    release.write_bytes(b'release')
    selector: Path = root / '.cache/duel-provider.json'
    selector.write_text(json.dumps({'provider': 'ignis', 'main': 'main', 'release': 'release'}))
    wal: Path = root / ('main-wal' if change.startswith('main_wal_') else 'release-wal')
    if change in ('wal_change', 'wal_remove', 'main_wal_change', 'main_wal_remove'):
        wal.write_bytes(b'old')
    monkeypatch.setattr(host, '__file__', str(root / 'src/yugioh_tools/duel/__main__.py'))
    monkeypatch.setattr(host, 'lesson_catalog', lambda source=None, expected=None: SimpleNamespace(source='ready', rows=[SimpleNamespace(id='fixture')], playable={'fixture': object()}, setups={'fixture': object()}))
    proxies: list[object] = []
    class Proxy(ListenerFixtureSession):
        def __init__(self, lesson: object, mode: str, expected: object, setup: object) -> None:
            super().__init__(lesson, mode)
            self.expected: object = expected
            self.closed: bool = False
            self.submits: int = 0
            proxies.append(self)
        def apply(self, command: Command) -> View:
            self.submits += 1
            return super().apply(command)
        def close(self) -> None:
            self.closed = True
    monkeypatch.setattr(host, '_SessionProxy', Proxy)
    listener.lessons = None
    status: int
    body: dict
    status, body = request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})
    assert status == 200
    session_id: str = body['sessionId']
    if change.endswith('_replace'):
        target: Path = main if change == 'main_replace' else release
        replacement: Path = root / 'replacement'
        replacement.write_bytes(b'replacement')
        replacement.replace(target)
    elif change in ('main_remove', 'release_remove'):
        (main if change == 'main_remove' else release).unlink()
    elif change in ('wal_create', 'wal_change', 'main_wal_create', 'main_wal_change'):
        wal.write_bytes(b'new data')
    elif change in ('wal_remove', 'main_wal_remove'):
        wal.unlink()
    elif change == 'provider':
        selector.write_text(json.dumps({'provider': 'omega'}))
    elif change == 'path':
        selector.write_text(json.dumps({'provider': 'ignis', 'main': 'other', 'release': 'release'}))
    else:
        selector.write_text('{invalid')
    status, body = request(listener, '/api/duel/command', {'sessionId': session_id, 'revision': 0, 'action': 'next'})
    assert (status, body['error']) == (409, 'source_changed')
    assert str(root) not in json.dumps(body)
    assert session_id not in listener.sessions and session_id not in listener.session_times
    assert proxies[0].closed and proxies[0].submits == 0
    status, body = request(listener, '/api/duel/command', {'sessionId': session_id, 'revision': 0, 'action': 'next'})
    assert (status, body['error']) == (410, 'expired')


def test_provider_child_reports_captured_stamp(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import socket
    from multiprocessing.connection import Connection
    import yugioh_tools.duel.__main__ as host
    from yugioh_tools.duel.core import SourceStamp, source_stamp

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    (root / 'cards.db').write_bytes(b'cards')
    (root / 'config.json').write_text(json.dumps({'database': str(root / 'cards.db')}))
    monkeypatch.setattr(host, '__file__', str(root / 'src/yugioh_tools/duel/__main__.py'))
    expected: SourceStamp = source_stamp(root)
    class CapturedSession(ListenerFixtureSession):
        def __init__(self, lesson: object, mode: str) -> None:
            super().__init__(lesson, mode)
            self.expected: SourceStamp = expected
    monkeypatch.setattr(host, 'Session', CapturedSession)
    left, right = socket.socketpair()
    parent: Connection = Connection(left.detach())
    child: Connection = Connection(right.detach())
    thread: threading.Thread = threading.Thread(target=host._session_process, args=(child, object(), 'watch', CapturedSession))
    thread.start()
    try:
        status: str
        payload: object
        status, payload = parent.recv()
        assert status == 'ready'
        status, payload = parent.recv()
        assert status == 'view' and isinstance(payload, tuple)
        assert isinstance(payload[0], View) and payload[1] == expected
        parent.send(('close', None))
        assert parent.recv() == ('closed', None)
    finally:
        parent.close()
        thread.join(timeout=3)
    assert not thread.is_alive()


def test_provider_injected_session_adopts_child_stamp(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import yugioh_tools.duel.__main__ as host
    from yugioh_tools.duel.core import source_stamp

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    database: Path = root / 'cards.db'
    database.write_bytes(b'initial')
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    monkeypatch.setattr(host, '__file__', str(root / 'src/yugioh_tools/duel/__main__.py'))
    proxies: list[object] = []
    class Proxy(ListenerFixtureSession):
        def __init__(self, lesson: object, mode: str) -> None:
            super().__init__(lesson, mode)
            self.expected = source_stamp(root)
            self.closed: bool = False
            proxies.append(self)
        def view(self) -> View:
            database.unlink()
            return super().view()
        def close(self) -> None:
            self.closed = True
    monkeypatch.setattr(host, '_SessionProxy', Proxy)
    status: int
    body: dict
    status, body = request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})
    assert (status, body.get('error')) == (409, 'source_changed')
    assert proxies[0].closed and not listener.sessions and not listener.session_times


def test_provider_drift_during_startup_view_is_discarded(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from types import SimpleNamespace
    import yugioh_tools.duel.__main__ as host

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    database: Path = root / 'cards.db'
    database.write_bytes(b'initial')
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    monkeypatch.setattr(host, '__file__', str(root / 'src/yugioh_tools/duel/__main__.py'))
    monkeypatch.setattr(host, 'lesson_catalog', lambda source=None, expected=None: SimpleNamespace(source='ready', rows=[SimpleNamespace(id='fixture')], playable={'fixture': object()}, setups={'fixture': object()}))
    proxies: list[object] = []
    class Proxy(ListenerFixtureSession):
        def __init__(self, lesson: object, mode: str, expected: object, setup: object) -> None:
            super().__init__(lesson, mode)
            self.expected: object = expected
            self.closed: bool = False
            proxies.append(self)
        def view(self) -> View:
            database.unlink()
            return super().view()
        def close(self) -> None:
            self.closed = True
    monkeypatch.setattr(host, '_SessionProxy', Proxy)
    listener.lessons = None
    status: int
    body: dict
    status, body = request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})
    assert (status, body['error']) == (409, 'source_changed')
    assert proxies[0].closed and not listener.sessions and not listener.session_times


def test_provider_drift_during_command_view_precedes_conflict(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from types import SimpleNamespace
    import yugioh_tools.duel.__main__ as host

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    database: Path = root / 'cards.db'
    database.write_bytes(b'initial')
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    monkeypatch.setattr(host, '__file__', str(root / 'src/yugioh_tools/duel/__main__.py'))
    monkeypatch.setattr(host, 'lesson_catalog', lambda source=None, expected=None: SimpleNamespace(source='ready', rows=[SimpleNamespace(id='fixture')], playable={'fixture': object()}, setups={'fixture': object()}))
    proxies: list[object] = []
    class Proxy(ListenerFixtureSession):
        def __init__(self, lesson: object, mode: str, expected: object, setup: object) -> None:
            super().__init__(lesson, mode)
            self.expected: object = expected
            self.views: int = 0
            self.closed: bool = False
            proxies.append(self)
        def view(self) -> View:
            self.views += 1
            if self.views == 2:
                database.unlink()
            return super().view()
        def close(self) -> None:
            self.closed = True
    monkeypatch.setattr(host, '_SessionProxy', Proxy)
    listener.lessons = None
    status: int
    body: dict
    status, body = request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})
    assert status == 200
    session_id: str = body['sessionId']
    status, body = request(listener, '/api/duel/command', {'sessionId': session_id, 'revision': 9, 'action': 'next'})
    assert (status, body['error']) == (409, 'source_changed')
    assert proxies[0].closed and session_id not in listener.sessions and session_id not in listener.session_times


@pytest.mark.parametrize('stage', ['startup', 'command'])
def test_provider_drift_during_failure_takes_precedence(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, stage: str) -> None:
    from types import SimpleNamespace
    import yugioh_tools.duel.__main__ as host

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    (root / '.cache').mkdir()
    main: Path = root / 'main'
    release: Path = root / 'release'
    main.write_bytes(b'main')
    release.write_bytes(b'release')
    (root / '.cache/duel-provider.json').write_text(json.dumps({'provider': 'ignis', 'main': 'main', 'release': 'release'}))
    monkeypatch.setattr(host, '__file__', str(root / 'src/yugioh_tools/duel/__main__.py'))
    monkeypatch.setattr(host, 'lesson_catalog', lambda source=None, expected=None: SimpleNamespace(source='ready', rows=[SimpleNamespace(id='fixture')], playable={'fixture': object()}, setups={'fixture': object()}))
    proxies: list[object] = []
    class Proxy(ListenerFixtureSession):
        def __init__(self, lesson: object, mode: str, expected: object, setup: object) -> None:
            super().__init__(lesson, mode)
            self.expected: object = expected
            self.closed: bool = False
            proxies.append(self)
            if stage == 'startup':
                release.unlink()
        def apply(self, command: Command) -> View:
            release.unlink()
            raise RuntimeError('private path')
        def close(self) -> None:
            self.closed = True
    monkeypatch.setattr(host, '_SessionProxy', Proxy)
    listener.lessons = None
    status: int
    body: dict
    status, body = request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})
    if stage == 'command':
        assert status == 200
        session_id: str = body['sessionId']
        status, body = request(listener, '/api/duel/command', {'sessionId': session_id, 'revision': 0, 'action': 'next'})
        assert session_id not in listener.sessions and session_id not in listener.session_times
    assert (status, body['error']) == (409, 'source_changed')
    assert proxies[0].closed
    assert str(root) not in json.dumps(body) and 'private path' not in json.dumps(body)


def test_live_ready_start_and_source_swap(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from types import SimpleNamespace
    import yugioh_tools.duel.__main__ as host

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    database: Path = root / 'cards.db'
    database.write_bytes(b'abcd')
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    monkeypatch.setattr(host, '__file__', str(root / 'src/yugioh_tools/duel/__main__.py'))
    monkeypatch.setattr(host, 'lesson_catalog', lambda source=None, expected=None: SimpleNamespace(source='ready', rows=[SimpleNamespace(id='fixture')], playable={'fixture': object()}, setups={'fixture': object()}))
    def make_proxy(lesson: object, mode: str, expected: object, setup: object) -> ListenerFixtureSession:
        proxy: ListenerFixtureSession = ListenerFixtureSession(lesson, mode)
        proxy.expected = expected
        return proxy
    monkeypatch.setattr(host, '_SessionProxy', make_proxy)
    listener.lessons = None
    status: int
    body: object
    status, body = request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})
    assert status == 200
    session_id: str = body['sessionId']
    replacement: Path = root / 'replacement'
    replacement.write_bytes(b'efgh')
    replacement.replace(database)
    status, body = request(listener, '/api/duel/command', {'sessionId': session_id, 'revision': 0, 'action': 'next'})
    assert (status, body['error']) == (409, 'source_changed')
    assert session_id not in listener.sessions


def test_live_source_change_during_command_discards_result(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from types import SimpleNamespace
    import yugioh_tools.duel.__main__ as host

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    database: Path = root / 'cards.db'
    database.write_bytes(b'abcd')
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    monkeypatch.setattr(host, '__file__', str(root / 'src/yugioh_tools/duel/__main__.py'))
    monkeypatch.setattr(host, 'lesson_catalog', lambda source=None, expected=None: SimpleNamespace(source='ready', rows=[SimpleNamespace(id='fixture')], playable={'fixture': object()}, setups={'fixture': object()}))
    class ChangingProxy(ListenerFixtureSession):
        def __init__(self, lesson: object, mode: str, expected: object, setup: object) -> None:
            super().__init__(lesson, mode)
            self.expected: object = expected

        def apply(self, command: Command) -> View:
            database.write_bytes(b'efgh')
            return super().apply(command)
    monkeypatch.setattr(host, '_SessionProxy', ChangingProxy)
    listener.lessons = None
    status: int
    body: object
    status, body = request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'practice'})
    assert status == 200
    session_id: str = body['sessionId']
    status, body = request(listener, '/api/duel/command', {'sessionId': session_id, 'revision': 0, 'action': 'next'})
    assert (status, body['error']) == (409, 'source_changed')
    assert session_id not in listener.sessions


def test_live_start_source_change_precedes_unavailable(listener: DuelServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from types import SimpleNamespace
    import yugioh_tools.duel.__main__ as host

    root: Path = tmp_path / 'root'
    (root / 'src/yugioh_tools/duel').mkdir(parents=True)
    database: Path = root / 'cards.db'
    database.write_bytes(b'abcd')
    (root / 'config.json').write_text(json.dumps({'database': str(database)}))
    monkeypatch.setattr(host, '__file__', str(root / 'src/yugioh_tools/duel/__main__.py'))
    def changed_catalog(source: object = None, expected: object = None) -> object:
        database.unlink()
        return SimpleNamespace(source='missing', rows=[SimpleNamespace(id='fixture')], playable={})
    monkeypatch.setattr(host, 'lesson_catalog', changed_catalog)
    listener.lessons = None
    status: int
    body: object
    status, body = request(listener, '/api/duel/sessions', {'lessonId': 'fixture', 'mode': 'watch'})
    assert (status, body['error']) == (409, 'source_changed')


@pytest.mark.parametrize('failure', ['source', 'worker'])
def test_queued_command_cannot_use_failed_proxy(listener: DuelServer, monkeypatch: pytest.MonkeyPatch, failure: str) -> None:
    import yugioh_tools.duel.__main__ as host

    entered: threading.Event = threading.Event()
    release: threading.Event = threading.Event()
    queued: threading.Event = threading.Event()
    finished: threading.Event = threading.Event()
    closed: threading.Event = threading.Event()
    close_observations: list[bool] = []
    calls: list[str] = []
    class HandoffLock:
        def __init__(self) -> None:
            self.lock: threading.Lock = threading.Lock()
            self.count: int = 0
        def __enter__(self) -> 'HandoffLock':
            self.count += 1
            if self.count == 2:
                queued.set()
            self.lock.acquire()
            return self
        def __exit__(self, *args: object) -> None:
            self.lock.release()
            if self.count >= 2 and not finished.is_set():
                finished.wait(2)
    class FailingProxy(ListenerFixtureSession):
        def apply(self, command: Command) -> View:
            calls.append(command.action)
            entered.set()
            assert release.wait(3)
            if failure == 'source':
                raise host.SourceChanged()
            raise RuntimeError('worker failure')
        def close(self) -> None:
            closed.set()
    proxy: FailingProxy = FailingProxy(None, 'watch')
    lock: HandoffLock = HandoffLock()
    session_id: str = proxy.view().sessionId
    listener.sessions[session_id] = (proxy, lock)
    listener.session_times[session_id] = (time.monotonic(), time.monotonic())
    results: dict[str, tuple[int, object]] = {}
    command: dict[str, object] = {'sessionId': session_id, 'revision': 0, 'action': 'next'}
    def send(label: str) -> None:
        try:
            results[label] = request(listener, '/api/duel/command', command)
        finally:
            if label == 'second':
                close_observations.append(closed.is_set())
                finished.set()
    first: threading.Thread = threading.Thread(target=send, args=('first',))
    second: threading.Thread = threading.Thread(target=send, args=('second',))
    first.start()
    assert entered.wait(3)
    second.start()
    assert queued.wait(3)
    release.set()
    first.join(5)
    second.join(5)
    assert not first.is_alive() and not second.is_alive()
    assert results['first'][0] == (409 if failure == 'source' else 503)
    assert results['second'][0] == 410
    assert calls == ['next']
    assert close_observations == [True]
    assert session_id not in listener.sessions
