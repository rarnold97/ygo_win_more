import hashlib
import json
import subprocess
import sys
from pathlib import Path

from PIL import Image


def test_calculator_scan_trims_empty_margins_and_preserves_printed_border(tmp_path: Path) -> None:
    script: Path = Path(__file__).resolve().parents[1] / "scripts" / "prepare_study_faces.py"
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
