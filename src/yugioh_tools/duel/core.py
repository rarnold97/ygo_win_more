"""Read fixed training setups and core-compatible Omega card fields."""

from pathlib import Path
from dataclasses import dataclass
import json
import sqlite3
import os

import select
import subprocess
import sys
import tempfile
import time
import struct
import uuid
from typing import BinaryIO, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError, field_validator, model_validator


class PlayerSetup(BaseModel):
    model_config = ConfigDict(frozen=True)
    opening_hand: tuple[int, ...] = Field(min_length=5, max_length=5)
    main_deck_after_opening: tuple[int, ...] = Field(min_length=35, max_length=55)
    extra_deck: tuple[int, ...] = Field(max_length=15)

    @model_validator(mode="after")
    def validate_cards(self) -> "PlayerSetup":
        cards: tuple[int, ...] = self.opening_hand + self.main_deck_after_opening + self.extra_deck
        if any(card <= 0 or cards.count(card) > 3 for card in cards):
            raise ValueError("invalid card ID or more than three copies")
        return self


class Rules(BaseModel):
    model_config = ConfigDict(frozen=True)
    first_player: str
    starting_life_points: int = Field(gt=0)
    opening_draw: int = Field(ge=0)
    first_turn_draw: bool
    seed: tuple[int, int, int, int]
    ordering: str


class Setup(BaseModel):
    model_config = ConfigDict(frozen=True)
    id: str
    format: str
    date: str
    banlist: str
    deck_source_id: str
    auxiliary_ids: tuple[int, ...] = ()
    rules: Rules
    player: PlayerSetup
    opponent: PlayerSetup
    opponent_policy: str

    def required_ids(self) -> set[int]:
        return set(self.auxiliary_ids).union(*(player.opening_hand + player.main_deck_after_opening + player.extra_deck for player in (self.player, self.opponent)))

    @model_validator(mode="after")
    def validate_auxiliary_ids(self) -> "Setup":
        if any(code <= 0 for code in self.auxiliary_ids) or len(set(self.auxiliary_ids)) != len(self.auxiliary_ids):
            raise ValueError("invalid or duplicate auxiliary card ID")
        return self


class GameplayCard(BaseModel):
    model_config = ConfigDict(frozen=True)
    code: int
    alias: int
    setcodes: tuple[int, ...]
    type: int
    level: int
    attribute: int
    race: int
    attack: int
    defense: int
    lscale: int
    rscale: int
    link_marker: int


class CoreError(RuntimeError):
    pass


class SourceError(RuntimeError):
    def __init__(self, code: Literal['missing', 'unreadable', 'busy', 'incompatible'], message: str, provider: Literal['Omega', 'Ignis'] | None = None) -> None:
        super().__init__(message)
        self.code: Literal['missing', 'unreadable', 'busy', 'incompatible'] = code
        self.provider: Literal['Omega', 'Ignis'] | None = provider


def resolve_database(root: Path) -> Path:
    config: Path | None = next((path for path in (root / 'config.local.json', root / 'config.json') if path.exists()), None)
    try:
        if config is not None:
            data: object = json.loads(config.read_text())
            if not isinstance(data, dict) or not isinstance(data.get('database'), str) or not data['database'].strip():
                raise ValueError('invalid database configuration')
            database: Path = Path(data['database'])
            return database if database.is_absolute() else root / database
        sources: object = json.loads((root / 'data/sources.json').read_text())
        if not isinstance(sources, list):
            raise ValueError('invalid sources')
        matches: list[dict] = [source for source in sources if isinstance(source, dict) and source.get('id') == 'omega']
        if len(matches) != 1 or not isinstance(matches[0].get('path'), str) or not matches[0]['path']:
            raise ValueError('configure exactly one Omega database')
        provenance: Path = Path(matches[0]['path'])
        return provenance if provenance.is_absolute() else Path('/Applications/YGO Omega/YGO Omega.app/Contents/Files/Bundles/db')
    except (OSError, ValueError, TypeError) as error:
        raise SourceError('incompatible', 'invalid Omega database configuration') from error


@dataclass(frozen=True)
class CardSource:
    provider: Literal['omega', 'ignis']
    files: tuple[Path, ...]


class OmegaSelector(BaseModel):
    model_config = ConfigDict(frozen=True, extra='forbid')
    provider: Literal['omega']


class IgnisSelector(BaseModel):
    model_config = ConfigDict(frozen=True, extra='forbid')
    provider: Literal['ignis']
    main: str
    release: str

    @field_validator('main', 'release')
    @classmethod
    def nonblank_path(cls, value: str) -> str:
        if not value.strip() or '\x00' in value:
            raise ValueError('invalid database path')
        return value


def resolve_source(root: Path) -> CardSource:
    selector: Path = root / '.cache/duel-provider.json'
    provider: Literal['Omega', 'Ignis'] | None = None

    def private_path(path: Path) -> Path:
        resolved: Path = path.resolve()
        if resolved.is_relative_to((root / 'web/dist').resolve()):
            raise ValueError('database must not be inside the static root')
        return resolved

    def unique_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
        result: dict[str, object] = {}
        for key, value in pairs:
            if key in result:
                raise ValueError('duplicate selector key')
            result[key] = value
        return result

    try:
        try:
            content: str = selector.read_text()
        except FileNotFoundError:
            if selector.is_symlink():
                raise
            provider = 'Omega'
            return CardSource('omega', (private_path(resolve_database(root)),))
        config: OmegaSelector | IgnisSelector = TypeAdapter(OmegaSelector | IgnisSelector).validate_python(json.loads(content, object_pairs_hook=unique_keys))
        provider = 'Omega' if isinstance(config, OmegaSelector) else 'Ignis'
        if isinstance(config, OmegaSelector):
            return CardSource('omega', (private_path(resolve_database(root)),))
        main: Path = private_path(root / config.main)
        release: Path = private_path(root / config.release)
        if main == release or (main.exists() and release.exists() and main.samefile(release)):
            raise ValueError('database files must be distinct')
        return CardSource('ignis', (main, release))
    except SourceError as error:
        raise SourceError(error.code, str(error), provider) from error
    except (OSError, ValueError, RuntimeError, ValidationError) as error:
        raise SourceError('incompatible', 'invalid duel provider configuration', provider) from error


def check_source(source: CardSource) -> None:
    for database in source.files:
        if not database.exists():
            raise SourceError('missing', f'{source.provider.title()} database missing: {database}')
        connection: sqlite3.Connection | None = None
        try:
            connection = sqlite3.connect(database.resolve().as_uri() + '?mode=ro', uri=True, timeout=0.1)
            connection.execute('PRAGMA query_only=ON')
            required: dict[str, set[str]] = {
                'datas': {'id', 'alias', 'setcode', 'type', 'atk', 'def', 'level', 'race', 'attribute'} | ({'ot'} if source.provider == 'omega' else set()),
                'texts': {'id', 'name', 'desc'},
            }
            for table, columns in required.items():
                types: dict[str, str] = {row[1]: row[2].upper() for row in connection.execute(f'PRAGMA table_info({table})')}
                if not columns <= types.keys():
                    raise SourceError('incompatible', f'{source.provider.title()} database schema missing {table}')
                for column in columns:
                    expected: str = ('BLOB' if source.provider == 'omega' else 'INTEGER') if column == 'setcode' else ('TEXT' if column in {'name', 'desc'} else 'INTEGER')
                    if types[column] != expected:
                        raise SourceError('incompatible', f'{source.provider.title()} database schema has invalid type for {table}.{column}')
        except sqlite3.Error as error:
            code: int = getattr(error, 'sqlite_errorcode', 0) & 0xff
            state: Literal['busy', 'unreadable'] = 'busy' if code in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED) else 'unreadable'
            raise SourceError(state, f'{source.provider.title()} database cannot be read') from error
        except OSError as error:
            raise SourceError('unreadable', f'{source.provider.title()} database cannot be read') from error
        finally:
            if connection is not None:
                connection.close()


def check_database(root: Path) -> Path:
    database: Path = resolve_database(root)
    check_source(CardSource('omega', (database,)))
    return database


class SourceChanged(RuntimeError):
    pass


@dataclass(frozen=True)
class SourceStamp:
    source: CardSource
    files: tuple[tuple[tuple[int, int, int, int, int], tuple[int, int, int, int, int] | None], ...]

    @property
    def path(self) -> Path:
        return self.source.files[0]


def stamp_source(source: CardSource) -> SourceStamp:
    files: list[tuple[tuple[int, int, int, int, int], tuple[int, int, int, int, int] | None]] = []
    for path in source.files:
        stat: os.stat_result = path.stat()
        wal_path: Path = Path(str(path) + '-wal')
        try:
            wal_stat: os.stat_result = wal_path.stat()
            wal: tuple[int, int, int, int, int] | None = (wal_stat.st_dev, wal_stat.st_ino, wal_stat.st_size, wal_stat.st_mtime_ns, wal_stat.st_ctime_ns)
        except FileNotFoundError:
            wal = None
        files.append(((stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns), wal))
    return SourceStamp(source=source, files=tuple(files))


def source_stamp(root: Path) -> SourceStamp:
    return stamp_source(resolve_source(root))


def require_source_stamp(expected: SourceStamp | None) -> None:
    if expected is None:
        return
    try:
        if source_stamp(Path(__file__).resolve().parents[3]) == expected:
            return
    except (OSError, SourceError):
        pass
    raise SourceChanged()


class InvalidChoice(ValueError):
    pass


class Option(BaseModel):
    model_config = ConfigDict(frozen=True)
    id: str
    action: str
    card_id: int | None = None
    controller: int | None = None
    location: int | None = None
    sequence: int | None = None
    position: int | None = None
    description: int | None = None
    flag: int | None = None


class Prompt(BaseModel):
    model_config = ConfigDict(frozen=True)
    id: str
    actor: Literal["player", "opponent"]
    kind: Literal["chain", "idle", "zone", "position", "select_card", "select_unselect", "yes_no"]
    options: tuple[Option, ...]
    constraints: dict[str, object]


class Location(BaseModel):
    model_config = ConfigDict(frozen=True)
    controller: int
    location: int
    sequence: int
    position: int


class BoardCard(BaseModel):
    model_config = ConfigDict(frozen=True)
    instance_id: str
    card_id: int
    controller: int
    location: int
    sequence: int
    position: int


class Event(BaseModel):
    model_config = ConfigDict(frozen=True)
    message_id: int
    raw: bytes
    card_id: int | None = None
    previous: Location | None = None
    current: Location | None = None
    reason: int | None = None
    chain_link: int | None = None
    description: int | None = None


class Frame(BaseModel):
    model_config = ConfigDict(frozen=True)
    board: tuple[BoardCard, ...] = ()
    events: tuple[Event, ...]
    prompt: Prompt | None
    stop: Literal["turn_end", "duel_end"] | None = None


class Choice(BaseModel):
    model_config = ConfigDict(frozen=True)
    prompt_id: str
    picks: tuple[str, ...]
    options: tuple[Option, ...]


def load_setups(path: Path) -> dict[str, Setup]:
    data: dict = json.loads(path.read_text())
    if data["schema_version"] != 1:
        raise ValueError("unsupported setup schema")
    return {
        key: Setup(id=key, format=data["format"], date=data["date"], banlist=data["banlist"], deck_source_id=data["deck_source_id"], auxiliary_ids=data["auxiliary_ids"], rules=data["rules"], **value)
        for key, value in data["setups"].items()
    }


def decode_gameplay_row(row: tuple, provider: Literal['omega', 'ignis']) -> GameplayCard:
    code: int = row[0]
    if any(type(row[index]) is not int for index in (0, 1, 3, 4, 5, 6, 7, 8)):
        raise ValueError(f"invalid numeric values for card {code}")
    raw: object = row[2]
    if provider == 'omega':
        if raw is None:
            raw = b''
        if not isinstance(raw, bytes) or len(raw) % 2:
            raise ValueError(f"invalid setcode for card {code}")
        setcodes: tuple[int, ...] = tuple(value for i in range(0, len(raw), 2) if (value := int.from_bytes(raw[i:i + 2], 'little')))
    else:
        if type(raw) is not int:
            raise ValueError(f"invalid setcode for card {code}")
        setcodes = tuple(value for shift in (0, 16, 32, 48) if (value := (raw >> shift) & 0xffff))
    card_type: int = row[3]
    level: int = row[6]
    defense: int = row[5]
    is_link: bool = bool(card_type & 0x4000000)
    return GameplayCard(code=code, alias=row[1], setcodes=setcodes, type=card_type, attack=row[4], defense=0 if is_link else defense, link_marker=defense if is_link else 0, level=-(level & 255) if level < 0 else level & 255, lscale=(level >> 24) & 255, rscale=(level >> 16) & 255, race=row[7], attribute=row[8])


def load_gameplay_cards(database: Path, ids: set[int]) -> dict[int, GameplayCard]:
    cards: dict[int, GameplayCard] = {}
    connection: sqlite3.Connection = sqlite3.connect(database.resolve().as_uri() + '?mode=ro', uri=True)
    try:
        connection.execute('PRAGMA query_only=ON')
        for code in sorted(ids):
            row: tuple | None = connection.execute('SELECT id, alias, setcode, type, atk, def, level, race, attribute FROM datas WHERE id = ?', (code,)).fetchone()
            if row is None:
                raise ValueError(f"unknown Omega card {code}")
            cards[code] = decode_gameplay_row(row, 'omega')
    finally:
        connection.close()
    return cards


def read_cards(source: CardSource, ids: set[int]) -> dict[int, tuple[GameplayCard, str, str]]:
    cards: dict[int, tuple[GameplayCard, str, str]] = {}
    for database in source.files:
        connection: sqlite3.Connection | None = None
        try:
            connection = sqlite3.connect(database.resolve().as_uri() + '?mode=ro', uri=True, timeout=0.1)
            connection.execute('PRAGMA query_only=ON')
            encoding: str = connection.execute('PRAGMA encoding').fetchone()[0]
            for code in sorted(ids):
                rows: list[tuple] = connection.execute('SELECT id, alias, setcode, type, atk, def, level, race, attribute FROM datas WHERE id = ?', (code,)).fetchall()
                texts: list[tuple] = connection.execute('SELECT id, typeof(name), CAST(name AS BLOB), typeof([desc]), CAST([desc] AS BLOB) FROM texts WHERE id = ?', (code,)).fetchall()
                if not rows and not texts:
                    continue
                if not rows or not texts:
                    raise ValueError(f'incomplete card {code}')
                gameplay: list[GameplayCard] = [decode_gameplay_row(row, source.provider) for row in rows]
                if any(type(row[0]) is not int or row[1] != 'text' or row[3] != 'text' or not isinstance(row[2], bytes) or not isinstance(row[4], bytes) for row in texts):
                    raise ValueError(f'invalid text for card {code}')
                try:
                    decoded: list[tuple[str, str]] = [(row[2].decode(encoding), row[4].decode(encoding)) for row in texts]
                except UnicodeDecodeError as error:
                    raise ValueError(f'invalid text for card {code}') from error
                definitions: list[tuple[GameplayCard, str, str]] = [(card, text[0], text[1]) for card in gameplay for text in decoded]
                if any(value != definitions[0] for value in definitions) or (code in cards and cards[code] != definitions[0]):
                    raise ValueError(f'conflicting card {code}')
                cards[code] = definitions[0]
        except sqlite3.Error as error:
            code_value: int = getattr(error, 'sqlite_errorcode', 0) & 0xff
            state: Literal['busy', 'unreadable', 'incompatible'] = 'busy' if code_value in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED) else 'incompatible' if code_value == sqlite3.SQLITE_ERROR else 'unreadable'
            if not database.exists():
                raise SourceError('missing', f'{source.provider.title()} database missing: {database}') from error
            raise SourceError(state, f'{source.provider.title()} database cannot be read') from error
        finally:
            if connection is not None:
                connection.close()
    missing: set[int] = ids - cards.keys()
    if missing:
        raise ValueError(f'unknown card {min(missing)}')
    return cards


def translate_series(cards: dict[int, GameplayCard]) -> dict[int, GameplayCard]:
    # Omega and the pinned Ignis scripts use different identifiers for these series.
    expected: dict[int, tuple[int, ...]] = {
        4063756: (0x1ce,), 5559570: (0x1d8,), 5914858: (0x1ce,),
        10266279: (0x1d8, 0x1ce), 12375297: (0x1d8, 0x1ce), 13597785: (0x1d8,),
        17473466: (0x1cd, 0x1ce), 24092792: (0x1d8,), 25661743: (0x1ce,),
        31822037: (0x1ce,), 36709484: (0x1e0,), 37279096: (0x1e6, 0x1cd, 0x1d2, 0x1d8),
        42302563: (0x1d8,), 43871165: (0x1d2, 0x1ce), 48739627: (0x1e0,),
        51669847: (0x1ce,), 53589300: (0x1ce,), 56651978: (0x1d8,),
        70488851: (0x1ce,), 85976588: (0x1d8,), 90875418: (0x1e8, 0x1ce, 0x1e0),
        97556336: (0x1e8,),
    }
    mappings: dict[int, int] = {0x1d8: 0x1d0, 0x1ce: 0x1c6, 0x1e0: 0x1d7, 0x1e8: 0x1df}
    for code, card in cards.items():
        if code in expected and card.setcodes != expected[code]:
            raise CoreError(f"Omega series drift for card {code}")
        if code not in expected and any(value in mappings or value in mappings.values() for value in card.setcodes):
            raise CoreError(f"unverified Omega series membership for card {code}")
    return {code: card.model_copy(update={"setcodes": tuple(mappings.get(value, value) for value in card.setcodes)}) for code, card in cards.items()}


class DuelTransport:
    """Own a verified native worker until the first engine decision."""

    def __init__(self, setup: Setup, database: CardSource | Path, expected: SourceStamp | None = None) -> None:
        self.setup: Setup = setup
        self.source: CardSource = database if isinstance(database, CardSource) else CardSource('omega', (database.resolve(),))
        self.database: Path = self.source.files[0]
        self.expected: SourceStamp | None = expected
        self.process: subprocess.Popen[bytes] | None = None
        self.temporary: tempfile.TemporaryDirectory[str] | None = None
        self.diagnostics: BinaryIO | None = None

    def __enter__(self) -> "DuelTransport":
        return self

    def __exit__(self, *args: object) -> None:
        self.close()

    def start(self) -> tuple[int, bytes]:
        return self._start_verified_bundle(None)

    def _start_verified_bundle(self, verified_bundle: Path | None) -> tuple[int, bytes]:
        if self.process is not None:
            raise CoreError("worker already started")
        root: Path = Path(__file__).resolve().parents[3]
        captured: SourceStamp | None = self.expected
        try:
            require_source_stamp(captured)
            if captured is None:
                if resolve_source(root) != self.source:
                    raise SourceError('incompatible', 'duel provider configuration changed')
                try:
                    captured = source_stamp(root)
                except FileNotFoundError as error:
                    raise SourceError('missing', 'duel database is missing') from error
            if captured.source != self.source:
                raise SourceChanged()
            check_source(self.source)
            if verified_bundle is None:
                checked: subprocess.CompletedProcess[bytes] = subprocess.run([sys.executable, str(root / "scripts/setup_duel.py"), "--check-bundle"], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=180)
                if checked.returncode:
                    raise CoreError("setup_duel verification failed: " + checked.stderr[:2048].decode(errors="replace"))
                bundle: Path = (root / ".cache/duel/current").resolve(strict=True)
            else:
                bundle = verified_bundle.resolve(strict=True)
            piles: list[tuple[int, ...]] = [self.setup.player.opening_hand, self.setup.player.main_deck_after_opening, self.setup.player.extra_deck, self.setup.opponent.opening_hand, self.setup.opponent.main_deck_after_opening, self.setup.opponent.extra_deck]
            ids: set[int] = self.setup.required_ids()
            raw_cards: dict[int, tuple[GameplayCard, str, str]] = read_cards(self.source, ids)
            cards: dict[int, GameplayCard] = {code: entry[0] for code, entry in raw_cards.items()}
            if self.source.provider == 'omega':
                cards = translate_series(cards)
            flags: int = 0x800 | 0x2000 | 0x4000 | 0x8000 | 0x20000 | 0x10
            rows: list[list[int]] = [[flags, *self.setup.rules.seed, self.setup.rules.starting_life_points, self.setup.rules.starting_life_points, 1, 1, len(cards)]]
            for card in cards.values():
                rows.append([card.code, card.alias, card.type, card.level, card.attribute, card.race, card.attack, card.defense, card.lscale, card.rscale, card.link_marker, *card.setcodes])
            rows.extend([list(pile) for pile in piles])
            payload: bytes = b"".join((json.dumps(row, separators=(",", ":")) + "\n").encode() for row in rows)
            require_source_stamp(captured)
            self.temporary = tempfile.TemporaryDirectory(prefix="duel-")
            self.diagnostics = tempfile.TemporaryFile()
            launcher: str = "import os,resource,sys; resource.setrlimit(resource.RLIMIT_CPU,(30,30)); resource.setrlimit(resource.RLIMIT_FSIZE,(1048576,1048576)); resource.setrlimit(resource.RLIMIT_NOFILE,(64,64)); os.execv(sys.argv[1],sys.argv[1:])"
            self.process = subprocess.Popen([sys.executable, "-I", "-c", launcher, str(bundle / "bin/worker"), "--duel", str(bundle / "scripts")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=self.diagnostics, cwd=self.temporary.name, env={"PATH": "/usr/bin:/bin", "HOME": self.temporary.name, "TMPDIR": self.temporary.name})
            assert self.process.stdin is not None and self.process.stdout is not None
            self.process.stdin.write(payload)
            self.process.stdin.flush()
            result: tuple[int, bytes] = self._read_response()
            require_source_stamp(captured)
            self.expected = captured
            return result
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            self.close()
            require_source_stamp(captured)
            raise CoreError(f"duel worker failure: {error}") from error
        except BaseException:
            self.close()
            require_source_stamp(captured)
            raise

    def _read_response(self) -> tuple[int, bytes]:
        if self.process is None or self.process.stdout is None or self.diagnostics is None:
            raise CoreError("worker not started")
        deadline: float = time.monotonic() + 30
        line: bytes = b""
        fd: int = self.process.stdout.fileno()
        while not line.endswith(b"\n"):
            remaining: float = deadline - time.monotonic()
            if remaining <= 0 or not select.select([fd], [], [], remaining)[0]:
                raise CoreError("worker timed out")
            chunk: bytes = os.read(fd, 65536)
            if not chunk:
                self.diagnostics.seek(0)
                raise CoreError("worker exited: " + self.diagnostics.read(2048).decode(errors="replace"))
            line += chunk
            if len(line) > 2097300:
                raise CoreError("worker response too large")
        try:
            response: object = json.loads(line)
            if not isinstance(response, dict) or type(response.get("status")) is not int or response.get("status") not in (0, 1) or not isinstance(response.get("message"), str):
                raise ValueError("invalid response")
            status: int = response["status"]
            message: bytes = bytes.fromhex(response["message"])
            if status == 0:
                self.close()
            return status, message
        except (ValueError, TypeError) as error:
            raise CoreError(f"invalid worker response: {error}") from error

    def respond(self, response: bytes) -> tuple[int, bytes]:
        if self.process is None or self.process.stdin is None or not response or len(response) > 1024:
            raise CoreError("invalid worker response or worker not started")
        try:
            require_source_stamp(self.expected)
            self.process.stdin.write((json.dumps(list(response)) + "\n").encode())
            self.process.stdin.flush()
            result: tuple[int, bytes] = self._read_response()
            require_source_stamp(self.expected)
            return result
        except (OSError, ValueError) as error:
            self.close()
            require_source_stamp(self.expected)
            raise CoreError(f"worker response failed: {error}") from error
        except BaseException:
            self.close()
            require_source_stamp(self.expected)
            raise

    def close(self) -> None:
        try:
            if self.process is not None:
                try:
                    self.process.kill()
                    self.process.wait(timeout=5)
                finally:
                    if self.process.stdin:
                        self.process.stdin.close()
                    if self.process.stdout:
                        self.process.stdout.close()
                self.process = None
        finally:
            if self.diagnostics is not None:
                self.diagnostics.close()
                self.diagnostics = None
            if self.temporary is not None:
                self.temporary.cleanup()
                self.temporary = None


class Duel:
    def __init__(self, setup: Setup, expected: SourceStamp | None = None) -> None:
        root: Path = Path(__file__).resolve().parents[3]
        self.expected: SourceStamp | None = expected
        source: CardSource = expected.source if expected is not None else resolve_source(root)
        self.transport: DuelTransport = DuelTransport(setup, source, expected)
        self.board: list[BoardCard] = []
        for controller, player in enumerate((setup.player, setup.opponent)):
            for location, pile in ((2, player.opening_hand), (1, player.main_deck_after_opening), (64, player.extra_deck)):
                for sequence, card_id in enumerate(pile):
                    self.board.append(BoardCard(instance_id=f"{controller}:{location}:{sequence}", card_id=card_id, controller=controller, location=location, sequence=sequence, position=10))
        self.prompt: Prompt | None = None
        self.responses: dict[str, bytes] = {}

    def __enter__(self) -> "Duel":
        return self

    def __exit__(self, *args: object) -> None:
        self.close()

    def start(self) -> Frame:
        status: int
        message: bytes
        try:
            require_source_stamp(self.expected)
            status, message = self.transport.start()
            if self.expected is None:
                self.expected = self.transport.expected
            require_source_stamp(self.expected)
            return self._frame(status, message)
        except BaseException:
            self.close()
            raise

    def _frame(self, status: int, message: bytes) -> Frame:
        offset: int = 0
        events: list[Event] = []
        prompt: Prompt | None = None
        responses: dict[str, bytes] = {}
        turn_end: bool = False
        while offset < len(message):
            if offset + 4 > len(message):
                raise CoreError("truncated message length")
            size: int = int.from_bytes(message[offset:offset + 4], "little")
            offset += 4
            if size == 0 or offset + size > len(message):
                raise CoreError("truncated message")
            event: bytes = message[offset:offset + size]
            offset += size
            if event[0] == 32:
                if len(event) != 2 or event[1] not in (0, 1):
                    raise CoreError("invalid deck shuffle")
                self.board = [card.model_copy(update={"card_id": 0, "instance_id": uuid.uuid4().hex}) if card.controller == event[1] and card.location == 1 else card for card in self.board]
                events.append(Event(message_id=32, raw=event))
                continue
            if event[0] == 33:
                if len(event) < 6 or event[1] not in (0, 1):
                    raise CoreError("invalid hand shuffle")
                count_hand: int = int.from_bytes(event[2:6], "little")
                hand: list[BoardCard] = [card for card in self.board if card.controller == event[1] and card.location == 2]
                if len(event) != 6 + 4 * count_hand or len(hand) != count_hand:
                    raise CoreError("invalid hand shuffle count")
                codes_hand: list[int] = [int.from_bytes(event[6 + i * 4:10 + i * 4], "little") for i in range(count_hand)]
                if sorted(codes_hand) != sorted(card.card_id for card in hand):
                    raise CoreError("hand shuffle membership mismatch")
                self.board = [card for card in self.board if not (card.controller == event[1] and card.location == 2)]
                for sequence_hand, code_hand in enumerate(codes_hand):
                    same: list[BoardCard] = [card for card in hand if card.card_id == code_hand]
                    identity_hand: str = same[0].instance_id if len(same) == 1 else uuid.uuid4().hex
                    self.board.append(BoardCard(instance_id=identity_hand, card_id=code_hand, controller=event[1], location=2, sequence=sequence_hand, position=10))
                events.append(Event(message_id=33, raw=event))
                continue
            if event[0] == 31:
                if len(event) < 6 or len(event) != 6 + 10 * int.from_bytes(event[2:6], "little"):
                    raise CoreError("invalid confirm-cards message")
                events.append(Event(message_id=31, raw=event))
                continue
            if event[0] == 165:
                if len(event) != 11 or event[1] not in (0, 1):
                    raise CoreError("invalid player hint message")
                events.append(Event(message_id=165, raw=event, description=int.from_bytes(event[3:11], "little")))
                continue
            if event[0] == 160:
                if len(event) != 20:
                    raise CoreError("invalid card hint message")
                hint_controller, hint_location, hint_sequence, hint_position = struct.unpack_from("<BBII", event, 1)
                events.append(Event(message_id=160, raw=event, current=Location(controller=hint_controller, location=hint_location, sequence=hint_sequence, position=hint_position), description=int.from_bytes(event[12:20], "little")))
                continue
            if event[0] == 70:
                if len(event) != 33:
                    raise CoreError("invalid chaining message")
                code_chain: int = int.from_bytes(event[1:5], "little")
                cc, cl, cs, cp = struct.unpack_from("<BBII", event, 5)
                desc_chain: int = int.from_bytes(event[21:29], "little")
                events.append(Event(message_id=70, raw=event, card_id=code_chain, previous=Location(controller=cc, location=cl, sequence=cs, position=cp), description=desc_chain, chain_link=int.from_bytes(event[29:33], "little")))
                continue
            if event[0] == 40:
                if len(event) != 2 or event[1] not in (0, 1):
                    raise CoreError("invalid new-turn message")
                if event[1] == 1:
                    if status != 0 or offset != len(message) or prompt is not None:
                        raise CoreError("invalid turn boundary")
                    turn_end = True
            if event[0] in (2, 40, 41, 60, 61, 62, 63, 71, 72, 73, 74, 75, 76):
                chain_link: int | None = None
                if event[0] in (71, 72, 73, 75, 76):
                    if len(event) != 2:
                        raise CoreError("invalid chain link message")
                    chain_link = event[1]
                events.append(Event(message_id=event[0], raw=event, chain_link=chain_link))
                continue
            if event[0] == 54:
                if len(event) != 15:
                    raise CoreError("invalid set message")
                code_set: int = int.from_bytes(event[1:5], "little")
                controller_set: int
                location_set: int
                sequence_set: int
                position_set: int
                controller_set, location_set, sequence_set, position_set = struct.unpack_from("<BBII", event, 5)
                set_cards: list[BoardCard] = [card for card in self.board if card.controller == controller_set and card.location == location_set and card.sequence == sequence_set]
                if len(set_cards) != 1 or (code_set and set_cards[0].card_id not in (0, code_set)) or set_cards[0].position != position_set:
                    raise CoreError("unresolved board set")
                events.append(Event(message_id=54, raw=event, card_id=code_set, current=Location(controller=controller_set, location=location_set, sequence=sequence_set, position=position_set)))
                continue
            if event[0] == 53:
                if len(event) != 10:
                    raise CoreError("invalid position-change message")
                code_position: int
                controller_position: int
                location_position: int
                sequence_position: int
                old_position: int
                new_position: int
                code_position, controller_position, location_position, sequence_position, old_position, new_position = struct.unpack_from("<IBBBBB", event, 1)
                position_cards: list[BoardCard] = [card for card in self.board if card.controller == controller_position and card.location == location_position and card.sequence == sequence_position]
                if len(position_cards) != 1 or position_cards[0].position != old_position or (code_position and position_cards[0].card_id not in (0, code_position)):
                    raise CoreError("unresolved board position change")
                position_card: BoardCard = position_cards[0]
                self.board[self.board.index(position_card)] = position_card.model_copy(update={"position": new_position, "card_id": code_position or position_card.card_id})
                events.append(Event(message_id=53, raw=event, card_id=code_position, previous=Location(controller=controller_position, location=location_position, sequence=sequence_position, position=old_position), current=Location(controller=controller_position, location=location_position, sequence=sequence_position, position=new_position)))
                continue
            if event[0] == 50:
                if len(event) != 29:
                    raise CoreError("invalid move message")
                code_move: int = int.from_bytes(event[1:5], "little")
                c0, l0, s0, p0 = struct.unpack_from("<BBII", event, 5)
                c1, l1, s1, p1 = struct.unpack_from("<BBII", event, 15)
                reason_move: int = int.from_bytes(event[25:29], "little")
                matches: list[BoardCard] = [card for card in self.board if card.controller == c0 and card.location == l0 and card.sequence == s0]
                if len(matches) != 1 or (code_move and matches[0].card_id not in (0, code_move)):
                    raise CoreError(f"unresolved board move for card {code_move}")
                moving: BoardCard = matches[0]
                self.board.remove(moving)
                if l0 in (1, 2, 16, 32, 64):
                    self.board = [card.model_copy(update={"sequence": card.sequence - 1}) if card.controller == c0 and card.location == l0 and card.sequence > s0 else card for card in self.board]
                self.board.append(moving.model_copy(update={"card_id": code_move if moving.card_id == 0 else moving.card_id, "controller": c1, "location": l1, "sequence": s1, "position": p1}))
                events.append(Event(message_id=50, raw=event, card_id=code_move, previous=Location(controller=c0, location=l0, sequence=s0, position=p0), current=Location(controller=c1, location=l1, sequence=s1, position=p1), reason=reason_move))
                continue
            if event[0] in (12, 13):
                if prompt is not None or len(event) != (24 if event[0] == 12 else 10) or event[1] not in (0, 1):
                    raise CoreError("invalid yes-no message")
                card_yes: int | None = int.from_bytes(event[2:6], "little") if event[0] == 12 else None
                controller_yes: int | None = None
                location_yes: int | None = None
                sequence_yes: int | None = None
                position_yes: int | None = None
                if event[0] == 12:
                    controller_yes, location_yes, sequence_yes, position_yes = struct.unpack_from("<BBII", event, 6)
                description_yes: int = int.from_bytes(event[-8:], "little")
                options_yes: tuple[Option, ...] = tuple(Option(id=action_yes, action=action_yes, card_id=card_yes, controller=controller_yes, location=location_yes, sequence=sequence_yes, position=position_yes, description=description_yes) for action_yes in ("yes", "no"))
                responses["yes"] = struct.pack("<i", 1)
                responses["no"] = struct.pack("<i", 0)
                prompt = Prompt(id=uuid.uuid4().hex, actor="player" if event[1] == 0 else "opponent", kind="yes_no", options=options_yes, constraints={"min": 1, "max": 1})
                continue
            if event[0] == 26:
                if prompt is not None or len(event) < 20 or event[1] not in (0, 1) or event[2] not in (0, 1) or event[3] not in (0, 1):
                    raise CoreError("invalid select-unselect message")
                minimum_group, maximum_group, count_available = struct.unpack_from("<III", event, 4)
                cursor_group: int = 16
                group_options: list[Option] = []
                if count_available > 256 or cursor_group + count_available * 14 + 4 > len(event):
                    raise CoreError("invalid select-unselect count")
                count_selected: int = int.from_bytes(event[cursor_group + count_available * 14:cursor_group + count_available * 14 + 4], "little")
                if count_selected > 256 or len(event) != cursor_group + (count_available + count_selected) * 14 + 4:
                    raise CoreError("invalid select-unselect length")
                for index_group in range(count_available + count_selected):
                    at_group: int = cursor_group + index_group * 14 + (4 if index_group >= count_available else 0)
                    cg, controller_g, loc_g, seq_g, pos_g = struct.unpack_from("<IBBII", event, at_group)
                    action_g: str = "select" if index_group < count_available else "unselect"
                    key_g: str = f"{action_g}:{cg}:{controller_g}:{loc_g}:{seq_g}:{pos_g}:{index_group}"
                    group_options.append(Option(id=key_g, action=action_g, card_id=cg, controller=controller_g, location=loc_g, sequence=seq_g, position=pos_g))
                    responses[key_g] = struct.pack("<II", 1, index_group)
                if event[2] or event[3]:
                    key_finish: str = "finish" if event[2] else "cancel"
                    group_options.append(Option(id=key_finish, action=key_finish))
                    responses[key_finish] = struct.pack("<i", -1)
                prompt = Prompt(id=uuid.uuid4().hex, actor="player" if event[1] == 0 else "opponent", kind="select_unselect", options=tuple(group_options), constraints={"min": minimum_group, "max": maximum_group, "finishable": bool(event[2]), "cancelable": bool(event[3])})
                continue
            if event[0] == 15:
                if prompt is not None or len(event) < 15 or event[1] not in (0, 1):
                    raise CoreError("invalid select-card message")
                cancel: int = event[2]
                minimum, maximum, count_select = struct.unpack_from("<III", event, 3)
                if cancel not in (0, 1) or minimum != 1 or maximum != 1 or count_select > 256 or len(event) != 15 + count_select * 14:
                    raise CoreError("unsupported select-card constraints")
                select_options: list[Option] = []
                for selection in range(count_select):
                    code_select, controller_select, location_select, sequence_select, position_select = struct.unpack_from("<IBBII", event, 15 + selection * 14)
                    key_select: str = f"select:{code_select}:{controller_select}:{location_select}:{sequence_select}:{position_select}:{selection}"
                    select_options.append(Option(id=key_select, action="select", card_id=code_select, controller=controller_select, location=location_select, sequence=sequence_select, position=position_select))
                    responses[key_select] = struct.pack("<III", 0, 1, selection)
                if cancel:
                    select_options.append(Option(id="cancel", action="cancel"))
                    responses["cancel"] = struct.pack("<i", -1)
                prompt = Prompt(id=uuid.uuid4().hex, actor="player" if event[1] == 0 else "opponent", kind="select_card", options=tuple(select_options), constraints={"min": minimum, "max": maximum, "cancelable": bool(cancel)})
                continue
            if event[0] in (18, 19):
                if prompt is not None or len(event) != (7 if event[0] == 18 else 7) or event[1] not in (0, 1):
                    raise CoreError("invalid placement or position message")
                selected_options: list[Option] = []
                if event[0] == 18:
                    if event[2] != 1:
                        raise CoreError("unsupported multi-zone selection")
                    mask: int = int.from_bytes(event[3:7], "little")
                    for bit in range(32):
                        if mask & (1 << bit):
                            continue
                        index_zone: int = bit % 16
                        if index_zone < 7:
                            location_zone, sequence_zone = 4, index_zone
                        elif 8 <= index_zone < 16:
                            location_zone, sequence_zone = 8, index_zone - 8
                        else:
                            continue
                        controller_zone: int = event[1] if bit < 16 else 1 - event[1]
                        key_zone: str = f"zone:{controller_zone}:{location_zone}:{sequence_zone}"
                        selected_options.append(Option(id=key_zone, action="zone", controller=controller_zone, location=location_zone, sequence=sequence_zone))
                        responses[key_zone] = bytes((controller_zone, location_zone, sequence_zone))
                    kind: Literal["zone", "position"] = "zone"
                else:
                    card_position: int = int.from_bytes(event[2:6], "little")
                    for position in (1, 2, 4, 8):
                        if event[6] & position:
                            key_position: str = f"position:{position}"
                            selected_options.append(Option(id=key_position, action="position", card_id=card_position, position=position))
                            responses[key_position] = struct.pack("<I", position)
                    kind = "position"
                if not selected_options:
                    raise CoreError("empty placement or position prompt")
                prompt = Prompt(id=uuid.uuid4().hex, actor="player" if event[1] == 0 else "opponent", kind=kind, options=tuple(selected_options), constraints={"min": 1, "max": 1})
                continue
            if event[0] == 11:
                if prompt is not None or len(event) < 2 or event[1] not in (0, 1):
                    raise CoreError("invalid idle message")
                cursor: int = 2
                idle_options: list[Option] = []
                for category, action in enumerate(("summon", "special_summon", "reposition", "set_monster", "set_spell", "activate")):
                    if cursor + 4 > len(event):
                        raise CoreError("truncated idle count")
                    count_idle: int = int.from_bytes(event[cursor:cursor + 4], "little")
                    cursor += 4
                    if count_idle > 256:
                        raise CoreError("invalid idle count")
                    for index_idle in range(count_idle):
                        entry_size: int = 7 if category == 2 else 19 if category == 5 else 10
                        if cursor + entry_size > len(event):
                            raise CoreError("truncated idle option")
                        code_idle: int = int.from_bytes(event[cursor:cursor + 4], "little")
                        controller_idle: int = event[cursor + 4]
                        location_idle: int = event[cursor + 5]
                        sequence_idle: int = int.from_bytes(event[cursor + 6:cursor + (7 if category == 2 else 10)], "little")
                        description_idle: int | None = int.from_bytes(event[cursor + 10:cursor + 18], "little") if category == 5 else None
                        flag_idle: int | None = event[cursor + 18] if category == 5 else None
                        key_idle: str = f"{action}:{code_idle}:{controller_idle}:{location_idle}:{sequence_idle}:{description_idle}:{flag_idle}:{index_idle}"
                        idle_options.append(Option(id=key_idle, action=action, card_id=code_idle, controller=controller_idle, location=location_idle, sequence=sequence_idle, description=description_idle, flag=flag_idle))
                        responses[key_idle] = struct.pack("<I", (index_idle << 16) | category)
                        cursor += entry_size
                if len(event) != cursor + 3:
                    raise CoreError("invalid idle suffix")
                for index_phase, action_phase in enumerate(("battle_phase", "end_phase", "shuffle_hand")):
                    if event[cursor + index_phase]:
                        idle_options.append(Option(id=action_phase, action=action_phase))
                        responses[action_phase] = struct.pack("<I", 6 + index_phase)
                prompt = Prompt(id=uuid.uuid4().hex, actor="player" if event[1] == 0 else "opponent", kind="idle", options=tuple(idle_options), constraints={"min": 1, "max": 1})
                continue
            if event[0] != 16:
                raise CoreError(f"unsupported message {event[0]}")
            if prompt is not None or len(event) < 16:
                raise CoreError("invalid chain message")
            actor: int = event[1]
            forced: int = event[3]
            count: int = int.from_bytes(event[12:16], "little")
            if actor not in (0, 1) or forced not in (0, 1) or len(event) != 16 + count * 23 or count > 256:
                raise CoreError("invalid chain message")
            options: list[Option] = []
            if not forced:
                options.append(Option(id="pass", action="pass"))
                responses["pass"] = struct.pack("<i", -1)
            for index in range(count):
                code, controller, location, sequence, position, description, flag = struct.unpack_from("<IBBIIQB", event, 16 + index * 23)
                option_id: str = f"activate:{code}:{controller}:{location}:{sequence}:{position}:{description}:{flag}:{index}"
                options.append(Option(id=option_id, action="activate", card_id=code, controller=controller, location=location, sequence=sequence, position=position, description=description, flag=flag))
                responses[option_id] = struct.pack("<i", index)
            if not options:
                raise CoreError("invalid empty forced chain")
            prompt = Prompt(id=uuid.uuid4().hex, actor="player" if actor == 0 else "opponent", kind="chain", options=tuple(options), constraints={"forced": bool(forced), "min": 1, "max": 1})
        if status == 1 and prompt is None:
            raise CoreError("unsupported waiting prompt")
        self.prompt = prompt
        self.responses = responses
        return Frame(board=tuple(self.board), events=tuple(events), prompt=prompt, stop=("turn_end" if turn_end else "duel_end") if status == 0 else None)

    def confirm(self, prompt_id: str, picks: tuple[str, ...]) -> Choice:
        if self.prompt is None or prompt_id != self.prompt.id or len(picks) != 1 or picks[0] not in self.responses:
            raise InvalidChoice("stale or invalid choice")
        options: tuple[Option, ...] = tuple(option for option in self.prompt.options if option.id == picks[0])
        if len(options) != 1:
            raise InvalidChoice("ambiguous choice")
        return Choice(prompt_id=prompt_id, picks=picks, options=options)

    def submit(self, choice: Choice) -> Frame:
        try:
            require_source_stamp(self.expected)
            confirmed: Choice = self.confirm(choice.prompt_id, choice.picks)
            if choice != confirmed:
                raise InvalidChoice("choice semantics changed")
            response: bytes = self.responses[confirmed.picks[0]]
            self.prompt = None
            self.responses = {}
            status, message = self.transport.respond(response)
            require_source_stamp(self.expected)
            return self._frame(status, message)
        except InvalidChoice:
            try:
                require_source_stamp(self.expected)
            except SourceChanged:
                self.close()
                raise
            raise
        except BaseException:
            self.close()
            require_source_stamp(self.expected)
            raise

    def close(self) -> None:
        self.prompt = None
        self.responses = {}
        self.transport.close()
