import hashlib
import json
import subprocess
import sys
from pathlib import Path

import pytest
from PIL import Image, ImageFont

from yugioh_tools.models import Finding

REPO: Path = Path(__file__).resolve().parents[1]


def test_calculator_scan_trims_empty_margins_and_preserves_printed_border(tmp_path: Path) -> None:
    script: Path = REPO / "scripts" / "prepare_study_faces.py"
    scans: Path = tmp_path / "scans"
    scans.mkdir()
    image: Image.Image = Image.new("RGB", (140, 185), "white")
    image.paste((8, 10, 12), (15, 12, 125, 172))
    image.paste((128, 53, 37), (20, 17, 120, 167))
    image.save(scans / "42.png")
    output: Path = tmp_path / "faces"
    manifest: Path = tmp_path / "rendered.json"
    job: Path = tmp_path / "job.json"
    job.write_text(json.dumps({
        "cards": [{"id": 42}],
        "faceRoots": [str(scans)],
        "artRoots": [],
        "cache": str(tmp_path / "cache"),
        "output": str(output),
        "manifest": str(manifest),
    }))
    command: list[str] = [sys.executable, str(script), "--calculator-job", str(job)]
    subprocess.run(command, check=True, capture_output=True)
    filename: str = json.loads(manifest.read_text())["faces"]["42"]
    assert hashlib.sha256((output / filename).read_bytes()).hexdigest()[:16] in filename
    with Image.open(output / filename) as face:
        assert face.size == (110, 160)
        assert max(face.getpixel((0, 0))) < 25
        assert face.getpixel((25, 25))[0] > 100
    subprocess.run(command, check=True, capture_output=True)
    assert json.loads(manifest.read_text())["cached"] == 1


@pytest.mark.parametrize("fields,broken_scan", [
    ({"type": 33, "level": 4, "desc": "An effect."}, True),
    ({"type": 0x1000021, "level": 0x03030004, "desc": "Pendulum Scale = 3\r\n------\r\n[ Monster Effect ]\r\nAn effect."}, False),
], ids=["invalid-scan-falls-back-to-local-art", "pendulum-without-effect-marker-renders"])
def test_calculator_renders_from_omega_when_full_face_unavailable(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, fields: dict[str, int | str], broken_scan: bool
) -> None:
    from yugioh_tools import omega

    monkeypatch.syspath_prepend(str(REPO / "scripts"))
    import prepare_study_faces as preparation
    from study_face_layout import DX_LAYERS

    scans: Path = tmp_path / "scans"
    scans.mkdir()
    if broken_scan:
        (scans / "42.png").write_bytes(b"invalid PNG")
    bundle_root: Path = tmp_path / "bundles"
    bundle_root.mkdir()
    template: Path = tmp_path / "template.psd"
    template.touch()
    fonts: Path = tmp_path / "fonts"
    fonts.mkdir()
    font_data: bytes = ImageFont.load_default(size=20).path.getvalue()
    for name in (
        "Yu-Gi-Oh! Matrix Regular Small Caps 1.ttf", "Yu-Gi-Oh! ITC Stone Serif Small Caps Bold.ttf",
        "Stone Serif Regular.ttf", "Matrix Book.ttf", "arial.ttf",
    ):
        (fonts / name).write_bytes(font_data)

    def extract_from_fixture(bundle: Path, ids: set[int], destination: Path) -> list[Finding]:
        assert bundle == bundle_root
        destination.mkdir(parents=True)
        for cid in ids:
            Image.new("RGB", (8, 8), "blue").save(destination / f"{cid}.jpg")
        return []

    monkeypatch.setattr(omega, "export_art", extract_from_fixture)
    monkeypatch.setattr(preparation, "extract_dx_layers", lambda template, requested: {
        key: Image.new("RGBA", (813, 1185)) for key in DX_LAYERS
    })
    monkeypatch.setattr(preparation, "calculator_layers", {})
    output: Path = tmp_path / "faces"
    manifest: Path = tmp_path / "rendered.json"
    job: Path = tmp_path / "job.json"
    job.write_text(json.dumps({
        "cards": [{"id": 42, "name": "Example", "race": 1, "attribute": 1, "atk": 100, "def": 200, **fields}],
        "faceRoots": [str(scans)],
        "artRoots": [],
        "cache": str(tmp_path / "cache"),
        "bundles": str(bundle_root),
        "template": str(template),
        "fonts": str(fonts),
        "output": str(output),
        "manifest": str(manifest),
    }))
    assert preparation.produce_calculator(job) == 0
    filename: str = json.loads(manifest.read_text())["faces"]["42"]
    with Image.open(output / filename) as face:
        assert face.size == (406, 592)
        red: int
        green: int
        blue: int
        red, green, blue = face.getpixel((200, 200))
        assert blue > 220 and red < 30 and green < 30
