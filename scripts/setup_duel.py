"""Build and verify the opt-in local duel self-test bundle."""

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import resource
import shutil
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from typing import Any

from yugioh_tools.duel.core import CardSource, Setup, check_source, load_setups, read_cards, resolve_source

ROOT: Path = Path(__file__).resolve().parents[1]
CACHE: Path = ROOT / ".cache" / "duel"
LOCK: Path = ROOT / "native" / "duel" / "lock.json"
WORKER: Path = ROOT / "native" / "duel" / "worker.cpp"


def digest(path: Path) -> str:
    value: Any = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def restricted() -> None:
    resource.setrlimit(resource.RLIMIT_CPU, (30, 30))
    resource.setrlimit(resource.RLIMIT_FSIZE, (1024 * 1024, 1024 * 1024))
    resource.setrlimit(resource.RLIMIT_NOFILE, (64, 64))


def self_test(worker: Path, cwd: Path) -> None:
    result: subprocess.CompletedProcess[str] = subprocess.run(
        [str(worker.resolve()), "--self-test"], cwd=cwd,
        env={"PATH": "/usr/bin:/bin", "HOME": str(cwd), "TMPDIR": str(cwd)},
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        text=True, timeout=40, preexec_fn=restricted,
    )
    if result.returncode or result.stdout.strip() != "Core 11.0 initialized; 8 restricted-library probes rejected" or result.stderr:
        raise RuntimeError(f"worker self-test failed: {result.stderr[:2048]}")


def database_check(source: CardSource | None = None) -> CardSource:
    if source is None:
        source = resolve_source(ROOT)
    check_source(source)
    setups: dict[str, Setup] = load_setups(ROOT / 'data/duel/setup.json')
    ids: set[int] = set().union(*(setup.required_ids() for setup in setups.values()))
    read_cards(source, ids)
    return source


def check(bundle: Path, lock: dict[str, Any], *, smoke_setups: bool = True) -> None:
    manifest: dict[str, Any] = json.loads((bundle / "manifest.json").read_text())
    if manifest["lock_sha256"] != digest(LOCK) or manifest["worker_source_sha256"] != digest(WORKER):
        raise RuntimeError("build inputs changed; rerun setup_duel.py --fetch")
    if platform.machine() != "arm64" or manifest["architecture"] != "arm64":
        raise RuntimeError("duel worker requires arm64")
    for name, info in lock["sources"].items():
        if digest(bundle / "archives" / (name + ".tar.gz")) != info["sha256"]:
            raise RuntimeError(f"invalid {name} archive digest; rerun setup_duel.py --fetch")
    expected: dict[str, str] = manifest["files"]
    actual: dict[str, str] = {}
    for path in (bundle / "scripts").rglob("*"):
        if path.is_symlink():
            raise RuntimeError("script bundle contains a symlink")
        if path.is_file():
            actual[path.relative_to(bundle).as_posix()] = digest(path)
    actual["bin/worker"] = digest(bundle / "bin" / "worker")
    if actual != expected:
        raise RuntimeError("bundle files missing or changed; rerun setup_duel.py --fetch")
    for name in ("constant.lua", "utility.lua", "official/c13597785.lua"):
        if not (bundle / "scripts" / name).is_file():
            raise RuntimeError(f"missing script {name}; rerun setup_duel.py --fetch")
    architecture: subprocess.CompletedProcess[str] = subprocess.run(
        ["/usr/bin/lipo", "-archs", str(bundle / "bin" / "worker")], capture_output=True, text=True, timeout=10
    )
    if architecture.returncode or "arm64" not in architecture.stdout.split():
        raise RuntimeError("worker is not arm64")
    if not smoke_setups:
        with tempfile.TemporaryDirectory(dir=CACHE) as temporary:
            self_test(bundle / "bin" / "worker", Path(temporary))
        return
    from yugioh_tools.duel.core import SourceChanged, SourceError, SourceStamp, source_stamp
    try:
        stamp: SourceStamp = source_stamp(ROOT)
    except FileNotFoundError as error:
        raise SourceError('missing', 'duel database is missing') from error
    def ensure_unchanged() -> None:
        try:
            unchanged: bool = source_stamp(ROOT) == stamp
        except (OSError, SourceError):
            unchanged = False
        if not unchanged:
            raise SourceChanged()

    try:
        source: CardSource = database_check(stamp.source)
        ensure_unchanged()
        with tempfile.TemporaryDirectory(dir=CACHE) as temporary:
            self_test(bundle / "bin" / "worker", Path(temporary))
        from yugioh_tools.duel.core import Duel, DuelTransport, Frame
        setups: dict[str, Setup] = load_setups(ROOT / "data/duel/setup.json")
        if set(setups) != {"lucina-medius", "lucina-ash", "lucina-droll"}:
            raise RuntimeError("fixed duel setups are missing or unexpected")
        if stamp.source != source:
            raise RuntimeError('duel provider configuration changed during setup check')
        for name, setup in setups.items():
            ensure_unchanged()
            with DuelTransport(setup, source, stamp) as transport:
                status, message = transport._start_verified_bundle(bundle)
                if status != 1 or not message:
                    raise RuntimeError(f"fixed setup {name} failed to reach a decision")
                frame: Frame = Duel(setup, stamp)._frame(status, message)
                if frame.prompt is None:
                    raise RuntimeError(f"fixed setup {name} has no opening prompt")
            ensure_unchanged()
    finally:
        ensure_unchanged()



def main() -> None:
    parser: argparse.ArgumentParser = argparse.ArgumentParser()
    action: argparse._MutuallyExclusiveGroup = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--check", action="store_true")
    action.add_argument("--check-bundle", action="store_true", help=argparse.SUPPRESS)
    action.add_argument("--fetch", action="store_true")
    args: argparse.Namespace = parser.parse_args()
    if not LOCK.is_file() or not WORKER.is_file():
        raise RuntimeError("missing build inputs; restore native/duel and run setup_duel.py --fetch")
    lock: dict[str, Any] = json.loads(LOCK.read_text())
    current: Path = CACHE / "current"
    if args.check or args.check_bundle:
        if not current.is_symlink():
            raise RuntimeError("missing duel bundle; run setup_duel.py --fetch")
        bundle: Path = current.resolve(strict=True)
        if bundle.parent != (CACHE / "bundles").resolve():
            raise RuntimeError("invalid duel bundle location; run setup_duel.py --fetch")
        check(bundle, lock, smoke_setups=not args.check_bundle)
        print("Duel bundle verified")
        return
    CACHE.mkdir(parents=True, exist_ok=True)
    staging: Path = CACHE / "staging"
    staging.mkdir(exist_ok=True)
    bundles: Path = CACHE / "bundles"
    bundles.mkdir(exist_ok=True)
    database_check()
    with tempfile.TemporaryDirectory(prefix="build-", dir=staging) as temporary:
        build: Path = Path(temporary)
        archives: Path = build / "archives"
        archives.mkdir()
        for name, info in lock["sources"].items():
            source: Path = staging / (name + ".tar.gz")
            archive: Path = archives / (name + ".tar.gz")
            if source.exists():
                shutil.copyfile(source, archive)
            else:
                with urllib.request.urlopen(info["url"], timeout=60) as response, archive.open("wb") as output:
                    shutil.copyfileobj(response, output, length=1024 * 1024)
            if digest(archive) != info["sha256"]:
                raise RuntimeError(f"invalid {name} archive digest; remove corrupt staged archive and retry --fetch")
            with tarfile.open(archive, "r:gz") as tar:
                members: list[tarfile.TarInfo] = tar.getmembers()
                for member in members:
                    path: PurePosixPath = PurePosixPath(member.name)
                    if path.is_absolute() or ".." in path.parts or not (member.isfile() or member.isdir()):
                        raise RuntimeError(f"unsafe archive entry: {member.name}")
                tar.extractall(build, members=members, filter="data")
        core: Path = build / ("ygopro-core-" + lock["sources"]["ocgcore"]["revision"])
        lua: Path = build / ("lua-" + lock["sources"]["lua"]["revision"])
        scripts: Path = build / ("CardScripts-" + lock["sources"]["cardscripts"]["revision"])
        generated: Path = build / "generated"
        generated.mkdir()
        custom: bytes = (core / "lua" / "luaconf-customize.h").read_bytes()
        generated_files: list[Path] = []
        for name in lock["build"]["lua_sources"]:
            target: Path = generated / (Path(name).stem + ".cpp")
            target.write_bytes(custom + (lua / name).read_bytes())
            generated_files.append(target)
        output: Path = build / "bin"
        output.mkdir()
        command: list[str] = ["clang++", *lock["build"]["flags"], "-I", str(core), "-I", str(lua), str(WORKER)]
        command += [str(core / name) for name in lock["build"]["core_sources"]]
        command += [str(path) for path in generated_files] + ["-o", str(output / "worker")]
        subprocess.run(command, check=True, timeout=180, stdin=subprocess.DEVNULL)
        scripts.rename(build / "scripts")
        files: dict[str, str] = {path.relative_to(build).as_posix(): digest(path) for path in (build / "scripts").rglob("*") if path.is_file()}
        files["bin/worker"] = digest(output / "worker")
        manifest: dict[str, Any] = {"lock_sha256": digest(LOCK), "worker_source_sha256": digest(WORKER), "architecture": platform.machine(), "files": files}
        (build / "manifest.json").write_text(json.dumps(manifest, sort_keys=True))
        check(build, lock)
        destination: Path = bundles / build.name
        os.rename(build, destination)
        bin_link: Path = CACHE / "bin"
        if bin_link.is_symlink():
            if os.readlink(bin_link) != "current/bin":
                raise RuntimeError("invalid existing duel bin link")
        elif bin_link.exists():
            raise RuntimeError("refusing to replace existing duel bin")
        else:
            bin_link.symlink_to("current/bin")
        link: Path = CACHE / (".current-" + destination.name)
        link.symlink_to(Path("bundles") / destination.name)
        os.replace(link, current)
    print("Duel bundle installed and verified")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, sqlite3.Error, tarfile.TarError, subprocess.SubprocessError, RuntimeError) as error:
        print(f"setup_duel: {error}", file=sys.stderr)
        sys.exit(1)
