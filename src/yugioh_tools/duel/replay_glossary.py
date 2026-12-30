"""Local, sanitized index of DuelingBook replay recordings."""

import json
import math
import os
import re
import sqlite3
import stat
import sys
import uuid
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

ID = r"^(?:[0-9]{1,20}-)?[0-9]{1,20}$"
MAX_BYTES = 8 * 1024 * 1024


class OpenRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: str = Field(pattern=ID)


class ImportRequest(OpenRequest):
    recording: dict[str, Any]


def iso(timestamp: float) -> str:
    return datetime.fromtimestamp(timestamp, UTC).isoformat().replace("+00:00", "Z")


def read_bounded(path: Path) -> bytes:
    fd: int = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        info: os.stat_result = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_BYTES:
            raise ValueError("Invalid replay file.")
        with os.fdopen(fd, "rb", closefd=False) as stream:
            data: bytes = stream.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ValueError("Replay file is too large.")
        return data
    finally:
        os.close(fd)


def parse_lesson(data: dict[str, Any]) -> list[dict[str, Any]]:
    graph: Any = data.get("graph")
    nodes: Any = graph.get("nodes") if isinstance(graph, dict) else None
    if not isinstance(nodes, list) or not nodes or len(nodes) > 100000:
        raise ValueError("Invalid replay lesson.")
    result: list[dict[str, Any]] = []
    for node in nodes:
        if not isinstance(node, dict) or not isinstance(node.get("presentation"), dict):
            continue
        presentation: dict[str, Any] = node["presentation"]
        action: Any = presentation.get("play")
        if not isinstance(action, str) or re.search(
            "chat|message", action, re.IGNORECASE
        ):
            continue
        actor: Any = node.get("actor")
        turn: Any = presentation.get("turn")
        seconds: Any = presentation.get("seconds")
        result.append(
            {
                "match": 1,
                "game": 1,
                "turn": turn if type(turn) is int and 0 <= turn <= 10000 else 0,
                "action": action[:256],
                "player": actor if actor in ("player", "opponent") else "",
                "card": "",
                "seconds": seconds
                if type(seconds) in (int, float) and math.isfinite(seconds)
                else None,
            }
        )
    if not result:
        raise ValueError("No replay moves.")
    return result


def parse_recording(data: dict[str, Any]) -> list[dict[str, Any]]:
    plays: Any = data.get("plays")
    if not isinstance(plays, list) or not plays or len(plays) > 100000:
        raise ValueError("Expected replay plays.")
    match: int = 1
    game: int = 1
    turn: int = 0
    known: dict[int, str] = {}
    moves: list[dict[str, Any]] = []
    for event in plays:
        if (
            not isinstance(event, dict)
            or not isinstance(event.get("play"), str)
            or len(event["play"]) > 256
        ):
            raise ValueError("Invalid play.")
        action: str = event["play"]
        if action in ("Back to RPS", "Begin next duel"):
            if action == "Back to RPS":
                match += 1
                game = 1
            else:
                game += 1
            turn = 0
            known.clear()
            continue
        if action == "RPS" or re.search("chat|message", action, re.IGNORECASE):
            continue
        if action == "Start turn":
            turn += 1
        card_data: Any = event.get("card")
        name: str = (
            card_data.get("name", "")
            if isinstance(card_data, dict)
            and isinstance(card_data.get("name", ""), str)
            else ""
        )
        name = name[:256]
        card_id: Any = event.get("id")
        if name and type(card_id) is int:
            known[card_id] = name
        if re.search("shuffle", action, re.IGNORECASE):
            known.clear()
        player: Any = event.get("username")
        seconds: Any = event.get("seconds")
        moves.append(
            {
                "match": match,
                "game": game,
                "turn": turn,
                "action": action,
                "player": player[:256] if isinstance(player, str) else "",
                "card": name
                or (known.get(card_id, "") if type(card_id) is int else ""),
                "seconds": seconds
                if type(seconds) in (int, float) and math.isfinite(seconds)
                else None,
            }
        )
    if not moves:
        raise ValueError("No playable actions.")
    return moves


class ReplayGlossary:
    def __init__(self, root: Path) -> None:
        self.root: Path = root
        root.mkdir(parents=True, exist_ok=True)
        self.db: Path = root / "index.sqlite3"
        with closing(self.connect()) as db, db:
            db.executescript(
                "CREATE TABLE IF NOT EXISTS replays (id TEXT PRIMARY KEY, moves TEXT NOT NULL, updated REAL NOT NULL, last_opened REAL, opens INTEGER NOT NULL DEFAULT 0); CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS summaries (id TEXT PRIMARY KEY, data TEXT NOT NULL);"
            )
            db.execute("""CREATE TABLE IF NOT EXISTS replay_bookmarks (
                url TEXT NOT NULL UNIQUE, replay_id TEXT NOT NULL, match_no INTEGER NOT NULL CHECK(match_no > 0),
                game INTEGER NOT NULL CHECK(game > 0), PRIMARY KEY(replay_id, match_no, game)
            )""")
            db.execute("""CREATE TABLE IF NOT EXISTS replay_urls (
                url TEXT PRIMARY KEY, replay_id TEXT NOT NULL REFERENCES replays(id),
                match_no INTEGER NOT NULL, game INTEGER NOT NULL, converted_at REAL NOT NULL
            )""")
            db.execute("""CREATE TABLE IF NOT EXISTS replay_lessons (
                replay_id TEXT NOT NULL REFERENCES replays(id), match_no INTEGER NOT NULL,
                game INTEGER NOT NULL, payload TEXT NOT NULL, converted_at REAL NOT NULL,
                PRIMARY KEY (replay_id, match_no, game)
            )""")

    def connect(self) -> sqlite3.Connection:
        return sqlite3.connect(self.db, timeout=10)

    def put(
        self,
        replay_id: str,
        moves: list[dict[str, Any]],
        updated: float,
        recording: dict[str, Any] | None = None,
        *,
        selection: tuple[int, int] | None = None,
        lessons: list[dict[str, Any]] | None = None,
    ) -> None:
        with closing(self.connect()) as db, db:
            db.execute(
                "INSERT INTO replays(id,moves,updated) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET moves=excluded.moves,updated=excluded.updated",
                (replay_id, json.dumps(moves, ensure_ascii=False), updated),
            )
            players: list[str] = list(
                dict.fromkeys(move["player"] for move in moves if move["player"])
            )
            seats: list[str] = []
            for key in ("player1", "player2"):
                seat: Any = recording.get(key) if recording else None
                name: Any = seat.get("username") if isinstance(seat, dict) else None
                seats.append(name[:256] if isinstance(name, str) else "")
            if recording is None:
                # Native lessons name roles directly, regardless of who went first.
                seats = ["player", "opponent"]
            else:
                unassigned: list[str] = [name for name in players if name not in seats]
                for index in range(2):
                    if not seats[index] and unassigned:
                        seats[index] = unassigned.pop(0)
                # The first number in the replay URL selects the pilot in replayLessons.
                second: Any = recording.get("player2")
                if (
                    isinstance(second, dict)
                    and str(second.get("user_id")) == replay_id.partition("-")[0]
                ):
                    seats.reverse()
            summary: dict[str, Any] = {
                "player": seats[0],
                "opponent": seats[1],
                "cards": sorted({move["card"] for move in moves if move["card"]}),
                "moves": len(moves),
                "games": len({(move["match"], move["game"]) for move in moves}),
                "matches": len({move["match"] for move in moves}),
            }
            db.execute(
                "INSERT OR REPLACE INTO summaries(id,data) VALUES(?,?)",
                (replay_id, json.dumps(summary, ensure_ascii=False)),
            )
            if selection:
                match_no: int
                game: int
                match_no, game = selection
                url: str = f"https://www.duelingbook.com/replay?id={replay_id}"
                if match_no > 1:
                    url += f"&match={match_no}"
                if game > 1:
                    url += f"&game={game}"
                db.execute(
                    """INSERT INTO replay_urls (url, replay_id, match_no, game, converted_at)
                              VALUES (?, ?, ?, ?, ?) ON CONFLICT(url)
                              DO UPDATE SET converted_at=excluded.converted_at""",
                    (url, replay_id, match_no, game, updated),
                )
                for lesson in lessons or []:
                    identity: re.Match[str] | None = re.fullmatch(
                        rf"db-{re.escape(replay_id)}-m{match_no}-g([1-9][0-9]*)", lesson["id"]
                    )
                    if not identity or int(identity[1]) < game or lesson["format"] != "ygolesson":
                        raise ValueError("Lesson does not match the selected replay.")
                    db.execute(
                        """INSERT INTO replay_lessons VALUES(?,?,?,?,?)
                           ON CONFLICT(replay_id,match_no,game) DO UPDATE SET
                           payload=excluded.payload, converted_at=excluded.converted_at""",
                        (replay_id, match_no, int(identity[1]), json.dumps(lesson, ensure_ascii=False, separators=(",", ":")), updated),
                    )

    def import_recording(
        self,
        replay_id: str,
        recording: dict[str, Any],
        *,
        selection: tuple[int, int] | None = None,
        lessons: list[dict[str, Any]] | None = None,
    ) -> None:
        OpenRequest(id=replay_id)
        self.put(
            replay_id,
            parse_recording(recording),
            datetime.now(UTC).timestamp(),
            recording,
            selection=selection,
            lessons=lessons,
        )

    def sync(self) -> None:
        for path in self.root.glob("*.json"):
            if not re.fullmatch(ID, path.stem) or path.is_symlink():
                continue
            try:
                info: os.stat_result = path.stat()
                if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_BYTES:
                    continue
                with closing(self.connect()) as db, db:
                    previous: tuple[float] | None = db.execute(
                        "SELECT updated FROM replays WHERE id=?", (path.stem,)
                    ).fetchone()
                if previous and previous[0] >= info.st_mtime:
                    continue
                data: Any = json.loads(read_bounded(path))
                if isinstance(data, dict):
                    self.put(path.stem, parse_recording(data), info.st_mtime, data)
            except (OSError, ValueError, OverflowError):
                continue
        opened: Path = self.root / "opened"
        if opened.is_symlink() or not opened.is_dir():
            return
        for path in opened.glob("*.json"):
            try:
                if (
                    path.is_symlink()
                    or not path.is_file()
                    or path.stat().st_size > MAX_BYTES
                ):
                    continue
                event: Any = json.loads(read_bounded(path))
                if (
                    not isinstance(event, dict)
                    or not isinstance(event.get("eventId"), str)
                    or not isinstance(event.get("id"), str)
                ):
                    continue
                event_id: str = str(uuid.UUID(event["eventId"]))
                replay_id: str = OpenRequest(id=event["id"]).id
                timestamp: Any = event.get("openedAt")
                if (
                    type(timestamp) not in (int, float)
                    or not math.isfinite(timestamp)
                    or timestamp < 0
                    or timestamp > 253402300799000
                ):
                    continue
                with closing(self.connect()) as db, db:
                    exists: bool = (
                        db.execute(
                            "SELECT 1 FROM replays WHERE id=?", (replay_id,)
                        ).fetchone()
                        is not None
                    )
                if not exists:
                    lesson: Any = event.get("lesson")
                    if not isinstance(lesson, dict):
                        continue
                    self.put(replay_id, parse_lesson(lesson), timestamp / 1000)
                with closing(self.connect()) as db, db:
                    inserted: int = db.execute(
                        "INSERT OR IGNORE INTO events(id) VALUES(?)", (event_id,)
                    ).rowcount
                    if inserted:
                        db.execute(
                            "UPDATE replays SET opens=opens+1,last_opened=MAX(COALESCE(last_opened,0),?) WHERE id=?",
                            (timestamp / 1000, replay_id),
                        )
                path.unlink(missing_ok=True)
            except (OSError, ValueError, OverflowError):
                continue

    def open(self, replay_id: str) -> bool:
        with closing(self.connect()) as db, db:
            return (
                db.execute(
                    "UPDATE replays SET opens=opens+1,last_opened=? WHERE id=?",
                    (datetime.now(UTC).timestamp(), replay_id),
                ).rowcount
                == 1
            )

    def get(self, replay_id: str) -> list[dict[str, Any]] | None:
        with closing(self.connect()) as db, db:
            row: tuple[str] | None = db.execute(
                "SELECT moves FROM replays WHERE id=?", (replay_id,)
            ).fetchone()
        return json.loads(row[0]) if row else None

    def list(self) -> list[dict[str, Any]]:
        self.sync()
        with closing(self.connect()) as db, db:
            rows: list[tuple[str, str, float, float | None, int]] = db.execute(
                "SELECT r.id,s.data,r.updated,r.last_opened,r.opens FROM replays r JOIN summaries s ON s.id=r.id ORDER BY r.last_opened DESC,r.updated DESC,r.id"
            ).fetchall()
        result: list[dict[str, Any]] = []
        for replay_id, raw, updated, last_opened, opens in rows:
            summary: dict[str, Any] = json.loads(raw)
            result.append(
                {
                    "id": replay_id,
                    **summary,
                    "updatedAt": iso(updated),
                    "lastOpened": iso(last_opened) if last_opened is not None else None,
                    "opens": opens,
                }
            )
        return result


if __name__ == "__main__":
    # The launcher sends the exact response it validated and exported, including manual imports.
    try:
        if sys.argv[2] == "--bookmark":
            store: ReplayGlossary = ReplayGlossary(Path(sys.argv[1]))
            bookmarks: list[dict[str, Any]] = json.load(sys.stdin)
            with closing(store.connect()) as connection, connection:
                connection.executemany(
                    "INSERT INTO replay_bookmarks(url, replay_id, match_no, game) VALUES(:url, :id, :match, :game) ON CONFLICT DO NOTHING",
                    bookmarks,
                )
            raise SystemExit(0)
        payload: dict[str, Any] = json.load(sys.stdin)
        ReplayGlossary(Path(sys.argv[1])).import_recording(
            sys.argv[2], payload["recording"], selection=(int(sys.argv[3]), int(sys.argv[4])),
            lessons=payload["lessons"],
        )
    except (OSError, ValueError, sqlite3.Error) as error:
        raise SystemExit(f"Replay index update failed: {error}") from error
