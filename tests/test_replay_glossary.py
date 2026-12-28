import hashlib
import json
import os
import subprocess
import time
import uuid
from pathlib import Path

import pytest

from yugioh_tools.duel.replay_glossary import ReplayGlossary, parse_recording


def test_cache_import_sanitizes_and_tracks_opens(tmp_path: Path) -> None:
    raw: dict = {
        "plays": [
            {"play": "Start turn", "username": "Alice"},
            {
                "play": "Activate",
                "username": "Alice",
                "id": 5,
                "card": {"name": "Example"},
            },
            {"play": "Chat", "username": "Alice", "message": "secret"},
            {"play": "Move", "id": 5},
            {"play": "Shuffle deck"},
            {"play": "Move", "id": 5},
        ]
    }
    (tmp_path / "1-2.json").write_text(json.dumps(raw))
    glossary: ReplayGlossary = ReplayGlossary(tmp_path)
    result: list[dict] = glossary.list()
    assert result[0]["id"] == "1-2" and result[0]["cards"] == ["Example"]
    assert glossary.get("1-2")[2]["card"] == "Example"
    assert glossary.get("1-2")[-1]["card"] == ""
    assert "secret" not in (tmp_path / "index.sqlite3").read_bytes().decode(
        "utf8", errors="ignore"
    )
    assert glossary.open("1-2")
    assert glossary.list()[0]["opens"] == 1
    assert not glossary.open("9-9")


def test_native_event_is_deduplicated_and_embedded_lesson_is_indexed(
    tmp_path: Path,
) -> None:
    glossary: ReplayGlossary = ReplayGlossary(tmp_path)
    opened: Path = tmp_path / "opened"
    opened.mkdir()
    event: dict = {
        "eventId": str(uuid.uuid4()),
        "id": "3-4",
        "openedAt": 1700000000000,
        "lesson": {
            "graph": {
                "nodes": [
                    {
                        "actor": "player",
                        "note": "private arbitrary note",
                        "presentation": {"play": "Start turn", "turn": 1},
                    }
                ]
            }
        },
    }
    (opened / "event.json").write_text(json.dumps(event))
    assert glossary.list()[0]["opens"] == 1
    assert glossary.get("3-4")[0]["action"] == "Start turn"
    (opened / "again.json").write_text(json.dumps(event))
    assert glossary.list()[0]["opens"] == 1
    assert not list(opened.iterdir())
    assert "private arbitrary note" not in (
        tmp_path / "index.sqlite3"
    ).read_bytes().decode("utf8", errors="ignore")


def test_reject_bad_import_and_skip_symlinks(tmp_path: Path) -> None:
    glossary: ReplayGlossary = ReplayGlossary(tmp_path)
    (tmp_path / "1-2.json").symlink_to(tmp_path / "missing")
    assert glossary.list() == []
    with pytest.raises(ValueError):
        glossary.import_recording("../bad", {"plays": [{"play": "Start turn"}]})
    with pytest.raises(ValueError):
        parse_recording({"plays": [{"play": "Chat"}]})


def test_opponent_moves_survive_cache_reload_and_match_native_replay(
    tmp_path: Path,
) -> None:
    root: Path = Path(__file__).resolve().parents[1]
    recording: dict = json.loads((root / "db_replays/simulated.json").read_text())
    (tmp_path / "1-42.json").write_text(json.dumps(recording))
    assert ReplayGlossary(tmp_path).list()[0]["opponent"] == "Opponent"
    moves: list[dict] = ReplayGlossary(tmp_path).get("1-42") or []
    native: dict = json.loads(
        (root / "tests/fixtures/lessons/duelingbook.ygolesson").read_text()
    )
    expected: list[tuple[int, str]] = [
        (4, "Declare"),
        (5, "To GY"),
        (7, "Banish"),
        (19, "Start turn"),
        (20, "Draw card"),
    ]
    assert len(moves) == len(native["graph"]["nodes"]) == 20
    assert [
        (i, m["action"]) for i, m in enumerate(moves, 1) if m["player"] == "Opponent"
    ] == expected
    assert [
        (i, n["presentation"]["play"])
        for i, n in enumerate(native["graph"]["nodes"], 1)
        if n["actor"] == "opponent"
    ] == expected
    assert moves[3]["card"] == "Ash Blossom & Joyous Spring"
    assert moves[-1]["card"] == ""


def test_native_opponent_first_does_not_swap_seats(tmp_path: Path) -> None:
    glossary: ReplayGlossary = ReplayGlossary(tmp_path)
    opened: Path = tmp_path / "opened"
    opened.mkdir()
    nodes: list[dict] = [
        {"actor": "opponent", "presentation": {"play": "Start turn"}},
        {"actor": "player", "presentation": {"play": "Declare"}},
    ]
    event: dict = {
        "eventId": str(uuid.uuid4()),
        "id": "5-6",
        "openedAt": 1700000000000,
        "lesson": {"graph": {"nodes": nodes}},
    }
    (opened / "event.json").write_text(json.dumps(event))
    row: dict = glossary.list()[0]
    assert (row["player"], row["opponent"]) == ("player", "opponent")


def test_partial_seat_metadata_when_opponent_goes_first(tmp_path: Path) -> None:
    glossary: ReplayGlossary = ReplayGlossary(tmp_path)
    glossary.import_recording(
        "1-2",
        {
            "player1": {"username": "Alice"},
            "plays": [
                {"play": "Start turn", "username": "Bob"},
                {"play": "Declare", "username": "Alice"},
            ],
        },
    )
    row: dict = glossary.list()[0]
    assert (row["player"], row["opponent"]) == ("Alice", "Bob")


def test_replay_url_selects_second_seat_like_native_export(tmp_path: Path) -> None:
    glossary: ReplayGlossary = ReplayGlossary(tmp_path)
    glossary.import_recording(
        "2-42",
        {
            "player1": {"username": "Alice", "user_id": 1},
            "player2": {"username": "Bob", "user_id": 2},
            "plays": [
                {"play": "Start turn", "username": "Alice"},
                {"play": "Declare", "username": "Bob"},
            ],
        },
    )
    row: dict = glossary.list()[0]
    assert (row["player"], row["opponent"]) == ("Bob", "Alice")


@pytest.mark.skipif(
    os.environ.get("WINMORE_TEST_DOCKER") != "1", reason="requires Docker Compose"
)
def test_read_only_postgres_viewer(tmp_path: Path) -> None:
    root: Path = Path(__file__).resolve().parents[1]
    sample: dict = json.loads((root / "db_replays/simulated.json").read_text())
    url: str = "https://www.duelingbook.com/replay?id=1-42"
    subprocess.run(
        [
            str(root / "winmore_cli"),
            "convert",
            url,
            "--json",
            str(root / "db_replays/simulated.json"),
            "--cache",
            str(tmp_path),
        ],
        cwd=root,
        check=True,
    )
    glossary: ReplayGlossary = ReplayGlossary(tmp_path)
    original: bytes = glossary.db.read_bytes()
    compose: list[str] = [
        "docker",
        "compose",
        "-p",
        f"viewer-test-{uuid.uuid4().hex}",
        "-f",
        str(root / "compose.replays.yaml"),
    ]
    env: dict[str, str] = dict(os.environ, LESSON_REPLAY_CACHE=str(tmp_path.resolve()))
    query: list[str] = [
        *compose,
        "exec",
        "-T",
        "replay-db",
        "psql",
        "-h",
        "127.0.0.1",
        "-d",
        "replays",
        "-U",
        "viewer",
        "-Atc",
    ]
    try:
        subprocess.run(
            [*compose, "up", "--build", "-d", "--wait", "replay-db"],
            env=env,
            check=True,
        )
        subprocess.run(
            [
                *compose,
                "exec",
                "-T",
                "replay-db",
                "test",
                "!",
                "-w",
                "/data/replays.db",
            ],
            env=env,
            check=True,
        )
        steps: str = subprocess.check_output(
            [*query, "SELECT step FROM opponent_moves ORDER BY step"],
            env=env,
            text=True,
        )
        assert steps.split() == ["4", "5", "7", "19", "20"]
        assert (
            subprocess.check_output(
                [*query, "SELECT url FROM public.replay_urls"], env=env, text=True
            ).strip()
            == url
        )
        result: subprocess.CompletedProcess[str] = subprocess.run(
            [*query, "SET transaction_read_only=off; DELETE FROM replays WHERE false"],
            env=env,
            text=True,
            capture_output=True,
            check=False,
        )
        assert result.returncode != 0 and "permission denied" in result.stderr
        assert glossary.db.read_bytes() == original
        # A new recording written by the app is visible without an import or restart.
        glossary.import_recording("1-43", sample)
        # Docker Desktop can expose a new SQLite header before the file has grown.
        expected: str = hashlib.sha256(glossary.db.read_bytes()).hexdigest()
        deadline: float = time.monotonic() + 10
        while (
            subprocess.check_output(
                [*compose, "exec", "-T", "replay-db", "sha256sum", "/data/replays.db"],
                env=env,
                text=True,
            ).split()[0]
            != expected
        ):
            assert time.monotonic() < deadline, "Bind mount did not refresh"
            time.sleep(0.2)
        assert (
            subprocess.check_output(
                [*query, "SELECT count(*) FROM moves"], env=env, text=True
            ).strip()
            == "40"
        )
    finally:
        subprocess.run([*compose, "down"], env=env, check=True)
