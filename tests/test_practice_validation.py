import json
import sqlite3
from pathlib import Path
from unittest.mock import patch

import pytest

from yugioh_tools.duel.practice import Practice, PracticeError
from yugioh_tools.lessons import CardCopy, LessonDocument, parse_lesson


@pytest.fixture
def prepared(tmp_path: Path) -> tuple[Practice, bytes]:
    root: Path = Path(__file__).resolve().parents[1]
    data: bytes = (root / 'engine/mdpro3/examples/herald-nibiru.ygolesson').read_bytes()
    document: LessonDocument = parse_lesson(data)
    package: Path = tmp_path / 'package'
    database: Path = package / 'Data/locales/en-US/cards.cdb'
    database.parent.mkdir(parents=True)
    with sqlite3.connect(database) as connection:
        connection.execute('CREATE TABLE datas (id INTEGER PRIMARY KEY, alias INTEGER, type INTEGER)')
        connection.execute('CREATE TABLE texts (id INTEGER PRIMARY KEY, name TEXT)')
        for seat in (document.setup.player, document.setup.opponent):
            for section, cards in (('main', seat.main), ('extra', seat.extra)):
                for card in cards:
                    connection.execute('INSERT OR IGNORE INTO datas VALUES (?, 0, ?)', (card.passcode, 0x40 if section == 'extra' else 1))
                    connection.execute('INSERT OR IGNORE INTO texts VALUES (?, ?)', (card.passcode, f'Card {card.passcode}'))
    executable: Path = package / 'validate-lesson'
    executable.write_text('#!/bin/sh\nprintf \'{"valid":true}\'\n')
    executable.chmod(0o755)
    return Practice(root, package), data


def test_helper_success_and_bad_result(prepared: tuple[Practice, bytes]) -> None:
    practice, data = prepared
    practice.validate(data)
    assert practice.package is not None
    (practice.package / 'validate-lesson').write_text('#!/bin/sh\nprintf \'{"valid":true,"forged":1}\'\n')
    with pytest.raises(PracticeError) as error:
        practice.validate(data)
    assert error.value.status == 503


def test_malformed_and_missing_engine(prepared: tuple[Practice, bytes]) -> None:
    practice, data = prepared
    with pytest.raises(PracticeError) as error:
        practice.validate(b'{"id":1,"id":2}')
    assert error.value.status == 400
    practice.package = None
    with pytest.raises(PracticeError) as error:
        practice.validate(data)
    assert error.value.status == 503


def test_timeout(prepared: tuple[Practice, bytes]) -> None:
    practice, data = prepared
    assert practice.package is not None
    (practice.package / 'validate-lesson').write_text('#!/bin/sh\nsleep 10\n')
    with patch('yugioh_tools.duel.practice.selectors.DefaultSelector.select', return_value=[]):
        with pytest.raises(PracticeError) as error:
            practice.validate(data)
    assert error.value.status == 504


def test_busy(prepared: tuple[Practice, bytes]) -> None:
    practice, data = prepared
    with practice.validation_lock:
        with pytest.raises(PracticeError) as error:
            practice.validate(data)
    assert error.value.status == 409


@pytest.mark.parametrize('script', [
    "head -c 20000 /dev/zero",
    "printf 'not json'",
    "printf '{\"valid\":true}'; exit 1",
])
def test_helper_failure(prepared: tuple[Practice, bytes], script: str) -> None:
    practice, data = prepared
    assert practice.package is not None
    (practice.package / 'validate-lesson').write_text(f'#!/bin/sh\n{script}\n')
    with pytest.raises(PracticeError) as error:
        practice.validate(data)
    assert error.value.status == 503


def test_http_validation_boundary(prepared: tuple[Practice, bytes], tmp_path: Path) -> None:
    import http.client
    import threading
    from yugioh_tools.duel.__main__ import DuelServer

    practice, data = prepared
    server: DuelServer = DuelServer(('127.0.0.1', 0), tmp_path)
    server.practice = practice
    thread: threading.Thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    port: int = server.server_address[1]
    connection: http.client.HTTPConnection = http.client.HTTPConnection('127.0.0.1', port)
    try:
        headers: dict[str, str] = {'Content-Type': 'application/json', 'Origin': f'http://127.0.0.1:{port}'}
        document: LessonDocument = parse_lesson(data)
        quick: bytes = json.dumps({'main': [card.passcode for card in document.setup.player.main], 'extra': [card.passcode for card in document.setup.player.extra]}).encode()
        connection.request('POST', '/api/practice/check-cards', quick, headers)
        response: http.client.HTTPResponse = connection.getresponse()
        assert response.status == 200
        assert json.loads(response.read()) == {'cardsValid': True}
        for invalid in (b'{"main":[],"main":[],"extra":[]}', b'{"main":[true],"extra":[]}'):
            connection.request('POST', '/api/practice/check-cards', invalid, headers)
            response = connection.getresponse()
            assert response.status == 400
            assert json.loads(response.read())['cardsValid'] is False
        connection.request('POST', '/api/practice/check-cards', b'{"main":[4294967295],"extra":[]}', headers)
        response = connection.getresponse()
        assert response.status == 422
        assert json.loads(response.read())['cardsValid'] is False
        connection.request('POST', '/api/practice/validate', data, headers)
        response = connection.getresponse()
        assert response.status == 200
        assert json.loads(response.read()) == {'valid': True}
        connection.request('POST', '/api/practice/validate', data, {'Content-Type': 'application/json', 'Origin': 'http://evil.example'})
        response = connection.getresponse()
        assert response.status == 403
        response.read()
        connection.request('POST', '/api/practice/validate', b'{"id":1,"id":2}', headers)
        response = connection.getresponse()
        assert response.status == 400
        assert json.loads(response.read())['valid'] is False
    finally:
        connection.close()
        server.shutdown()
        server.server_close()
        thread.join()


def test_missing_card(prepared: tuple[Practice, bytes]) -> None:
    practice, data = prepared
    assert practice.package is not None
    database: Path = practice.package / 'Data/locales/en-US/cards.cdb'
    document: LessonDocument = parse_lesson(data)
    card: CardCopy = document.setup.player.main[0]
    with sqlite3.connect(database) as connection:
        connection.execute('DELETE FROM datas WHERE id=?', (card.passcode,))
    with pytest.raises(PracticeError) as error:
        practice.check_cards([([card.passcode], [])])
    assert error.value.status == 422
    with pytest.raises(PracticeError) as error:
        practice.validate(data)
    assert error.value.status == 422


@pytest.mark.parametrize(('card_type', 'reason'), [(0x4000, 'token'), (0x40, 'wrong deck section')])
def test_bad_card_type(prepared: tuple[Practice, bytes], card_type: int, reason: str) -> None:
    practice, data = prepared
    assert practice.package is not None
    document: LessonDocument = parse_lesson(data)
    card: CardCopy = document.setup.player.main[0]
    with sqlite3.connect(practice.package / 'Data/locales/en-US/cards.cdb') as connection:
        connection.execute('UPDATE datas SET type=? WHERE id=?', (card_type, card.passcode))
    with pytest.raises(PracticeError, match=reason):
        practice.check_cards([([card.passcode], [])])
    with pytest.raises(PracticeError, match=reason) as error:
        practice.validate(data)
    assert error.value.status == 422


def test_forbidden_card(prepared: tuple[Practice, bytes]) -> None:
    from datetime import date
    from yugioh_tools.handtraps import active_banlist

    practice, data = prepared
    assert practice.package is not None
    document: LessonDocument = parse_lesson(data)
    card: CardCopy = document.setup.player.main[0]
    snapshot = active_banlist(practice.root / 'data', date.today())
    entry = next(entry for entry in snapshot.entries if entry.advanced == 'Forbidden' and entry.effective <= date.today())
    with sqlite3.connect(practice.package / 'Data/locales/en-US/cards.cdb') as connection:
        connection.execute('UPDATE texts SET name=? WHERE id=?', (entry.name, card.passcode))
    with pytest.raises(PracticeError, match='permitted limit is 0'):
        practice.check_cards([([card.passcode], [])])
    with pytest.raises(PracticeError, match='permitted limit is 0') as error:
        practice.validate(data)
    assert error.value.status == 422


def test_native_rejection_and_symlink(prepared: tuple[Practice, bytes], tmp_path: Path) -> None:
    practice, data = prepared
    assert practice.package is not None
    executable: Path = practice.package / 'validate-lesson'
    executable.write_text('#!/bin/sh\nprintf \'{"valid":false,"reason":"Invalid action."}\'\n')
    with pytest.raises(PracticeError, match='Invalid action') as error:
        practice.validate(data)
    assert error.value.status == 422
    target: Path = tmp_path / 'external'
    executable.rename(target)
    executable.symlink_to(target)
    with pytest.raises(PracticeError) as error:
        practice.validate(data)
    assert error.value.status == 503


def test_aliases_share_copy_limit(prepared: tuple[Practice, bytes]) -> None:
    practice, data = prepared
    assert practice.package is not None
    raw: dict[str, object] = json.loads(data)
    card: dict = raw['setup']['player']['main'][0]  # type: ignore[index]
    code: int = card['passcode']
    alias: int = 4000000000
    with sqlite3.connect(practice.package / 'Data/locales/en-US/cards.cdb') as connection:
        connection.execute('INSERT INTO datas VALUES (?, ?, 1)', (alias, code))
        connection.execute('INSERT INTO texts VALUES (?, ?)', (alias, 'Alternate art'))
    raw['setup']['player']['main'].extend([
        {'id': 'test-copy-one', 'passcode': alias},
        {'id': 'test-copy-two', 'passcode': alias},
        {'id': 'test-copy-three', 'passcode': alias},
    ])
    with pytest.raises(PracticeError, match='permitted limit is 3'):
        practice.check_cards([([code, alias, alias, alias], [])])
    with pytest.raises(PracticeError, match='permitted limit is 3') as error:
        practice.validate(json.dumps(raw).encode())
    assert error.value.status == 422
