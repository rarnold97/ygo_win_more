import sqlite3
from contextlib import closing
from datetime import date
from pathlib import Path

import pytest

from yugioh_tools.banlists import read_banlist
from yugioh_tools.handtraps import active_banlist
from yugioh_tools.models import BanlistSnapshot
from yugioh_tools.update_banlist import update_banlist

URL: str = "https://www.yugioh-card.com/en/limited/list_2026-10-19/"
HEADER: str = "<tr><td><strong>Card Type</strong></td><td>Card Name</td><td>Advanced Format</td><td>Traditional Format</td><td>Remarks</td></tr>"
PAGE: bytes = f"""<article><h3>Effective from October 19, 2026</h3>
<p>Updated: 10/19/2026</p>
<p>The change to "Gamma" does not take effect until the release of <em>Example</em> on November 11, 2026.</p>
<table class="cardlist centertable">{HEADER}
<tr><td>Spell</td><td>Alpha &amp;   Beta</td><td>Forbidden</td><td>&nbsp;Limited</td><td>New</td></tr></table>
<table class="cardlist">{HEADER}
<tr><td>Monster</td><td>GAMMA</td><td>Limited</td><td>Limited</td><td></td></tr></table>
<table class="cardlist">{HEADER}
<tr><td>Trap</td><td>Delta</td><td>Semi-Limited</td><td>Semi-Limited</td><td></td></tr></table>
</article>""".encode()


def test_release_correction_and_idempotent_import(tmp_path: Path) -> None:
    snapshot: BanlistSnapshot = update_banlist(URL, tmp_path, html=PAGE)
    path: Path = tmp_path / "TCG_banlists/2026-10-19.md"
    assert read_banlist(path) == snapshot
    assert snapshot.entries[0].name == "Alpha & Beta"
    assert snapshot.entries[1].effective == date(2026, 11, 11)
    original: bytes = path.read_bytes() + b"\nAdditional editorial notes\n"
    path.write_bytes(original)
    update_banlist(URL + "?tracking=123", tmp_path, html=PAGE)
    assert path.read_bytes() == original
    update_banlist(URL, tmp_path, html=PAGE.replace(b"Delta", b"Corrected"))
    assert next((tmp_path / "cache/banlists").glob("*.md")).read_bytes() == original
    future: bytes = PAGE.replace(b"October 19, 2026", b"January 1, 2027").replace(
        b"November 11, 2026", b"February 1, 2027"
    )
    update_banlist(URL.replace("2026-10-19", "2027-01-01"), tmp_path, html=future)
    assert active_banlist(tmp_path, date(2026, 12, 31)).entries[-1].name == "Corrected"
    assert active_banlist(tmp_path, date(2027, 1, 1)).entries[-1].name == "Delta"
    db: sqlite3.Connection
    with closing(sqlite3.connect(tmp_path / "cache/banlists/index.sqlite3")) as db:
        assert db.execute("SELECT COUNT(*) FROM restrictions").fetchone() == (6,)
        assert db.execute(
            "SELECT effective FROM restrictions WHERE list_date='2026-10-19' AND name='GAMMA'"
        ).fetchone() == ("2026-11-11",)
        assert db.execute("SELECT count(*) FROM banlists").fetchone() == (2,)


@pytest.mark.parametrize(
    "bad",
    [
        PAGE.replace(b"October 19", b"October 18"),
        PAGE.replace(b"Semi-Limited", b"Unknown"),
        PAGE.replace(b"Delta", b"GAMMA"),
        PAGE.replace(b"Card Name", b"Name"),
        PAGE.replace(b"until the release", b"after the release"),
        PAGE.split(b'<table class="cardlist">')[0] + b"</article>",
        PAGE[:-10],
    ],
)
def test_bad_input_leaves_both_records_unchanged(tmp_path: Path, bad: bytes) -> None:
    update_banlist(URL, tmp_path, html=PAGE)
    files: list[Path] = [
        tmp_path / "TCG_banlists/2026-10-19.md",
        tmp_path / "cache/banlists/index.sqlite3",
    ]
    originals: list[bytes] = [p.read_bytes() for p in files]
    with pytest.raises(ValueError):
        update_banlist(URL, tmp_path, html=bad)
    assert [p.read_bytes() for p in files] == originals


@pytest.mark.parametrize(
    "url",
    [
        URL.replace("https:", "http:"),
        URL.replace(".com/", ".com.example.org/"),
        URL.replace("/en/", "/jp/"),
        "https://www.yugioh-card.com/en/limited/",
    ],
)
def test_only_official_dated_tcg_pages(tmp_path: Path, url: str) -> None:
    with pytest.raises(ValueError, match="dated Konami"):
        update_banlist(url, tmp_path)
    assert not list(tmp_path.iterdir())
