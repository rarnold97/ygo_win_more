import argparse
import fcntl
import hashlib
import inspect
import io
import json
import multiprocessing
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any
from urllib.parse import quote

from PIL import Image, ImageChops, ImageOps
from PIL import __version__ as pillow_version

DX_SCENE_DIGEST: str = "a43fb07d08da01e55e167e099b3761375d07454d435f1122b084a551959f06b5"


def extract_dx_layers(template: Path, requested: dict[str, int]) -> dict[str, Image.Image]:
    """Extract selected PSD scenes on their original 813×1185 canvas."""
    result: subprocess.CompletedProcess[str] = subprocess.run(
        ["magick", "identify", "-format", "%s|%wx%h|%X|%Y|%[label]\\n", str(template)],
        check=True, capture_output=True, text=True,
    )
    metadata: dict[int, tuple[int, int, int, int, str]] = {}
    line: str
    for line in result.stdout.splitlines():
        match: re.Match[str] | None = re.fullmatch(
            r"(\d+)\|(\d+)x(\d+)\|([+-]\d+)\|([+-]\d+)\|(.*)", line
        )
        if not match or int(match[1]) in metadata:
            raise ValueError("invalid DX scene inventory")
        metadata[int(match[1])] = (
            int(match[2]), int(match[3]), int(match[4]), int(match[5]), match[6]
        )
    canonical: str = "".join(
        f"{index}|{width}x{height}|{x:+d}|{y:+d}|{label}\n"
        for index, (width, height, x, y, label) in sorted(metadata.items()) if index != 0
    )
    if hashlib.sha256(canonical.encode("utf-8")).hexdigest() != DX_SCENE_DIGEST:
        raise ValueError("DX scene inventory mismatch")
    layers: dict[str, Image.Image] = {}
    name: str
    index: int
    width: int
    height: int
    x: int
    y: int
    label: str
    expected_labels: dict[int, str] = {113: "TRAP", 114: "SPELL", 288: "Continuous", 289: "Quick-Play", 290: "Equip", 291: "Field", 292: "Ritual", 293: "Counter", 294: "Trap Card w/ Icon", 295: "Trap Card", 296: "Spell Card w/ Icon copy", 297: "Spell Card"}
    indices: list[int] = sorted(set(requested.values()))
    for index in indices:
        if index == 0 or index not in metadata:
            raise ValueError(f"missing DX layer {index}")
        label = metadata[index][4]
        if index in expected_labels and label != expected_labels[index]:
            raise ValueError(f"unexpected DX layer {index}: {label!r}")
    temporary: str
    with tempfile.TemporaryDirectory(prefix="dx-scenes-") as temporary:
        directory: Path = Path(temporary)
        selection: str = ",".join(map(str, indices))
        subprocess.run(
            ["magick", f"{template}[{selection}]", "+repage", "-scene", "0", str(directory / "scene-%03d.png")],
            check=True, capture_output=True,
        )
        files: dict[int, Path] = {index: directory / f"scene-{offset:03d}.png" for offset, index in enumerate(indices)}
        for name, index in requested.items():
            width, height, x, y, label = metadata[index]
            source: Image.Image
            with Image.open(files[index]) as source:
                layer: Image.Image = source.convert("RGBA")
            if layer.size != (width, height):
                raise ValueError(f"unexpected size for DX layer {index}")
            canvas: Image.Image = Image.new("RGBA", (813, 1185))
            canvas.alpha_composite(layer, (x, y))
            layers[name] = canvas
    return layers


def snapshot_output(output: Path) -> dict[str, str] | None:
    path: Path
    for path in (output, *output.parents):
        if path.is_symlink():
            raise ValueError(f"symlink output path: {path}")
    if not output.exists():
        return None
    if not output.is_dir():
        raise ValueError(f"not an output directory: {output}")
    result: dict[str, str] = {}
    for path in output.iterdir():
        if path.is_symlink() or not path.is_file():
            raise ValueError(f"unsafe output entry: {path}")
        if path.name != "index.json" and not re.fullmatch(r"[1-9][0-9]*\.[0-9a-f]{16}\.webp", path.name):
            raise ValueError(f"foreign output entry: {path}")
        data: bytes = path.read_bytes()
        digest: str = hashlib.sha256(data).hexdigest()
        if path.name != "index.json" and digest[:16] != path.name.split(".")[1]:
            raise ValueError(f"modified output: {path}")
        result[path.name] = digest
    if "index.json" not in result and result:
        raise ValueError("output index missing")
    if "index.json" in result:
        index: object = json.loads((output / "index.json").read_text())
        if not isinstance(index, dict):
            raise ValueError("invalid output index")
        key: object
        value: object
        for key, value in index.items():
            if not isinstance(key, str) or not re.fullmatch(r"[1-9][0-9]*", key) or not isinstance(value, str):
                raise ValueError("invalid output index entry")
            if not re.fullmatch(r"/local-study/faces/" + re.escape(key) + r"\.[0-9a-f]{16}\.webp", value) or value.rsplit("/", 1)[1] not in result:
                raise ValueError(f"invalid output reference: {key}")
    return result


# The calculator uses an isolated package staging directory and a shared
# content-addressed render cache. The ordinary study export still uses its lock.
calculator_layers: dict[str, Image.Image] = {}
calculator_fonts: Path | None = None
CalculatorFaceTask = tuple[dict[str, int | str], Path, bool, str, Path, Path]


def render_calculator_item(task: CalculatorFaceTask) -> tuple[int, str | None, str | None, bool]:
    from study_face_layout import render_face

    fields: dict[str, int | str]
    path: Path
    scan: bool
    fingerprint: str
    cache: Path
    output: Path
    fields, path, scan, fingerprint, cache, output = task
    card_id: int = int(fields["id"])
    cached: bool = False
    temporary: str
    try:
        original: bytes = path.read_bytes()
        key: str = hashlib.sha256(fingerprint.encode() + original).hexdigest()
        saved: Path = cache / f"{key}.webp"
        if saved.is_file():
            data: bytes = saved.read_bytes()
            cached = True
        else:
            source: Image.Image
            with Image.open(io.BytesIO(original)) as source:
                image: Image.Image = ImageOps.exif_transpose(source).convert("RGBA")
            if scan:
                white: Image.Image = Image.new("RGBA", image.size, "white")
                white.alpha_composite(image)
                image = white.convert("RGB")
                empty: Image.Image = ImageChops.difference(image, Image.new("RGB", image.size, "white")).convert("L")
                box: tuple[int, int, int, int] | None = empty.point(lambda value: 255 if value > 15 else 0).getbbox()
                if box and all(value <= limit * 0.15 for value, limit in zip(
                    (box[0], box[1], image.width - box[2], image.height - box[3]),
                    (image.width, image.height, image.width, image.height),
                )):
                    image = image.crop(box)
                if not box or not 0.65 <= image.width / image.height <= 0.72:
                    raise ValueError("full face must use card portrait proportions")
            else:
                if calculator_fonts is None:
                    raise ValueError("card renderer needs the DX font pack")
                image = render_face(fields, image.convert("RGB"), calculator_layers, calculator_fonts)
            image.thumbnail((406, 592), Image.Resampling.LANCZOS)
            buffer: io.BytesIO = io.BytesIO()
            image.save(buffer, format="WEBP", quality=86, method=2)
            data = buffer.getvalue()
            file: Any
            with tempfile.NamedTemporaryFile(dir=cache, delete=False) as file:
                file.write(data)
                temporary = file.name
            os.replace(temporary, saved)
        digest: str = hashlib.sha256(data).hexdigest()
        filename: str = f"{card_id}.{digest[:16]}.webp"
        (output / filename).write_bytes(data)
        return card_id, filename, None, cached
    except (OSError, ValueError, KeyError) as error:
        return card_id, None, str(error), cached


def run_calculator_batch(
    tasks: list[CalculatorFaceTask], guide_ids: set[int], faces: dict[int, str], failures: dict[int, str]
) -> int:
    if not tasks:
        return 0
    source: str = "scans" if tasks[0][2] else "faces"
    print(f"Preparing {len(tasks)} calculator {source}.", flush=True)
    cached_count: int = 0
    cid: int
    filename: str | None
    error: str | None
    cached: bool
    with multiprocessing.get_context("fork").Pool(min(8, len(tasks), os.cpu_count() or 1)) as pool:
        for cid, filename, error, cached in pool.imap_unordered(render_calculator_item, tasks, chunksize=4):
            if filename:
                faces[cid] = filename
                failures.pop(cid, None)
                cached_count += int(cached)
            elif error:
                failures[cid] = error
                if cid in guide_ids:
                    print(f"Guide {source[:-1]} {cid}: {error}", flush=True)
    return cached_count


def produce_calculator(job_path: Path) -> int:
    from study_face_layout import DX_LAYERS

    from yugioh_tools.omega import export_art

    job: dict[str, Any] = json.loads(job_path.read_text(encoding="utf-8"))
    cache: Path = Path(job["cache"])
    output: Path = Path(job["output"])
    cache.mkdir(parents=True, exist_ok=True)
    output.mkdir(parents=True, exist_ok=True)
    faces: dict[int, str] = {}
    failures: dict[int, str] = {}
    sources: list[dict[int, Path]] = []
    root_key: str
    pattern: re.Pattern[str]
    for root_key, pattern in (
        ("faceRoots", re.compile(r"([1-9][0-9]*)(?:\.[0-9a-f]{16})?\.(?:webp|png|jpg|jpeg)", re.IGNORECASE)),
        ("artRoots", re.compile(r"([1-9][0-9]*)\.(?:webp|png|jpg|jpeg)", re.IGNORECASE)),
    ):
        paths: dict[int, Path] = {}
        directory: str
        for directory in job[root_key]:
            path: Path
            for path in sorted(Path(directory).glob("*")):
                match: re.Match[str] | None = pattern.fullmatch(path.name)
                if match and path.is_file():
                    paths.setdefault(int(match[1]), path)
        sources.append(paths)
    scans: dict[int, Path]
    illustrations: dict[int, Path]
    scans, illustrations = sources
    rows: dict[int, dict[str, int | str]] = {row["id"]: row for row in job["cards"]}
    guide_ids: set[int] = set(job.get("guideIds", []))
    shared_hash: str = hashlib.sha256((inspect.getsource(render_calculator_item) + pillow_version).encode()).hexdigest()
    tasks: list[CalculatorFaceTask] = [
        (row, scans[cid], True, shared_hash, cache, output) for cid, row in rows.items() if cid in scans
    ]
    cached_count: int = run_calculator_batch(tasks, guide_ids, faces, failures)

    # Only a usable scan prevents extraction, so a bad scan cannot hide local art.
    needed: set[int] = {cid for cid, row in rows.items() if "type" in row and cid not in illustrations and cid not in faces}
    if needed and job.get("bundles") and Path(job["bundles"]).is_dir():
        bundle_root: Path = Path(job["bundles"])
        bundle_key: str = hashlib.sha256(repr([
            (str(bundle), bundle.stat().st_size, bundle.stat().st_mtime_ns)
            for bundle in sorted(bundle_root.glob("arts*/**/__data"))
        ]).encode()).hexdigest()[:16]
        art_cache: Path = cache / "illustrations" / bundle_key
        print(f"Checking Omega illustrations for {len(needed)} cards.", flush=True)
        missing: set[int] = {int(finding.record_id) for finding in export_art(bundle_root, needed, art_cache)}
        illustrations.update({cid: art_cache / f"{cid}.jpg" for cid in needed - missing})

    template: Path | None = Path(job["template"]) if job.get("template") else None
    global calculator_layers, calculator_fonts
    calculator_fonts = Path(job["fonts"]) if job.get("fonts") else None
    render_hash: str = ""
    if template and template.is_file() and calculator_fonts and calculator_fonts.is_dir():
        inputs: list[Path] = [
            Path(__file__).with_name("study_face_layout.py"), Path(__file__).with_name("prepare_study_frames.py"),
            template, *sorted(calculator_fonts.glob("*")),
        ]
        render_hash = hashlib.sha256("".join(
            hashlib.sha256(path.read_bytes()).hexdigest() for path in inputs if path.is_file()
        ).encode()).hexdigest()

    tasks = []
    cid: int
    row: dict[str, int | str]
    for cid, row in rows.items():
        if cid in faces:
            continue
        if cid not in illustrations or "type" not in row:
            failures.setdefault(cid, "no local full face or renderable illustration")
            continue
        if not render_hash:
            failures[cid] = "DX template or fonts unavailable"
            continue
        fields: dict[str, int | str] = {key: row[key] for key in ("id", "type", "atk", "def", "race", "attribute", "name", "level", "desc")}
        desc: str = str(fields["desc"] or "")
        desc = re.sub(r"^Pendulum Scale = [0-9]+\s*", "", desc).replace("\t", " ").replace("[b]", "").replace("[/b]", "")
        if int(fields["type"]) & 0x1000000:
            # MDPro3 leaves the Pendulum effect label out when that box is empty.
            desc = re.sub(r"^-{3,}\s*(?=\[ (?:Monster Effect|Flavor Text) \])", "[ Pendulum Effect ]\n", desc)
        fields["desc"] = desc
        fingerprint: str = shared_hash + render_hash + json.dumps(fields, sort_keys=True)
        tasks.append((fields, illustrations[cid], False, fingerprint, cache, output))
    if tasks and template:
        calculator_layers = extract_dx_layers(template, DX_LAYERS)
        cached_count += run_calculator_batch(tasks, guide_ids, faces, failures)

    Path(job["manifest"]).write_text(json.dumps({"faces": faces, "failures": failures, "cached": cached_count}), encoding="utf-8")
    print(f"Prepared {len(faces)} full faces ({cached_count} cached); {len(failures)} unavailable.", flush=True)
    return 0


def main() -> int:
    if sys.argv[1:2] == ["--calculator-job"]:
        if len(sys.argv) != 3:
            raise ValueError("--calculator-job requires a job manifest path")
        return produce_calculator(Path(sys.argv[2]))
    parser: argparse.ArgumentParser = argparse.ArgumentParser(
        description="Publish only to an exclusively owned destination. All writers must cooperate by locking the output parent directory with flock."
    )

    option: str
    for option in ("art-root", "db-root", "template", "fonts", "output"):
        parser.add_argument("--" + option, type=Path, required=True)
    args: argparse.Namespace = parser.parse_args()
    parent: Path = args.output.absolute().parent
    if any(path.is_symlink() for path in (parent, *parent.parents)):
        raise ValueError("unsafe output parent")
    directory_fd: int = os.open(parent, os.O_RDONLY)
    try:
        fcntl.flock(directory_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return produce(args, directory_fd)
    finally:
        os.close(directory_fd)


def produce(args: argparse.Namespace, directory_fd: int) -> int:

    parent_stat: os.stat_result = args.output.absolute().parent.stat()
    lock_stat: os.stat_result = os.fstat(directory_fd)
    if (parent_stat.st_dev, parent_stat.st_ino) != (lock_stat.st_dev, lock_stat.st_ino):
        raise ValueError("lock must refer to the output parent directory")
    from study_face_layout import DX_LAYERS, render_face

    output: Path = args.output.absolute()
    original: dict[str, str] | None = snapshot_output(output)
    root: Path
    for root in (args.art_root, args.db_root, args.fonts):
        if any(path.is_symlink() for path in (root, *root.parents)) or not root.is_dir():
            raise ValueError(f"unsafe input directory: {root}")
    if args.template.is_symlink() or not args.template.is_file():
        raise ValueError("unsafe template")
    resolved_output: Path = output.resolve()
    for root in (args.art_root, args.db_root, args.fonts):
        dedicated_faces: bool = root == args.art_root and resolved_output == root.resolve() / "faces"
        if not dedicated_faces and (resolved_output == root.resolve() or resolved_output.is_relative_to(root.resolve()) or root.resolve().is_relative_to(resolved_output)):
            raise ValueError(f"output overlaps input: {root}")
    if args.template.resolve().is_relative_to(resolved_output):
        raise ValueError("output overlaps template")
    art_index: Path = args.art_root / "index.json"
    if art_index.is_symlink() or not art_index.is_file():
        raise ValueError("unsafe art index")
    hashes: dict[Path, str] = {}
    if any(p.is_symlink() for p in args.fonts.rglob("*")):
        raise ValueError("symlink in font pack")
    input_paths: list[Path] = [art_index, args.template, *[p for p in args.fonts.rglob("*") if p.is_file()]]
    path: Path
    for path in input_paths:
        if any(parent.is_symlink() for parent in (path, *path.parents)) or not path.is_file() or path.stat().st_nlink != 1:
            raise ValueError(f"unsafe input: {path}")
        hashes[path] = hashlib.sha256(path.read_bytes()).hexdigest()
    font_paths: set[Path] = set(input_paths[2:])
    entries: object = json.loads(art_index.read_text())
    if not isinstance(entries, dict) or not entries:
        raise ValueError("empty or invalid art index")
    arts: dict[int, Path] = {}
    key: object
    value: object
    for key, value in entries.items():
        if not isinstance(key, str) or not re.fullmatch(r"[1-9][0-9]*", key) or not isinstance(value, dict):
            raise ValueError(f"invalid art entry: {key!r}")
        illustration: object = value.get("illustration")
        if illustration is None:
            continue
        if not isinstance(illustration, str) or not re.fullmatch(r"/local-study/illustrations/" + re.escape(key) + r"\.(?:jpg|jpeg|png|webp)", illustration):
            raise ValueError(f"invalid illustration: {key}")
        path = args.art_root / "illustrations" / illustration.rsplit("/", 1)[1]
        if path.parent.is_symlink() or path.is_symlink() or not path.is_file() or not path.resolve().is_relative_to(args.art_root.resolve()):
            raise ValueError(f"unsafe illustration: {key}")
        if path.stat().st_nlink != 1:
            raise ValueError(f"hardlinked illustration: {key}")
        hashes[path] = hashlib.sha256(path.read_bytes()).hexdigest()
        arts[int(key)] = path
    if not arts:
        raise ValueError("no illustrations")

    records: dict[int, list[tuple[object, ...]]] = {card_id: [] for card_id in arts}
    db_name: str
    card_id: int
    for db_name in ("cards.cdb", "release-betb.cdb"):
        db: Path = args.db_root / db_name
        if db.is_symlink() or not db.is_file() or any(Path(str(db) + suffix).exists() for suffix in ("-wal", "-shm", "-journal")):
            raise ValueError(f"unsafe database: {db}")
        if db.stat().st_nlink != 1:
            raise ValueError(f"hardlinked database: {db}")
        hashes[db] = hashlib.sha256(db.read_bytes()).hexdigest()
        uri: str = "file:" + quote(str(db.resolve())) + "?mode=ro&immutable=1"
        connection: sqlite3.Connection
        with sqlite3.connect(uri, uri=True) as connection:
            for card_id in arts:
                rows: list[tuple[object, ...]] = connection.execute(
                    "SELECT d.id,d.type,d.level,d.race,d.attribute,d.atk,d.def,t.name,t.desc FROM datas d JOIN texts t ON t.id=d.id WHERE d.id=?", (card_id,)
                ).fetchall()
                datas: int = connection.execute("SELECT count(*) FROM datas WHERE id=?", (card_id,)).fetchone()[0]
                texts: int = connection.execute("SELECT count(*) FROM texts WHERE id=?", (card_id,)).fetchone()[0]
                if datas != texts or datas > 1:
                    raise ValueError(f"{card_id}: incomplete or duplicate record in {db_name}")
                records[card_id].extend(rows)

    rows: list[tuple[object, ...]]
    for card_id, rows in records.items():
        if not rows or any(row != rows[0] for row in rows):
            raise ValueError(f"{card_id}: missing or conflicting record")
        if len(rows[0]) != 9 or any(not isinstance(v, int) for v in rows[0][:7]) or any(not isinstance(v, str) for v in rows[0][7:]):
            raise ValueError(f"{card_id}: invalid record")
    layers: dict[str, Image.Image] = extract_dx_layers(args.template, DX_LAYERS)
    if not output.parent.is_dir() or output.parent.is_symlink():
        raise ValueError("output parent must be an existing safe directory")
    temporary: str
    with tempfile.TemporaryDirectory(prefix="study-faces-", dir=output.parent) as temporary:
        stage: Path = Path(temporary)
        index: dict[str, str] = {}
        staged_hashes: dict[str, str] = {}
        for card_id, path in sorted(arts.items()):
            row: tuple[object, ...] = records[card_id][0]
            fields: dict[str, int | str] = dict(zip(("id", "type", "level", "race", "attribute", "atk", "def", "name", "desc"), row))
            source: Image.Image
            with Image.open(path) as source:
                image: Image.Image = render_face(fields, source.convert("RGB"), layers, args.fonts)
            if image.size != (813, 1185) or image.convert("RGBA").getchannel("A").getextrema() != (255, 255):
                raise ValueError(f"{card_id}: invalid rendered face")
            buffer: io.BytesIO = io.BytesIO()
            image.save(buffer, format="WEBP", lossless=True, exact=True)
            data: bytes = buffer.getvalue()

            data_hash: str = hashlib.sha256(data).hexdigest()
            name: str = f"{card_id}.{data_hash[:16]}.webp"
            staged_hashes[name] = data_hash
            (stage / name).write_bytes(data)
            index[str(card_id)] = "/local-study/faces/" + name
        index_text: str = json.dumps(index, sort_keys=True) + "\n"
        (stage / "index.json").write_text(index_text, encoding="utf-8")
        staged_index: Path = stage / "index.json"
        if staged_index.is_symlink() or not staged_index.is_file() or staged_index.read_bytes() != index_text.encode("utf-8") or set(index) != {str(card_id) for card_id in arts}:
            raise ValueError("invalid staged index")
        if {path.name for path in stage.iterdir()} != set(staged_hashes) | {"index.json"}:
            raise ValueError("invalid staged file set")
        for name, data_hash in staged_hashes.items():
            staged_file: Path = stage / name
            if staged_file.is_symlink() or not staged_file.is_file() or hashlib.sha256(staged_file.read_bytes()).hexdigest() != data_hash:
                raise ValueError(f"invalid staged file: {name}")
            verify: Image.Image
            with Image.open(staged_file) as verify:
                verify.load()
                if verify.format != "WEBP" or verify.size != (813, 1185) or verify.convert("RGBA").getchannel("A").getextrema() != (255, 255):
                    raise ValueError(f"invalid staged image: {name}")
        if any(p.is_symlink() for p in args.fonts.rglob("*")) or {p for p in args.fonts.rglob("*") if p.is_file()} != font_paths:
            raise ValueError("font pack changed during export")
        if any(any(part.is_symlink() for part in (path, *path.parents)) or not path.is_file() or path.stat().st_nlink != 1 or hashlib.sha256(path.read_bytes()).hexdigest() != digest for path, digest in hashes.items()):
            raise ValueError("inputs changed during export")
        for db_name in ("cards.cdb", "release-betb.cdb"):
            if any(Path(str(args.db_root / db_name) + suffix).exists() for suffix in ("-wal", "-shm", "-journal")):
                raise ValueError(f"database acquired sidecar: {db_name}")
        if snapshot_output(output) != original:
            raise ValueError("output changed during export")
        if original is None or original == {}:
            os.rename(stage, output)
            return 0
        created: list[tuple[Path, Path, str]] = []
        try:
            name: str
            for name in index.values():
                filename: str = name.rsplit("/", 1)[1]
                target: Path = output / filename
                staged: Path = stage / filename
                if target.exists():
                    if target.is_symlink() or target.read_bytes() != staged.read_bytes():
                        raise ValueError(f"collision: {target}")
                else:
                    created.append((target, staged, hashlib.sha256(staged.read_bytes()).hexdigest()))
                    os.link(staged, target)
            current: dict[str, str] | None = snapshot_output(output) if original and "index.json" in original else {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in output.iterdir() if path.is_file() and not path.is_symlink()}
            expected: dict[str, str] = dict(original or {})
            expected.update({path.name: digest for path, staged_path, digest in created})
            if current != expected:
                raise ValueError("output changed during publication")
            os.replace(stage / "index.json", output / "index.json")
        except BaseException:
            index_path: Path = output / "index.json"
            # An interrupt can arrive immediately after replace: only roll back
            # while the original index is still intact and references no new files.
            if not index_path.is_symlink() and index_path.is_file() and hashlib.sha256(index_path.read_bytes()).hexdigest() == original.get("index.json"):
                digest: str
                staged_path: Path
                for target, staged_path, digest in created:
                    if target.is_file() and not target.is_symlink() and os.path.samefile(target, staged_path) and hashlib.sha256(target.read_bytes()).hexdigest() == digest:
                        target.unlink()
            raise
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError, sqlite3.Error, subprocess.CalledProcessError) as error:
        print(error, file=sys.stderr)
        raise SystemExit(1)
