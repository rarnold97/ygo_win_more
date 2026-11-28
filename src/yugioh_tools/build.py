import json
import shutil
import subprocess
import tempfile
from datetime import date
from pathlib import Path
from uuid import uuid4

from yugioh_tools.banlists import check_deck, normalized_name, read_banlist
from yugioh_tools.decks import to_ydk, to_ydke
from yugioh_tools.models import (
    BanlistSnapshot,
    Card,
    Combo,
    Dataset,
    Deck,
    Finding,
    Guide,
)
from yugioh_tools.research import deduplicate_decks
from yugioh_tools.replays import ReplayBundle
from yugioh_tools.workbooks import export_csv, export_workbook


def load_dataset(root: Path) -> Dataset:
    return Dataset.model_validate(
        dict(
            cards=json.loads((root / "cards.json").read_text()),
            sources=json.loads((root / "sources.json").read_text()),
            decks=json.loads((root / "decks.json").read_text()),
            guides=[
                json.loads(path.read_text())
                for path in sorted((root / "guides").glob("*.json"))
                if not path.name.endswith("-coverage.json")
            ],
        )
    )


def validate_dataset(dataset: Dataset, banlist_path: Path) -> list[Finding]:
    snapshot: BanlistSnapshot = read_banlist(banlist_path)
    cards: dict[int, Card] = {card.id: card for card in dataset.cards}
    findings: list[Finding] = []
    on_date: date = max(
        (guide.as_of for guide in dataset.guides), default=snapshot.effective
    )
    deck: Deck
    for deck in dataset.decks:
        findings.extend(check_deck(deck, cards, snapshot, on_date))
    guide: Guide
    combo: Combo
    for guide in dataset.guides:
        if (
            guide.banlist != snapshot.effective.isoformat()
            or guide.as_of < snapshot.effective
        ):
            raise ValueError(
                f"{guide.id}: guide date/banlist does not match the selected snapshot"
            )
        forbidden: set[str] = {
            normalized_name(entry.name)
            for entry in snapshot.entries
            if entry.advanced == "Forbidden" and entry.effective <= guide.as_of
        }
        for combo in guide.combos:
            referenced: set[int] = set(
                combo.starters
                + combo.deck_targets
                + [
                    cid
                    for requirement in combo.requirements
                    for cid in requirement.cards
                ]
                + [
                    cid
                    for branch in combo.branches
                    for requirement in branch.requirements
                    for cid in requirement.cards
                ]
                + [cid for step in combo.steps for cid in step.cards]
                + [cid for outcome in combo.outcomes for cid in outcome.board]
                + [cid for values in combo.deck_requirements.values() for cid in values]
            )
            illegal: list[str] = [
                cards[cid].name
                for cid in referenced
                if normalized_name(cards[cid].name) in forbidden
            ]
            if illegal:
                if combo.legality == "current":
                    raise ValueError(f"{combo.id} falsely marked current: {illegal}")
                findings.append(
                    Finding(
                        code="historical-route",
                        record_id=combo.id,
                        message="Forbidden dependencies: " + ", ".join(sorted(illegal)),
                    )
                )
            if combo.review in ("draft", "disputed"):
                findings.append(
                    Finding(
                        code="content-review",
                        record_id=combo.id,
                        message=f"Route is {combo.review}; not a recommendation.",
                    )
                )
    return findings


def build_dataset(
    dataset: Dataset,
    destination: Path,
    findings: list[Finding] | None = None,
    *,
    replays: ReplayBundle | None = None,
) -> None:
    dataset = Dataset.model_validate(dataset.model_dump())
    dataset.decks = deduplicate_decks(dataset.decks)
    deck: Deck
    for deck in dataset.decks:
        if not deck.id.replace("-", "").replace("_", "").isalnum():
            raise ValueError("Deck ID must be a safe filename")

    destination.parent.mkdir(parents=True, exist_ok=True)
    staging: Path = Path(
        tempfile.mkdtemp(prefix=f".{destination.name}-", dir=destination.parent)
    )
    backup: Path = destination.with_name(f".{destination.name}-{uuid4().hex}.previous")
    try:
        existing_art: Path = destination / "art"
        if existing_art.is_dir():
            shutil.copytree(existing_art, staging / "art")
        (staging / "content.json").write_text(
            dataset.model_dump_json(indent=2), encoding="utf-8"
        )
        (staging / "schema.json").write_text(
            json.dumps(Dataset.model_json_schema(), indent=2), encoding="utf-8"
        )
        (staging / "findings.json").write_text(
            json.dumps([finding.model_dump() for finding in findings or []], indent=2),
            encoding="utf-8",
        )
        replay_path: Path = staging / "replays.json"
        replay_path.write_text((replays or ReplayBundle()).model_dump_json(indent=2))
        if replays and replays.replays:
            web: Path = Path(__file__).resolve().parents[2] / "web"
            node: str | None = shutil.which("node")
            if node is None:
                raise ValueError("Validating authored replays requires Node.js 22.12+")
            validation: subprocess.CompletedProcess[str] = subprocess.run(
                [
                    node,
                    "--experimental-strip-types",
                    "scripts/validate-replays.mjs",
                    str(replay_path.resolve()),
                ],
                cwd=web,
                capture_output=True,
                text=True,
                timeout=30,
            )
            if validation.returncode:
                raise ValueError(
                    f"Authored replay validation failed: {validation.stderr.strip()}"
                )
        (staging / "replay-schema.json").write_text(
            json.dumps(ReplayBundle.model_json_schema(), indent=2)
        )
        export_workbook(dataset, staging / "combos.xlsx")
        export_csv(dataset, staging / "csv")
        for deck in dataset.decks:
            (staging / f"{deck.id}.ydk").write_text(to_ydk(deck))
            (staging / f"{deck.id}.ydke.txt").write_text(to_ydke(deck))

        if destination.exists():
            destination.rename(backup)
        try:
            staging.rename(destination)
        except Exception:
            if backup.exists() and not destination.exists():
                backup.rename(destination)
            raise
        if backup.exists():
            shutil.rmtree(backup)
    finally:
        if staging.exists():
            shutil.rmtree(staging)
        if backup.exists() and destination.exists():
            shutil.rmtree(backup)
