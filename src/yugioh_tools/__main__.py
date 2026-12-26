import argparse
import json
from datetime import UTC, date, datetime
from pathlib import Path
from tempfile import NamedTemporaryFile

from yugioh_tools.build import (
    build_dataset,
    check_destination,
    load_dataset,
    project_study,
    validate_dataset,
)
from yugioh_tools.editions import (
    PublicationRequest,
    content_digest,
    publish_edition,
    reviewed_candidate,
    unique_object,
)
from yugioh_tools.evidence import Evidence, load_evidence
from yugioh_tools.meta import MetaCandidate
from yugioh_tools.models import BanlistSnapshot, Dataset, Finding
from yugioh_tools.omega import OmegaConfig, export_art
from yugioh_tools.replays import load_replays
from yugioh_tools.tournaments import Finish
from yugioh_tools.variants import RuleSet
from yugioh_tools.workbooks import import_workbook

parser: argparse.ArgumentParser = argparse.ArgumentParser(
    description="Validate and generate source-linked deck guides"
)
parser.add_argument(
    "command",
    choices=[
        "validate",
        "build",
        "import-workbook",
        "export-schema",
        "extract-art",
        "refresh-handtrap-usage",
        "refresh-tournaments",
        "prepare-meta",
        "publish-meta",
    ],
)
parser.add_argument("input", nargs="?")
parser.add_argument("--data", type=Path, default=Path("data"))
parser.add_argument("--output", type=Path)
parser.add_argument(
    "--banlist",
    type=Path,
    help="Official dated Markdown snapshot or directory (defaults to the dated directory)",
)
parser.add_argument(
    "--dataset",
    type=Path,
    help="A complete reviewed Dataset JSON, for workbook reimports or independent archetypes",
)
parser.add_argument(
    "--config",
    type=Path,
    default=Path("config.local.json")
    if Path("config.local.json").exists()
    else Path("config.example.json"),
)
parser.add_argument("--as-of", type=date.fromisoformat)
parser.add_argument(
    "--with-evidence",
    action="store_true",
    help="Validate workbook advice and releases against --data",
)
args: argparse.Namespace = parser.parse_args()
if args.with_evidence and (
    not args.dataset or args.command not in ("validate", "build")
):
    parser.error("--with-evidence requires validate/build --dataset")
if args.command in ("prepare-meta", "publish-meta"):
    if args.dataset or args.banlist:
        parser.error(
            "Meta publication uses the reviewed data directory and dated lists"
        )
    if args.command == "prepare-meta":
        if (
            args.input
            or not args.as_of
            or args.as_of > datetime.now(UTC).date()
            or not args.output
        ):
            parser.error(
                "provide --as-of (not in the future) and --output under data/cache/"
            )
        cache: Path = args.data.resolve() / "cache"
        destination: Path = args.output
        if (
            cache.is_symlink()
            or not destination.parent.resolve().is_relative_to(cache)
            or destination.is_symlink()
            or destination.suffix != ".json"
        ):
            parser.error("Expected a JSON candidate under data/cache/")
        candidate: MetaCandidate = reviewed_candidate(args.data, args.as_of)
        request: PublicationRequest = PublicationRequest(
            candidate=candidate,
            digest=content_digest(candidate.model_dump(mode="json")),
        )
        destination.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(
            dir=destination.parent, delete_on_close=False
        ) as temporary:
            temporary.write(request.model_dump_json(indent=2).encode("utf-8"))
            temporary.close()
            Path(temporary.name).replace(destination)
    else:
        if not args.input or args.as_of or args.output:
            parser.error("publish-meta requires the signed-off candidate only")
        fields: dict = json.loads(
            Path(args.input).read_text(encoding="utf-8"),
            object_pairs_hook=unique_object,
        )
        request = PublicationRequest.model_validate(fields)
        if (
            not request.review
            or not request.changes.strip()
            or request.digest != content_digest(fields["candidate"])
            or request.digest
            != content_digest(request.candidate.model_dump(mode="json"))
        ):
            parser.error("Review, changes and matching candidate digest required")
        print(
            publish_edition(
                args.data,
                request.candidate,
                revision=request.revision,
                kind=request.kind,
                previous_id=request.previous_id,
                changes=request.changes,
                review=request.review,
                published_at=datetime.now(UTC),
            ).id
        )
elif args.command == "refresh-tournaments":
    from yugioh_tools.handtraps import active_banlist
    from yugioh_tools.omega import omega_index
    from yugioh_tools.tournaments import refresh_tournaments

    if args.data.resolve() != Path("data").resolve():
        parser.error("refresh-tournaments requires the project data directory")
    if not args.as_of or not args.output or args.as_of > date.today():
        parser.error(
            "provide --as-of (not in the future) and --output under data/cache/"
        )
    effective: date = active_banlist(args.data, args.as_of).effective
    names: dict[str, list[int]]
    memberships: dict[int, list[int]]
    names, memberships = omega_index(
        OmegaConfig.model_validate_json(args.config.read_text()).database
    )
    rules: RuleSet = RuleSet.model_validate_json(
        (args.data / "research/engines.json").read_text()
    )
    refresh_tournaments(
        args.data, args.output, effective, args.as_of, names, rules, memberships
    )
elif args.command == "refresh-handtrap-usage":
    from yugioh_tools.handtrap_usage import refresh_usage
    from yugioh_tools.handtraps import active_banlist, load_handtraps

    snapshot: BanlistSnapshot = active_banlist(args.data, date.today())
    print(
        refresh_usage(
            args.data,
            load_handtraps(args.data, snapshot, date.today()),
            snapshot.effective,
            date.today(),
        ).model_dump_json(indent=2)
    )
elif args.command == "import-workbook":
    if not args.input or not args.output:
        parser.error("import-workbook requires INPUT --output OUTPUT")
    imported: Dataset = import_workbook(Path(args.input))
    args.output.write_text(imported.model_dump_json(indent=2))
elif args.command == "export-schema":
    output: Path = args.output or Path("web/public/generated/schema.json")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(Dataset.model_json_schema(), indent=2))
else:
    dataset: Dataset = (
        Dataset.model_validate_json(args.dataset.read_text())
        if args.dataset
        else load_dataset(args.data)
    )
    if args.command == "extract-art":
        config: OmegaConfig = OmegaConfig.model_validate_json(args.config.read_text())
        art_findings: list[Finding] = export_art(
            config.bundles,
            {card.id for card in dataset.cards}
            | (
                {c.id for c in load_replays(args.data, dataset).catalogue}
                if not args.dataset
                else set()
            ),
            args.output or Path("web/public/generated/art"),
        )
        print(json.dumps([finding.model_dump() for finding in art_findings], indent=2))
        raise SystemExit(0)
    evidence: Evidence | None = (
        load_evidence(args.data, dataset, include_exclusions=not args.dataset)
        if not args.dataset or args.with_evidence
        else None
    )
    findings: list[Finding] = validate_dataset(
        dataset,
        args.banlist or args.data / "TCG_banlists",
        evidence=evidence,
    )
    if args.command == "build":
        site: Path = args.output or Path("web/public/generated")
        if args.dataset:
            check_destination(site, args.data)
            check_destination(site, args.dataset)
        engines: Path = args.data / "research/engines.json"
        finishes: Path = args.data / "research/finishes.json"
        build_dataset(
            dataset,
            site,
            findings,
            study=project_study(
                dataset,
                evidence,
                RuleSet.model_validate_json(engines.read_text())
                if not args.dataset and engines.exists()
                else None,
                [Finish.model_validate(row) for row in json.loads(finishes.read_text())]
                if not args.dataset and finishes.exists()
                else [],
                root=args.data,
            )
            if evidence
            else None,
            meta_root=None if args.dataset else args.data,
            lessons_root=args.data / "lessons",
            replays=None if args.dataset else load_replays(args.data, dataset),
        )
    print(
        json.dumps(
            {
                "command": args.command,
                "guides": len(dataset.guides),
                "combos": sum(len(guide.combos) for guide in dataset.guides),
                "findings": [finding.model_dump() for finding in findings],
            },
            indent=2,
        )
    )
