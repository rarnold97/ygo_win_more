"""Start the local pgAdmin viewer without modifying the app's database."""

import json
import os
import subprocess
import sys
import time
import webbrowser
from pathlib import Path
from typing import Any
from urllib.request import urlopen

from yugioh_tools.duel.replay_glossary import ReplayGlossary

root: Path = Path(__file__).resolve().parents[2]
background: bool = sys.argv[1] == "ensure"
sample: bool = sys.argv[1] == "sample"
default_port: int = 8767 if sample else 8766
port: str = os.environ.get("REPLAY_DEBUG_PORT", str(default_port))
if not port.isascii() or not port.isdecimal() or not 1 <= int(port) <= 65535:
    raise SystemExit("REPLAY_DEBUG_PORT must be an integer between 1 and 65535.")
port = str(int(port))
project: str = "ygo-replay-demo" if sample else "ygo-replay-live"
if int(port) != default_port:
    project += "-" + port
cache: Path = (
    root / ".cache/replay-debug"
    if sample
    else Path(os.environ["LESSON_REPLAY_CACHE"]).resolve()
)
database: Path = cache / "index.sqlite3"
if sample and not database.exists():
    fixture: dict[str, Any] = json.loads(
        (root / "db_replays/simulated.json").read_text()
    )
    ReplayGlossary(cache).import_recording("1-42", fixture)
if not database.is_file() or database.is_symlink():
    raise SystemExit(
        f"No SQLite index at {database}. Choose an existing --cache DIR or use debug sample."
    )

compose: list[str] = ["docker", "compose", "-p", project, "-f", "compose.replays.yaml"]
mounts: dict[str, Path] = {"/data/replays.db": database}
banlists: Path = root / "data/cache/banlists/index.sqlite3"
if not sample and banlists.is_file() and not banlists.is_symlink():
    compose.extend(["-f", "db_replays/debug/banlists.yaml"])
    mounts["/data/banlists.db"] = banlists
env: dict[str, str] = dict(
    os.environ, LESSON_REPLAY_CACHE=str(cache), REPLAY_DEBUG_PORT=port
)
try:
    existing: str = subprocess.check_output(
        [*compose, "ps", "-q", "replay-db"], env=env, text=True
    ).strip()
    if existing and not sample:
        old: dict[str, Any] = json.loads(
            subprocess.check_output(["docker", "inspect", existing])
        )[0]
        if not any(
            m["Destination"] == "/data/replays.db"
            and Path(m["Source"]).resolve() == database
            for m in old["Mounts"]
        ):
            raise SystemExit(
                "Another cache is open. Choose a different REPLAY_DEBUG_PORT."
            )
        if background and old["State"].get("Health", {}).get("Status") == "healthy":
            raise SystemExit(0)
    if background:
        subprocess.run([*compose, "up", "-d", "replay-db"], env=env, check=True)
        raise SystemExit(0)
    print(
        "Starting pgAdmin. The first launch builds the read-only SQLite adapter…",
        flush=True,
    )
    subprocess.run(
        [*compose, "up", "-d", "--build", "--quiet-build"], env=env, check=True
    )
    service: str
    for service in ("replay-db", "pgadmin"):
        container: str = subprocess.check_output(
            [*compose, "ps", "-q", service], env=env, text=True
        ).strip()
        info: dict[str, Any] = json.loads(
            subprocess.check_output(["docker", "inspect", container])
        )[0]
        if service == "replay-db":
            actual: dict[str, Path] = {
                m["Destination"]: Path(m["Source"]).resolve()
                for m in info["Mounts"]
                if m["Destination"].startswith("/data/") and not m["RW"]
            }
            if actual != mounts or info["HostConfig"]["PortBindings"]:
                raise SystemExit(
                    "Unexpected database mount or published PostgreSQL port."
                )
        elif info["NetworkSettings"]["Ports"].get("8080/tcp") != [
            {"HostIp": "127.0.0.1", "HostPort": port}
        ]:
            raise SystemExit("Unexpected pgAdmin port mapping.")
    if sample:
        steps: str = subprocess.check_output(
            [
                *compose,
                "exec",
                "-T",
                "replay-db",
                "psql",
                "-h",
                "127.0.0.1",
                "-U",
                "viewer",
                "-d",
                "replays",
                "-Atc",
                "SELECT step FROM opponent_moves WHERE replay='1-42' ORDER BY step",
            ],
            env=env,
            text=True,
        )
        if steps.split() != ["4", "5", "7", "19", "20"]:
            raise SystemExit("Unexpected opponent moves in the sample database.")
except (FileNotFoundError, subprocess.CalledProcessError) as error:
    raise SystemExit(
        f"Could not start pgAdmin. Check Docker and run docker compose -p {project} -f compose.replays.yaml logs."
    ) from error

url: str = f"http://127.0.0.1:{port}/"
deadline: float = time.monotonic() + 90
while True:
    try:
        with urlopen(url + "misc/ping", timeout=2) as response:
            if response.read(32).strip() == b"PING":
                break
    except OSError:
        pass
    if time.monotonic() >= deadline:
        raise SystemExit(f"pgAdmin did not become ready at {url}")
    time.sleep(0.5)
print(f"pgAdmin: {url}", flush=True)
print("Servers → Win More (read only) → Databases → replays → Schemas → public → Views")
print(
    "Right-click",
    "opponent_moves" if sample else "moves",
    "→ View/Edit Data → All Rows",
)
print(
    f"To stop it: docker compose -p {project} -f compose.replays.yaml down", flush=True
)
webbrowser.open(url)
