import fcntl
import hashlib
import os
import subprocess
import importlib.machinery
import importlib.util
import json
import sqlite3
import sys
import types
from collections.abc import Callable
from pathlib import Path
from types import ModuleType

import pytest
from PIL import Image

SCRIPT: Path = Path(__file__).resolve().parents[1] / "scripts" / "prepare_study_faces.py"


@pytest.fixture
def setup_export(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[ModuleType, Path, Path, Path]:
    spec: importlib.machinery.ModuleSpec | None = importlib.util.spec_from_file_location("study_faces_test", SCRIPT)
    assert spec is not None and spec.loader is not None
    module: ModuleType = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    art: Path = tmp_path / "art"
    (art / "illustrations").mkdir(parents=True)
    Image.new("RGB", (4, 4), "red").save(art / "illustrations" / "42.png")
    (art / "index.json").write_text(json.dumps({"42": {"illustration": "/local-study/illustrations/42.png"}}))
    db: Path = tmp_path / "db"
    db.mkdir()
    name: str
    conn: sqlite3.Connection
    for name in ("cards.cdb", "release-betb.cdb"):
        with sqlite3.connect(db / name) as conn:
            conn.execute("CREATE TABLE datas (id INTEGER, type INTEGER, level INTEGER, race INTEGER, attribute INTEGER, atk INTEGER, def INTEGER)")
            conn.execute("CREATE TABLE texts (id INTEGER, name TEXT, desc TEXT)")
            if name == "cards.cdb":
                conn.execute("INSERT INTO datas VALUES (42, 33, 4, 1, 1, 100, 0)")
                conn.execute("INSERT INTO texts VALUES (42, 'Example', 'Full text')")
    template: Path = tmp_path / "template.psd"
    template.write_bytes(b"fixture")
    fonts: Path = tmp_path / "fonts"
    fonts.mkdir()
    (fonts / "test.ttf").write_bytes(b"font")
    output: Path = tmp_path / "faces"
    fake: ModuleType = types.ModuleType("study_face_layout")
    fake.DX_LAYERS = {"any": 1}
    def render_face(fields: dict[str, int | str], image: Image.Image, layers: dict[str, Image.Image], font_path: Path) -> Image.Image:
        assert fields["name"] == "Example" and fields["desc"] == "Full text"
        assert image.getpixel((0, 0))[:3] == (255, 0, 0)
        return Image.new("RGB", (813, 1185), "blue")
    fake.render_face = render_face
    monkeypatch.setitem(sys.modules, "study_face_layout", fake)
    monkeypatch.setattr(module, "extract_dx_layers", lambda template, requested: {"any": Image.new("RGBA", (813, 1185))})
    monkeypatch.setattr(sys, "argv", [str(SCRIPT), "--art-root", str(art), "--db-root", str(db), "--template", str(template), "--fonts", str(fonts), "--output", str(output)])
    return module, art, db, output


@pytest.mark.parametrize("alteration", ["shift", "label"])
def test_dx_rejects_shifted_or_mislabeled_scene(setup_export: tuple[ModuleType, Path, Path, Path], monkeypatch: pytest.MonkeyPatch, alteration: str) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    spec: importlib.machinery.ModuleSpec | None = importlib.util.spec_from_file_location("dx_test", SCRIPT)
    assert spec is not None and spec.loader is not None
    real_module: ModuleType = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(real_module)
    expected: str = "1|2x2|+1|+2|Layer\n"
    changed: str = expected.replace("+1", "+2") if alteration == "shift" else expected.replace("Layer", "Wrong")
    monkeypatch.setattr(real_module, "DX_SCENE_DIGEST", hashlib.sha256(expected.encode()).hexdigest())
    def run(command: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
        return subprocess.CompletedProcess(command, 0, stdout=changed)
    monkeypatch.setattr(real_module.subprocess, "run", run)
    with pytest.raises(ValueError, match="scene"):
        real_module.extract_dx_layers(art / "unused.psd", {"foo": 1})


def test_help_describes_exclusive_lock_contract(setup_export: tuple[ModuleType, Path, Path, Path], monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    monkeypatch.setattr(sys, "argv", [str(SCRIPT), "--help"])
    with pytest.raises(SystemExit) as error:
        module.main()
    assert error.value.code == 0
    text: str = capsys.readouterr().out
    assert "--exclusive-output" not in text and "exclusively owned" in text and "flock" in text


def test_original_five_options_export(setup_export: tuple[ModuleType, Path, Path, Path]) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    assert module.main() == 0
    assert (output / "index.json").is_file()


def test_rejects_concurrent_producer(setup_export: tuple[ModuleType, Path, Path, Path]) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    fd: int = os.open(output.parent, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        with pytest.raises(BlockingIOError):
            module.main()
    finally:
        os.close(fd)
    assert not output.exists()


def test_output_alias_to_input_is_refused(setup_export: tuple[ModuleType, Path, Path, Path], monkeypatch: pytest.MonkeyPatch) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    monkeypatch.setattr(sys, "argv", [*sys.argv[:-1], str(db)])
    with pytest.raises(ValueError):
        module.main()
    assert (db / "cards.cdb").is_file()


@pytest.mark.parametrize("state", ["absent", "existing"])
@pytest.mark.parametrize("corrupt", ["webp", "index", "index_whitespace", "extra"])
def test_silent_staged_corruption_is_refused(setup_export: tuple[ModuleType, Path, Path, Path], monkeypatch: pytest.MonkeyPatch, state: str, corrupt: str) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    if state == "existing":
        assert module.main() == 0
    before: dict[str, bytes] | None = {p.name: p.read_bytes() for p in output.iterdir()} if output.exists() else None
    original_bytes: Callable[[Path, bytes], int] = Path.write_bytes
    original_text: Callable[..., int] = Path.write_text
    def write_bytes(path: Path, data: bytes) -> int:
        if path.parent.name.startswith("study-faces-") and path.suffix == ".webp" and corrupt == "webp":
            return original_bytes(path, b"bad data")
        return original_bytes(path, data)
    def write_text(path: Path, data: str, *args: object, **kwargs: object) -> int:
        if path.parent.name.startswith("study-faces-") and path.name == "index.json":
            if corrupt == "index":
                return original_text(path, "{}")
            if corrupt == "index_whitespace":
                return original_text(path, data + " ")
            if corrupt == "extra":
                original_bytes(path.parent / "unexpected", b"unexpected")
        return original_text(path, data, *args, **kwargs)
    monkeypatch.setattr(Path, "write_bytes", write_bytes)
    monkeypatch.setattr(Path, "write_text", write_text)
    with pytest.raises((ValueError, OSError)):
        module.main()
    assert ({p.name: p.read_bytes() for p in output.iterdir()} if output.exists() else None) == before


def test_export_digest_and_repeat(setup_export: tuple[ModuleType, Path, Path, Path]) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    assert module.main() == 0
    index: dict[str, str] = json.loads((output / "index.json").read_text())
    face: Path = output / index["42"].rsplit("/", 1)[1]
    data: bytes = face.read_bytes()
    assert index == {"42": f"/local-study/faces/42.{hashlib.sha256(data).hexdigest()[:16]}.webp"}
    assert module.main() == 0
    assert face.read_bytes() == data


@pytest.mark.parametrize("case", ["missing", "conflict", "traversal", "symlink", "foreign"])
def test_refuses_invalid_inputs_without_modifying_output(setup_export: tuple[ModuleType, Path, Path, Path], case: str) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    assert module.main() == 0
    before: dict[str, bytes] = {p.name: p.read_bytes() for p in output.iterdir()}
    conn: sqlite3.Connection
    if case == "missing":
        with sqlite3.connect(db / "cards.cdb") as conn:
            conn.execute("DELETE FROM texts")
    elif case == "conflict":
        with sqlite3.connect(db / "release-betb.cdb") as conn:
            conn.execute("INSERT INTO datas VALUES (42, 33, 4, 1, 1, 200, 0)")
            conn.execute("INSERT INTO texts VALUES (42, 'Example', 'Full text')")
    elif case == "traversal":
        (art / "index.json").write_text(json.dumps({"42": {"illustration": "/local-study/illustrations/../42.png"}}))
    elif case == "symlink":
        (art / "illustrations" / "42.png").unlink()
        (art / "illustrations" / "42.png").symlink_to(art / "index.json")
    else:
        (output / "foreign").write_text("preserve")
        before["foreign"] = b"preserve"
    with pytest.raises((ValueError, OSError)):
        module.main()
    assert {p.name: p.read_bytes() for p in output.iterdir()} == before


def test_allows_dedicated_faces_directory(setup_export: tuple[ModuleType, Path, Path, Path], monkeypatch: pytest.MonkeyPatch) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    monkeypatch.setattr(sys, "argv", [*sys.argv[:-1], str(art / "faces")])
    assert module.main() == 0
    assert (art / "faces" / "index.json").is_file()


@pytest.mark.parametrize("target", ["font", "sidecar"])
def test_input_drift_refused(setup_export: tuple[ModuleType, Path, Path, Path], monkeypatch: pytest.MonkeyPatch, target: str) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    fake: ModuleType = sys.modules["study_face_layout"]
    original: Callable[[dict[str, int | str], Image.Image, dict[str, Image.Image], Path], Image.Image] = fake.render_face
    def render(fields: dict[str, int | str], image: Image.Image, layers: dict[str, Image.Image], fonts: Path) -> Image.Image:
        if target == "font":
            (fonts / "test.ttf").write_bytes(b"changed")
        else:
            (db / "cards.cdb-wal").write_bytes(b"sidecar")
        return original(fields, image, layers, fonts)
    monkeypatch.setattr(fake, "render_face", render)
    with pytest.raises(ValueError):
        module.main()
    assert not output.exists()


def test_concurrent_index_change_is_not_overwritten(setup_export: tuple[ModuleType, Path, Path, Path], monkeypatch: pytest.MonkeyPatch) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    assert module.main() == 0
    fake: ModuleType = sys.modules["study_face_layout"]
    def render(fields: dict[str, int | str], image: Image.Image, layers: dict[str, Image.Image], fonts: Path) -> Image.Image:
        return Image.new("RGB", (813, 1185), "green")
    monkeypatch.setattr(fake, "render_face", render)
    original_link: Callable[[Path, Path], None] = module.os.link
    def link(source: Path, target: Path) -> None:
        original_link(source, target)
        (output / "index.json").write_text("external change")
    monkeypatch.setattr(module.os, "link", link)
    with pytest.raises(ValueError):
        module.main()
    assert (output / "index.json").read_text() == "external change"
    # Unknown index contents cannot establish that the new face is unreferenced.
    assert len(list(output.glob("*.webp"))) == 2


@pytest.mark.parametrize("state", ["absent", "empty", "existing"])
def test_interrupt_before_publication_preserves_destination(setup_export: tuple[ModuleType, Path, Path, Path], monkeypatch: pytest.MonkeyPatch, state: str) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    if state == "empty":
        output.mkdir()
    elif state == "existing":
        assert module.main() == 0
        fake: ModuleType = sys.modules["study_face_layout"]
        def render(fields: dict[str, int | str], image: Image.Image, layers: dict[str, Image.Image], fonts: Path) -> Image.Image:
            return Image.new("RGB", (813, 1185), "green")
        monkeypatch.setattr(fake, "render_face", render)
    before: dict[str, bytes] | None = {p.name: p.read_bytes() for p in output.iterdir()} if output.exists() else None
    def interrupt(source: Path, target: Path) -> None:
        raise KeyboardInterrupt()
    monkeypatch.setattr(module.os, "replace", interrupt)
    monkeypatch.setattr(module.os, "rename", interrupt)
    with pytest.raises(KeyboardInterrupt):
        module.main()
    assert ({p.name: p.read_bytes() for p in output.iterdir()} if output.exists() else None) == before


def test_interrupt_immediately_after_link_rolls_back(setup_export: tuple[ModuleType, Path, Path, Path], monkeypatch: pytest.MonkeyPatch) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    assert module.main() == 0
    before: dict[str, bytes] = {p.name: p.read_bytes() for p in output.iterdir()}
    fake: ModuleType = sys.modules["study_face_layout"]
    def render(fields: dict[str, int | str], image: Image.Image, layers: dict[str, Image.Image], fonts: Path) -> Image.Image:
        return Image.new("RGB", (813, 1185), "green")
    monkeypatch.setattr(fake, "render_face", render)
    link: Callable[[Path, Path], None] = module.os.link
    def link_then_interrupt(source: Path, target: Path) -> None:
        link(source, target)
        raise KeyboardInterrupt()
    monkeypatch.setattr(module.os, "link", link_then_interrupt)
    with pytest.raises(KeyboardInterrupt):
        module.main()
    assert {p.name: p.read_bytes() for p in output.iterdir()} == before


@pytest.mark.parametrize("state", ["absent", "empty"])
def test_interrupt_after_first_directory_switch_keeps_complete_output(setup_export: tuple[ModuleType, Path, Path, Path], monkeypatch: pytest.MonkeyPatch, state: str) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    if state == "empty":
        output.mkdir()
    rename: Callable[[Path, Path], None] = module.os.rename
    def rename_then_interrupt(source: Path, target: Path) -> None:
        rename(source, target)
        raise KeyboardInterrupt()
    monkeypatch.setattr(module.os, "rename", rename_then_interrupt)
    with pytest.raises(KeyboardInterrupt):
        module.main()
    index: dict[str, str] = json.loads((output / "index.json").read_text())
    assert (output / index["42"].rsplit("/", 1)[1]).is_file()


def test_interrupt_after_index_switch_keeps_referenced_face(setup_export: tuple[ModuleType, Path, Path, Path], monkeypatch: pytest.MonkeyPatch) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    assert module.main() == 0
    fake: ModuleType = sys.modules["study_face_layout"]
    def render(fields: dict[str, int | str], image: Image.Image, layers: dict[str, Image.Image], fonts: Path) -> Image.Image:
        return Image.new("RGB", (813, 1185), "green")
    monkeypatch.setattr(fake, "render_face", render)
    replace: Callable[[Path, Path], None] = module.os.replace
    def switch_then_interrupt(source: Path, target: Path) -> None:
        replace(source, target)
        raise KeyboardInterrupt()
    monkeypatch.setattr(module.os, "replace", switch_then_interrupt)
    with pytest.raises(KeyboardInterrupt):
        module.main()
    index: dict[str, str] = json.loads((output / "index.json").read_text())
    assert (output / index["42"].rsplit("/", 1)[1]).is_file()


def test_write_failure_preserves_previous_output(setup_export: tuple[ModuleType, Path, Path, Path], monkeypatch: pytest.MonkeyPatch) -> None:
    module: ModuleType
    art: Path
    db: Path
    output: Path
    module, art, db, output = setup_export
    assert module.main() == 0
    before: dict[str, bytes] = {p.name: p.read_bytes() for p in output.iterdir()}
    fake: ModuleType = sys.modules["study_face_layout"]
    def changed_face(fields: dict[str, int | str], image: Image.Image, layers: dict[str, Image.Image], fonts: Path) -> Image.Image:
        return Image.new("RGB", (813, 1185), "green")
    monkeypatch.setattr(fake, "render_face", changed_face)
    def fail_replace(source: Path, target: Path) -> None:
        raise OSError("injected failure")
    monkeypatch.setattr(module.os, "replace", fail_replace)
    with pytest.raises(OSError, match="injected failure"):
        module.main()
    assert {p.name: p.read_bytes() for p in output.iterdir()} == before
