import json
import runpy
import sqlite3
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path

import pytest
from PIL import Image

SCRIPT: Path = Path(__file__).resolve().parents[1] / "scripts" / "prepare_study_frames.py"


@pytest.mark.parametrize(
    ("bits", "expected"),
    [
        (0x11, "normal"), (0x21, "effect"), (0x61, "fusion"),
        (0xA1, "ritual"), (0x2021, "synchro"), (0x800021, "xyz"),
        (0x4000021, "link"), (0x1000021, "effect-pendulum"),
        (0x10002, "spell"), (0x4, "trap"), (0, None),
        (0x3, None), (0x11 | 0x20, None), (0x61 | 0x80, None),
        (0x5000021, None),
    ],
)
def test_frame_key(bits: int, expected: str | None) -> None:
    namespace: dict[str, object] = runpy.run_path(str(SCRIPT))
    frame_key: object = namespace["frame_key"]
    assert callable(frame_key)
    assert frame_key(bits) == expected


@pytest.mark.parametrize("rows", [[], [(123, 0x11), (123, 0x21)]])
def test_failed_preparation_preserves_existing_data(tmp_path: Path, rows: list[tuple[int, int]]) -> None:
    art: Path = tmp_path / "index.json"
    art.write_text(json.dumps({"123": {"illustration": "/local-study/illustrations/123.webp"}}))
    output: Path = tmp_path / "frames"
    output.mkdir()
    (output / "index.json").write_text('{"existing":"effect"}')
    main: Path = tmp_path / "main.cdb"
    release: Path = tmp_path / "release.cdb"
    path: Path
    values: list[tuple[int, int]]
    connection: sqlite3.Connection
    for path, values in [(main, rows[:1]), (release, rows[1:])]:
        with sqlite3.connect(path) as connection:
            connection.execute("CREATE TABLE datas (id INTEGER, type INTEGER)")
            connection.executemany("INSERT INTO datas VALUES (?, ?)", values)
    before_art: bytes = art.read_bytes()
    before_output: bytes = (output / "index.json").read_bytes()
    result: subprocess.CompletedProcess[str] = subprocess.run(
        [sys.executable, str(SCRIPT), "--psd", str(tmp_path / "missing.psd"),
         "--main", str(main), "--release", str(release), "--output", str(output)],
        text=True, capture_output=True, check=False,
    )
    assert result.returncode != 0
    assert ("missing IDs: [123]" if not rows else "conflicting IDs: [123]") in result.stderr
    assert art.read_bytes() == before_art
    assert (output / "index.json").read_bytes() == before_output


@pytest.mark.parametrize(("bits", "key", "layer", "offset"), [
    (0x21, "effect", 108, (86, 205)),
    (0x4000021, "link", 102, (57, 175)),
])
def test_export_preserves_rim_and_clears_art_window(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], bits: int, key: str,
    layer: int, offset: tuple[int, int],
) -> None:
    (tmp_path / "index.json").write_text('{"123": {}}')
    main_db: Path = tmp_path / "main.cdb"
    release: Path = tmp_path / "release.cdb"
    path: Path
    connection: sqlite3.Connection
    for path in (main_db, release):
        with sqlite3.connect(path) as connection:
            connection.execute("CREATE TABLE datas (id INTEGER, type INTEGER)")
            connection.execute("INSERT INTO datas VALUES (?, ?)", (123, bits))
    psd: Path = tmp_path / "template.psd"
    psd.touch()
    output: Path = tmp_path / "frames"
    namespace: dict[str, object] = runpy.run_path(str(SCRIPT))
    main: object = namespace["main"]
    assert callable(main)

    def render(command: list[str], *, check: bool, **kwargs: object) -> subprocess.CompletedProcess[str]:
        if command[1] == "identify":
            records: str = "\n".join([
                "1|813x1185|+0+0|Normal Monster", "2|813x1185|+0+0|Effect Monster",
                "3|813x1185|+0+0|Synchro", "4|813x1185|+0+0|Ritual",
                "6|813x1185|+0+0|Fusion", "9|813x1185|+0+0|Spell",
                "10|813x1185|+0+0|Trap", "18|813x1185|+0+0|Xyz",
                "19|814x1185|-1+0|Link", "59|758x639|+28+518|pendulum Half",
                "108|642x642|+86+205|Art Border", "102|702x702|+57+175|Link Art Border",
            ])
            return subprocess.CompletedProcess(command, 0, stdout=records)
        image: Image.Image = Image.new("RGBA", (813, 1185), (20, 20, 20, 255))
        if command[1].endswith(f"[{layer}]"):
            image = Image.new("RGBA", (702, 702))
            image.putpixel((86 - offset[0], 205 - offset[1]), (255, 0, 0, 255))
        image.save(command[-1])
        return subprocess.CompletedProcess(command, 0)

    monkeypatch.setattr(subprocess, "run", render)
    monkeypatch.setattr(sys, "argv", [str(SCRIPT), "--psd", str(psd), "--main", str(main_db),
                                      "--release", str(release), "--output", str(output)])
    assert main() == 0
    image: Image.Image
    with Image.open(output / f"{key}.webp") as image:
        assert image.convert("RGBA").getpixel((86, 205)) == (255, 0, 0, 255)
        assert image.convert("RGBA").getpixel((400, 500))[3] == 0
    before: bytes = (output / f"{key}.webp").read_bytes()
    assert main() == 0
    captured: str = capsys.readouterr().out
    backup_line: list[str] = [line for line in captured.splitlines() if line.startswith("backup retained at ")]
    assert len(backup_line) == 1
    backup: Path = Path(backup_line[0].removeprefix("backup retained at "))
    assert (backup / f"{key}.webp").read_bytes() == before
    with Image.open(output / f"{key}.webp") as image:
        assert image.convert("RGBA").getpixel((86, 205)) == (255, 0, 0, 255)
    extra: Path = output / "unrelated.txt"
    extra.write_text("do not remove")
    with pytest.raises(ValueError, match="unknown output contents"):
        main()
    assert extra.read_text() == "do not remove"
    extra.unlink()
    original_rename: Callable[[Path, Path], Path] = Path.rename

    def fail_promotion(path: Path, target: Path) -> Path:
        if path.name == "frames" and path.parent.name.startswith("study-frames-"):
            raise OSError("synthetic promotion failure")
        return original_rename(path, target)

    monkeypatch.setattr(Path, "rename", fail_promotion)
    with pytest.raises(OSError, match="synthetic promotion failure"):
        main()
    assert (output / f"{key}.webp").read_bytes() == before
