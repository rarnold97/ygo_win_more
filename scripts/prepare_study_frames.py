import argparse
import hashlib
import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import quote

from PIL import Image


FAMILIES: dict[int, str] = {
    0x40: "fusion", 0x80: "ritual", 0x2000: "synchro",
    0x800000: "xyz", 0x4000000: "link",
}
LAYERS: dict[str, tuple[int, int, int]] = {
    "normal": (1, 0, 0), "effect": (2, 0, 0), "synchro": (3, 0, 0),
    "ritual": (4, 0, 0), "fusion": (6, 0, 0), "spell": (9, 0, 0),
    "trap": (10, 0, 0), "xyz": (18, 0, 0), "link": (19, -1, 0),
}


def frame_key(bits: int) -> str | None:
    kinds: list[int] = [flag for flag in (1, 2, 4) if bits & flag]
    if len(kinds) != 1:
        return None
    if kinds[0] in (2, 4):
        return "spell" if kinds[0] == 2 else "trap"
    families: list[str] = [name for flag, name in FAMILIES.items() if bits & flag]
    if len(families) > 1 or bits & 0x10 and bits & 0x20:
        return None
    base: str | None = families[0] if families else ("normal" if bits & 0x10 else "effect" if bits & 0x20 else None)
    if base is None or (base == "link" and bits & 0x1000000):
        return None
    return base + "-pendulum" if bits & 0x1000000 else base


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def output_snapshot(output: Path) -> tuple[int, int, str] | None:
    path: Path
    for path in (output, *output.parents):
        if path.is_symlink():
            raise ValueError(f"output path contains symlink: {path}")
    if not output.exists():
        return None
    if not output.is_dir():
        raise ValueError("output is not a directory")
    marker: Path = output / ".study-frames.json"
    if marker.is_symlink() or not marker.is_file():
        raise ValueError("output ownership marker missing")
    owned: object = json.loads(marker.read_text())
    if not isinstance(owned, dict) or not owned or any(
        not isinstance(name, str) or name != Path(name).name or
        not isinstance(value, str) or len(value) != 64
        for name, value in owned.items()
    ):
        raise ValueError("invalid output ownership marker")
    if {entry.name for entry in output.iterdir()} != set(owned) | {marker.name}:
        raise ValueError("unknown output contents")
    name: str
    expected: str
    for name, expected in owned.items():
        path = output / name
        if path.is_symlink() or not path.is_file() or digest(path) != expected:
            raise ValueError(f"modified or unsafe output: {path}")

    return (output.stat().st_dev, output.stat().st_ino, digest(marker))


def main() -> int:
    parser: argparse.ArgumentParser = argparse.ArgumentParser()
    parser.add_argument("--psd", type=Path, required=True)
    parser.add_argument("--main", type=Path, required=True)
    parser.add_argument("--release", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args: argparse.Namespace = parser.parse_args()
    art_index: Path = args.output.parent / "index.json"
    inputs: tuple[Path, ...] = (art_index, args.main, args.release)
    path: Path
    for path in inputs:
        if path.is_symlink() or not path.is_file():
            raise ValueError(f"input missing or symlink: {path}")
    snapshots: dict[Path, str] = {path: digest(path) for path in inputs}
    entries: object = json.loads(art_index.read_text())
    if not isinstance(entries, dict) or not entries or any(not isinstance(key, str) or not key.isdecimal() for key in entries):
        raise ValueError("invalid or empty art index")
    ids: list[int] = sorted(int(key) for key in entries)
    found: dict[int, set[int]] = {card_id: set() for card_id in ids}
    db: Path
    card_id: int
    row: tuple[object, ...]
    connection: sqlite3.Connection
    for db in (args.main, args.release):
        if not db.is_file() or any(Path(str(db) + suffix).exists() for suffix in ("-wal", "-shm", "-journal")):
            raise ValueError(f"database missing or has sidecar: {db}")
        uri: str = "file:" + quote(str(db.resolve())) + "?mode=ro&immutable=1"
        with sqlite3.connect(uri, uri=True) as connection:
            for card_id in ids:
                for row in connection.execute("SELECT type FROM datas WHERE id = ?", (card_id,)):
                    found[card_id].add(int(row[0]))
    missing: list[int] = [card_id for card_id in ids if not found[card_id]]
    conflicts: list[int] = [card_id for card_id in ids if len(found[card_id]) > 1]
    if missing or conflicts:
        raise ValueError(f"missing IDs: {missing}; conflicting IDs: {conflicts}")
    mapping: dict[str, str] = {}
    for card_id in ids:
        key: str | None = frame_key(next(iter(found[card_id])))
        if key is None:
            raise ValueError(f"unsupported card ID: {card_id}")
        mapping[str(card_id)] = key
    if args.psd.is_symlink() or not args.psd.is_file():
        raise ValueError(f"PSD missing or symlink: {args.psd}")
    snapshots[args.psd] = digest(args.psd)
    original_output: tuple[int, int, str] | None = output_snapshot(args.output)
    metadata: subprocess.CompletedProcess[str] = subprocess.run(
        ["magick", "identify", "-format", "%s|%wx%h|%X%Y|%[label]\\n", str(args.psd)],
        check=True, text=True, capture_output=True,
    )
    records: set[str] = set(metadata.stdout.splitlines())
    required: set[str] = {
        "1|813x1185|+0+0|Normal Monster", "2|813x1185|+0+0|Effect Monster",
        "3|813x1185|+0+0|Synchro", "4|813x1185|+0+0|Ritual",
        "6|813x1185|+0+0|Fusion", "9|813x1185|+0+0|Spell",
        "10|813x1185|+0+0|Trap", "18|813x1185|+0+0|Xyz",
        "19|814x1185|-1+0|Link", "59|758x639|+28+518|pendulum Half",
        "108|642x642|+86+205|Art Border", "102|702x702|+57+175|Link Art Border",
    }
    if not required <= records:
        raise ValueError("PSD DX layer layout or labels do not match")
    temporary: str = tempfile.mkdtemp(prefix="study-frames-")
    try:
        private: Path = Path(temporary)
        if private.stat().st_dev != args.output.parent.stat().st_dev:
            raise ValueError("private staging and output must share a filesystem")
        if "public" in private.resolve().parts:
            raise ValueError("private staging must be outside public")
        stage: Path = private / "frames"
        stage.mkdir()
        needed: set[str] = set(mapping.values())
        layer: int
        x: int
        y: int
        image: Image.Image
        overlay: Image.Image
        rim: Image.Image
        check: Image.Image
        for key in sorted(needed):
            base: str = key.removesuffix("-pendulum")
            layer, x, y = LAYERS[base]
            raw: Path = stage / "layer.png"
            subprocess.run(["magick", f"{args.psd}[{layer}]", "+repage", "-strip", str(raw)], check=True)
            with Image.open(raw) as image:
                canvas: Image.Image = Image.new("RGBA", (813, 1185))
                canvas.alpha_composite(image.convert("RGBA"), (x, y))
            if key.endswith("-pendulum"):
                subprocess.run(["magick", f"{args.psd}[59]", "+repage", "-strip", str(raw)], check=True)
                with Image.open(raw) as overlay:
                    canvas.alpha_composite(overlay.convert("RGBA"), (28, 518))
            canvas.paste((0, 0, 0, 0), (86, 205, 728, 847))
            rim_layer: int = 102 if base == "link" else 108
            rim_offset: tuple[int, int] = (57, 175) if base == "link" else (86, 205)
            subprocess.run(["magick", f"{args.psd}[{rim_layer}]", "+repage", "-strip", str(raw)], check=True)
            with Image.open(raw) as rim:
                canvas.alpha_composite(rim.convert("RGBA"), rim_offset)
            canvas.save(stage / f"{key}.webp", "WEBP", lossless=True, exact=True)
            with Image.open(stage / f"{key}.webp") as check:
                if check.size != (813, 1185) or check.convert("RGBA").getchannel("A").crop((110, 230, 704, 822)).getextrema() != (0, 0):
                    raise ValueError(f"invalid frame: {key}")
        raw.unlink()
        (stage / "index.json").write_text(json.dumps(mapping, indent=2) + "\n")
        hashes: dict[str, str] = {path.name: digest(path) for path in stage.iterdir()}
        (stage / ".study-frames.json").write_text(json.dumps(hashes, sort_keys=True) + "\n")
        if any(digest(path) != expected for path, expected in snapshots.items()):
            raise ValueError("input changed during preparation")
        for db in (args.main, args.release):
            if any(Path(str(db) + suffix).exists() for suffix in ("-wal", "-shm", "-journal")):
                raise ValueError(f"database acquired sidecar: {db}")
        backup: Path = private / "backup"
        if output_snapshot(args.output) != original_output:
            raise ValueError("output changed during preparation")
        had_output: bool = original_output is not None
        if had_output:
            args.output.rename(backup)
        try:
            stage.rename(args.output)
        except OSError:
            if had_output:
                backup.rename(args.output)
            raise
    except Exception:
        print(f"private staging retained at {temporary}", file=sys.stderr)
        raise
    if had_output:
        print(f"backup retained at {backup}")
    else:
        shutil.rmtree(temporary)
    print(f"prepared {len(mapping)} IDs; frames: {', '.join(sorted(needed))}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError, sqlite3.Error, subprocess.CalledProcessError) as error:
        print(error, file=sys.stderr)
        raise SystemExit(1)
