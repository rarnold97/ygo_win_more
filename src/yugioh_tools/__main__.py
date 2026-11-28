import argparse
import json
from datetime import date
from pathlib import Path
from yugioh_tools.build import build_dataset, load_dataset, validate_dataset
from yugioh_tools.replays import load_replays
from yugioh_tools.models import Dataset, Finding, BanlistSnapshot
from yugioh_tools.omega import OmegaConfig, export_art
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
    ],
)
parser.add_argument("input", nargs="?")
parser.add_argument("--data", type=Path, default=Path("data"))
parser.add_argument("--output", type=Path)
parser.add_argument(
    "--banlist",
    type=Path,
    help="Official dated Markdown snapshot (defaults to the approved October list)",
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
args: argparse.Namespace = parser.parse_args()
if args.command == "refresh-handtrap-usage":
    from yugioh_tools.handtraps import active_banlist, load_handtraps
    from yugioh_tools.handtrap_usage import refresh_usage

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
    findings: list[Finding] = validate_dataset(
        dataset, args.banlist or args.data / "TCG_banlists/2026-10-19.md"
    )
    if args.command == "build":
        build_dataset(
            dataset,
            args.output or Path("web/public/generated"),
            findings,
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
