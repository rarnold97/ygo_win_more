"""Import a dated Konami TCG list and refresh the local SQLite banlist index."""

import hashlib
import re
import sqlite3
import sys
from collections import Counter
from contextlib import closing
from datetime import date, datetime
from http.client import HTTPException, HTTPResponse, HTTPSConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import SplitResult, urlsplit

from bs4 import BeautifulSoup, Tag

from yugioh_tools.banlists import read_banlist
from yugioh_tools.models import BanlistEntry, BanlistSnapshot

COLUMNS: list[str] = [
    "Card Type",
    "Card Name",
    "Advanced Format",
    "Traditional Format",
    "Remarks",
]
LIMITS: tuple[str, ...] = ("Forbidden", "Limited", "Semi-Limited", "Unlimited")
DATE: str = r"[A-Za-z]+ \d{1,2}, \d{4}"


def update_banlist(
    url: str, data: Path, *, html: bytes | None = None
) -> BanlistSnapshot:
    link: SplitResult = urlsplit(url.strip())
    match: re.Match[str] | None = re.fullmatch(
        r"/en/limited/list_(\d{4}-\d{2}-\d{2})/?", link.path
    )
    if (
        link.scheme != "https"
        or link.netloc.lower() not in ("www.yugioh-card.com", "yugioh-card.com")
        or not match
    ):
        raise ValueError(
            "Paste a dated Konami TCG URL like https://www.yugioh-card.com/en/limited/list_2026-10-19/"
        )
    effective: date = date.fromisoformat(match[1])
    path: str = f"/en/limited/list_{effective}/"
    source: str = "https://www.yugioh-card.com" + path
    if html is None:
        # Fetch only the canonical HTTPS endpoint. Never follow an off-site redirect.
        connection: HTTPSConnection = HTTPSConnection("www.yugioh-card.com", timeout=20)
        with closing(connection):
            connection.request("GET", path, headers={"User-Agent": "YGO-Win-More/1.0"})
            response: HTTPResponse = connection.getresponse()
            if (
                response.status != 200
                or response.headers.get_content_type() != "text/html"
            ):
                raise ValueError(
                    f"Expected a Konami list page, received HTTP {response.status} {response.reason}."
                )
            html = response.read(2_000_001)
    if len(html) > 2_000_000 or b"</article>" not in html.lower():
        raise ValueError("Incomplete or unexpected Konami page.")
    soup: BeautifulSoup = BeautifulSoup(html.decode("utf-8"), "html.parser")
    article: Tag | None = soup.find("article")
    if article is None:
        raise ValueError("Missing list article.")
    headings: list[str] = [
        " ".join(h.get_text().split()) for h in article.select("h2,h3,h4")
    ]
    dates: list[str] = re.findall(
        rf"^Effective (?:from )?({DATE})$",
        "\n".join(headings),
        re.IGNORECASE | re.MULTILINE,
    )
    if len(dates) != 1 or datetime.strptime(dates[0], "%B %d, %Y").date() != effective:
        raise ValueError("Konami's effective date is missing or differs from the URL.")
    lines: list[str] = [
        f"# TCG Forbidden & Limited List — {dates[0]}",
        "",
        f"- Effective date: {effective}",
        f"- Retrieved: {date.today()}",
        f"- Official source: {source}",
        f"- Source HTML SHA-256: {hashlib.sha256(html).hexdigest()}",
    ]
    paragraph: Tag
    delayed: set[str] = set()
    for paragraph in article.select("p"):
        text: str = " ".join(paragraph.get_text().split())
        if text.startswith("Updated:"):
            updated: date = datetime.strptime(
                text.removeprefix("Updated:").strip(), "%m/%d/%Y"
            ).date()
            lines.append(f"- Source updated: {updated}")
        if not re.search(
            r"take(?:s)? effect|effective (?:on|until)|delayed", text, re.IGNORECASE
        ):
            continue
        note: re.Match[str] | None = re.fullmatch(
            rf'The change to ["“](.+?)["”] does not take effect until (.*?)({DATE})\.?',
            text,
            re.IGNORECASE,
        )
        if (
            not note
            or datetime.strptime(note[3], "%B %d, %Y").date() <= effective
            or note[1].casefold() in delayed
        ):
            raise ValueError(f"Review unrecognized effective-date exception: {text}")
        delayed.add(note[1].casefold())
        lines.append(
            f"- **Delayed change:** the change to {note[1]} does not take effect until {note[2]}**{note[3]}**."
        )

    counts: Counter[str] = Counter()
    table: Tag
    for table in article.select("table.cardlist"):
        rows: list[list[str]] = [
            [" ".join(cell.get_text().split()) for cell in tr.select("th,td")]
            for tr in table.select("tr")
        ]
        if len(rows) < 2 or rows[0] != COLUMNS:
            raise ValueError("Missing rows or unexpected Konami table headings.")
        cells: list[str]
        for cells in rows[1:]:
            if (
                len(cells) != 5
                or not cells[0]
                or not cells[1]
                or cells[2] not in LIMITS
                or cells[3] not in LIMITS
                or any("|" in c or "`" in c for c in cells)
            ):
                raise ValueError(f"Invalid card row: {cells}")
            counts[cells[2]] += 1
            cells[1] = f"`{cells[1]}`"
        lines.extend(
            [
                "",
                f"### {rows[1][2]} ({len(rows) - 1})",
                "",
                "| " + " | ".join(COLUMNS) + " |",
                "| --- | --- | --- | --- | --- |",
            ]
        )
        lines.extend("| " + " | ".join(row) + " |" for row in rows[1:])
    if not all(counts[status] for status in LIMITS[:3]):
        raise ValueError(
            "Incomplete list. Expected Forbidden, Limited and Semi-Limited cards."
        )

    directory: Path = data / "TCG_banlists"
    directory.mkdir(parents=True, exist_ok=True)
    target: Path = directory / f"{effective}.md"
    database: Path = data / "cache/banlists/index.sqlite3"
    database.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=directory) as work:
        staged: Path = Path(work) / "candidate.md"
        staged.write_text("\n".join(lines) + "\n", encoding="utf-8")
        # Use the same parser as the deck checker before publishing any changes.
        candidate: BanlistSnapshot = read_banlist(staged)
        previous: BanlistSnapshot | None = (
            read_banlist(target) if target.exists() else None
        )
        changed: bool = (
            not previous
            or previous.entries != candidate.entries
            or previous.source != source
        )
        snapshots: list[BanlistSnapshot] = [
            read_banlist(p) for p in directory.glob("*.md") if p != target
        ]
        snapshots.append(previous if previous and not changed else candidate)
        backup: Path | None = None
        if changed and previous:
            original: bytes = target.read_bytes()
            backup = (
                database.parent
                / f"{effective}-{hashlib.sha256(original).hexdigest()}.md"
            )
            backup.write_bytes(original)
        db: sqlite3.Connection
        published: bool = False
        try:
            with closing(sqlite3.connect(database)) as db, db:
                db.execute("BEGIN IMMEDIATE")
                db.execute(
                    "CREATE TABLE IF NOT EXISTS banlists (effective TEXT PRIMARY KEY, retrieved TEXT NOT NULL, source TEXT NOT NULL)"
                )
                db.execute("""CREATE TABLE IF NOT EXISTS restrictions (
                    list_date TEXT REFERENCES banlists(effective), name TEXT, card_type TEXT,
                    advanced TEXT, traditional TEXT, remarks TEXT, effective TEXT,
                    PRIMARY KEY(list_date, name))""")
                snapshot: BanlistSnapshot
                for snapshot in snapshots:
                    db.execute(
                        """INSERT INTO banlists VALUES (?, ?, ?)
                        ON CONFLICT(effective) DO UPDATE SET
                        retrieved=excluded.retrieved, source=excluded.source""",
                        (
                            snapshot.effective.isoformat(),
                            snapshot.retrieved.isoformat(),
                            snapshot.source,
                        ),
                    )
                    db.execute(
                        "DELETE FROM restrictions WHERE list_date = ?",
                        (snapshot.effective.isoformat(),),
                    )
                    db.executemany(
                        "INSERT INTO restrictions VALUES (?, ?, ?, ?, ?, ?, ?)",
                        [
                            (
                                snapshot.effective.isoformat(),
                                entry.name,
                                entry.card_type,
                                entry.advanced,
                                entry.traditional,
                                entry.remarks,
                                entry.effective.isoformat(),
                            )
                            for entry in snapshot.entries
                        ],
                    )
                if changed:
                    staged.replace(target)
                    published = True
        except Exception:
            if published:
                if backup:
                    staged.write_bytes(backup.read_bytes())
                    staged.replace(target)
                else:
                    target.unlink()
            raise
    print(
        f"{'Updated' if changed else 'Already current'} · {effective} · {counts.total()} cards"
    )
    print(", ".join(f"{counts[state]} {state}" for state in LIMITS if counts[state]))
    if effective > date.today():
        print(f"Scheduled for {effective}. Current legality is unchanged.")
    card: BanlistEntry
    for card in candidate.entries:
        if card.effective != effective:
            print(f"{card.name} · {card.advanced} from {card.effective}")
    print(f"{target} · {database}")
    return candidate


if __name__ == "__main__":
    try:
        update_banlist(sys.argv[1], Path("data"))
    except (ValueError, OSError, HTTPException, sqlite3.Error) as error:
        raise SystemExit(f"Banlist update failed: {error}") from error
