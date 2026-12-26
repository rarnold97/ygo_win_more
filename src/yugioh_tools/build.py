import json
import re
import shutil
import subprocess
import tempfile
from collections import Counter
from datetime import date
from functools import cache
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from typing import Literal
from uuid import uuid4

from PIL import Image
from pydantic import Field

from yugioh_tools.banlists import (
    card_restrictions,
    check_card_counts,
    check_deck,
    copy_limit,
    normalized_name,
    read_banlist,
)
from yugioh_tools.decks import to_ydk, to_ydke
from yugioh_tools.editions import MetaEdition, MetaIndex, archive
from yugioh_tools.evidence import Advice, Evidence, Release
from yugioh_tools.handtraps import NoEffectiveBanlist, active_banlist
from yugioh_tools.lessons import LessonDocument
from yugioh_tools.lesson_index import generate_lessons
from yugioh_tools.meta import check_public
from yugioh_tools.models import (
    BanlistEntry,
    BanlistSnapshot,
    Card,
    Combo,
    Dataset,
    Deck,
    Finding,
    Guide,
    Record,
    Requirement,
    Source,
    Step,
)
from yugioh_tools.replays import ReplayBundle
from yugioh_tools.research import deduplicate_decks
from yugioh_tools.tournaments import (
    Finish,
    eligible_finishes,
    known_zone,
    tournament_cards,
    zone_usage,
)
from yugioh_tools.variants import Classification, RuleSet, classify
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


def can_assign_slots(slots: list[set[tuple[int, int]]]) -> bool:
    """Match each named alternative cost to a distinct legal card copy."""
    owners: dict[tuple[int, int], int] = {}

    def assign(index: int, seen: set[tuple[int, int]]) -> bool:
        copy: tuple[int, int]
        for copy in slots[index] - seen:
            seen.add(copy)
            if copy not in owners or assign(owners[copy], seen):
                owners[copy] = index
                return True
        return False

    return all(assign(i, set()) for i in range(len(slots)))


def validate_dataset(
    dataset: Dataset, banlist_path: Path, *, evidence: Evidence | None = None
) -> list[Finding]:
    bundle: Evidence = evidence or Evidence()
    bundle.check_references(dataset)
    fixed: BanlistSnapshot | None = (
        None if banlist_path.is_dir() else read_banlist(banlist_path)
    )

    @cache
    def snapshot_at(cutoff: date) -> BanlistSnapshot:
        return fixed or active_banlist(banlist_path, cutoff)

    cards: dict[int, Card] = {card.id: card for card in dataset.cards}
    released: dict[tuple[int, str], date] = {}
    release: Release
    for release in bundle.releases:
        key: tuple[int, str] = (
            cards[release.card].alias_of or release.card,
            release.region,
        )
        released[key] = min(released.get(key, release.available), release.available)

    def missing_release(cid: int, region: str, cutoff: date) -> bool:
        return all(
            (cid, r) not in released or released[cid, r] > cutoff
            for r in ("TCG", region)
        )

    cost_names: dict[str, set[int]] = {}
    card: Card
    name: str
    for card in cards.values():
        for name in (card.name, *card.aliases, str(card.id)):
            if name.strip():
                cost_names.setdefault(normalized_name(name), set()).add(
                    card.alias_of or card.id
                )
    # Prefer the full card name to another card's shorter overlapping alias.
    cost_pattern: re.Pattern[str] = re.compile(
        r"(?<!\w)(?:"
        + "|".join(re.escape(n) for n in sorted(cost_names, key=len, reverse=True))
        + r")(?!\w)"
    )

    def restrictions(
        counts: Counter[int], snapshot: BanlistSnapshot, cutoff: date, record_id: str
    ) -> list[str]:
        return [
            f"{'Forbidden' if f.code == 'forbidden' else f.code}: {f.message}"
            for f in check_card_counts(counts, cards, snapshot, cutoff, record_id)
        ]

    findings: list[Finding] = []
    deck: Deck
    for deck in dataset.decks:
        contexts: list[tuple[str | None, date]] = (
            [(None, deck.event_date)]
            if deck.event_date
            else [
                (g.id, g.as_of)
                for g in dataset.guides
                if g.deck_ids is None or deck.id in g.deck_ids
            ]
        )
        if not contexts:
            if fixed or deck.banlist:
                contexts.append(
                    (
                        None,
                        fixed.effective if fixed else date.fromisoformat(deck.banlist),
                    )
                )
            else:
                findings.append(
                    Finding(
                        code="undated-deck",
                        record_id=deck.id,
                        message="No event date or guide cutoff; verification unavailable.",
                    )
                )
        for owner, cutoff in contexts:
            try:
                snapshot: BanlistSnapshot = snapshot_at(cutoff)
            except NoEffectiveBanlist as exc:
                findings.append(
                    Finding(
                        code="snapshot-not-effective",
                        guide_id=owner,
                        record_id=deck.id,
                        message=str(exc),
                    )
                )
                continue
            findings.extend(
                f.model_copy(update={"guide_id": owner})
                for f in check_deck(deck, cards, snapshot, cutoff)
            )
            if deck.event_date and any(
                cid not in cards
                or missing_release(cards[cid].alias_of or cid, deck.region, cutoff)
                for cid in deck.main + deck.extra + deck.side
            ):
                findings.append(
                    Finding(
                        code="unverified-release",
                        record_id=deck.id,
                        message="Observed list; regional release evidence incomplete at event date.",
                    )
                )

    tip: Advice
    for tip in bundle.advice:
        if tip.status != "reviewed":
            continue
        snapshot = snapshot_at(tip.valid_from)
        if snapshot.effective != tip.banlist:
            raise ValueError(f"{tip.id}: advice banlist mismatch")
        counts: Counter[int] = Counter(cards[cid].alias_of or cid for cid in tip.cards)
        issues: list[str] = restrictions(counts, snapshot, tip.valid_from, tip.id)
        if any(missing_release(cid, tip.region, tip.valid_from) for cid in counts):
            issues.append("missing applicable release evidence")
        if issues:
            raise ValueError(f"{tip.id}: {', '.join(issues)}")

    guide: Guide
    combo: Combo
    for guide in dataset.guides:
        snapshot = snapshot_at(guide.as_of)
        if (
            guide.banlist != snapshot.effective.isoformat()
            or guide.as_of < snapshot.effective
        ):
            raise ValueError(
                f"{guide.id}: guide date/banlist does not match the selected snapshot"
            )
        entries: dict[int, list[BanlistEntry]] = card_restrictions(cards, snapshot)
        for combo in guide.combos:
            insufficient: bool = False
            main: list[int] = combo.deck_requirements.get("main", [])
            extra: list[int] = combo.deck_requirements.get("extra", [])
            side: Counter[int] = Counter(
                cards[cid].alias_of or cid
                for cid in combo.deck_requirements.get("side", [])
            )
            groups: list[list[int]] = [main + extra, *[o.board for o in combo.outcomes]]
            step: Step
            for step in combo.steps:
                costs: Counter[int] = Counter(
                    cards[cid].alias_of or cid for cid in step.cost_cards
                )
                # Prose identifies dependencies; only structured costs assert multiplicity.
                named: set[int] = {
                    cid
                    for cost in step.costs
                    for match in cost_pattern.finditer(normalized_name(cost))
                    for cid in cost_names.get(match.group(), set())
                }
                costs |= Counter(named)
                groups.extend((step.cards, [*costs.elements(), *step.target_cards]))
            reqs: list[Requirement]
            for reqs in [
                combo.requirements,
                *[combo.requirements + b.requirements for b in combo.branches],
            ]:
                simultaneous: list[int] = combo.starters + combo.deck_targets + extra
                alternatives: list[set[int]] = []
                req: Requirement
                for req in reqs:
                    options: set[int] = {
                        cards[cid].alias_of or cid
                        for cid in req.cards
                        if cid not in req.exclude
                    }
                    groups.extend([cid] for cid in options)
                    if len(options) == 1:
                        simultaneous.extend(
                            list(options) * (req.count or len(req.cards))
                        )
                    elif req.cards:
                        alternatives.extend([options] * (req.count or len(req.cards)))
                groups.append(simultaneous)
                if alternatives:
                    fixed_copies: Counter[int] = Counter(
                        cards[cid].alias_of or cid for cid in simultaneous
                    )
                    fixed_copies.update(side)
                    slots: list[set[tuple[int, int]]] = [
                        {
                            (cid, n)
                            for cid in opts
                            for n in range(
                                fixed_copies[cid], copy_limit(entries[cid], guide.as_of)
                            )
                        }
                        for opts in alternatives
                    ]
                    if not can_assign_slots(slots):
                        insufficient = True
            counts = Counter()
            group: list[int]
            for group in groups:
                counts |= Counter(cards[cid].alias_of or cid for cid in group)
            # Side copies stay unavailable throughout every alternative and step.
            counts.update(side)
            issues = restrictions(counts, snapshot, guide.as_of, combo.id)
            if insufficient:
                issues.append(
                    "Not enough legal simultaneous copies for the named requirements"
                )
            if issues and combo.legality != "current":
                findings.append(
                    Finding(
                        code="historical-route",
                        guide_id=guide.id,
                        record_id=combo.id,
                        message="; ".join(issues),
                    )
                )
            incomplete: bool = any(
                missing_release(cid, guide.region, guide.as_of) for cid in counts
            )
            if (
                incomplete
                and combo.legality == "unverified"
                and combo.review in ("source-checked", "card-text-checked")
            ):
                findings.append(
                    Finding(
                        code="unverified-release",
                        guide_id=guide.id,
                        record_id=combo.id,
                        message="Teaching observation only; release evidence incomplete at cutoff.",
                    )
                )
            if combo.legality == "current":
                # Only the two unchanged published October routes retain their original
                # dated classification. Edits or a new cutoff require release evidence.
                legacy: bool = (
                    guide.id == "trif-medius"
                    and guide.as_of == date(2026, 10, 28)
                    and guide.banlist == "2026-10-19"
                    and guide.region == "TCG"
                    and sha256(
                        combo.model_dump_json(exclude_defaults=True).encode()
                    ).hexdigest()
                    in {
                        "32337508ba9f4d3b2e20aa6a967589d540d7d2d4406b70edcb2a55dcd45432a6",
                        "f14c5d22e1022e08709a4cec0d6af74c80998162714c7e3f10c42bc227fe6198",
                    }
                )
                if not legacy and incomplete:
                    issues.append("missing applicable release evidence")
                if issues:
                    raise ValueError(
                        f"{combo.id} falsely marked current: {'; '.join(issues)}"
                    )
            if combo.review in ("draft", "disputed"):
                findings.append(
                    Finding(
                        code="content-review",
                        guide_id=guide.id,
                        record_id=combo.id,
                        message=f"Route is {combo.review}; not a recommendation.",
                    )
                )
    return findings


class ZoneSample(Record):
    guide_id: str
    variant_id: str
    zone: Literal["main", "extra", "side"]
    denominator: int = Field(ge=0)
    cutoff: date


class Inclusion(ZoneSample):
    card: int
    numerator: int


class StudyBundle(Record):
    advice: list[Advice] = Field(default_factory=list)
    classifications: dict[str, Classification] = Field(default_factory=dict)
    samples: list[ZoneSample] = Field(default_factory=list)
    usage: list[Inclusion] = Field(default_factory=list)
    unresolved: dict[str, int] = Field(default_factory=dict)


def project_study(
    dataset: Dataset,
    evidence: Evidence,
    rules: RuleSet | None,
    records: list[Finish],
    *,
    root: Path = Path("data"),
) -> StudyBundle:
    evidence.check_references(dataset)
    referenced: set[str] = {aid for g in dataset.guides for aid in g.advice_ids}
    study: StudyBundle = StudyBundle(
        advice=[
            a for a in evidence.advice if a.status == "reviewed" and a.id in referenced
        ]
    )
    if not rules:
        if records:
            raise ValueError("Missing classification rules")
        return study
    sources: set[str] = {s.id for s in dataset.sources}
    guide: Guide
    for guide in dataset.guides:
        if guide.id not in rules.cores:
            continue
        variants: set[str] = {v.id for v in guide.variants}
        deck: Deck
        for deck in dataset.decks:
            if guide.deck_ids is not None and deck.id not in guide.deck_ids:
                continue
            result: Classification = classify(deck, rules, {})
            if (
                result.parent_id != guide.id
                or result.variant_id != deck.variant_id
                or (result.variant_id and result.variant_id not in variants)
            ):
                raise ValueError(f"{deck.id}: inconsistent member classification")
            if result.override:
                # Older rule reviews used labels rather than catalogue IDs.
                aliases: dict[str, str] = {
                    "Trif Gaming Toon Master Class, lesson 51, The List": "toon-trif-51",
                    "Omega TCG card catalogue": "omega",
                }
                result.override = result.override.model_copy(
                    update={
                        "citations": [
                            aliases.get(c, c) for c in result.override.citations
                        ]
                    }
                )
                if not set(result.override.citations) <= sources:
                    raise ValueError(f"{deck.id}: unknown classification citation")
            study.classifications[deck.id] = result
        groups: dict[str, list[Finish]] = {v.id: [] for v in guide.variants}
        study.unresolved[guide.id] = 0
        finish: Finish
        for finish in eligible_finishes(
            records,
            date.fromisoformat(guide.banlist),
            guide.as_of,
            snapshot=active_banlist(root, guide.as_of),
            cards=tournament_cards(root, dataset.cards),
        ):
            # Explicit anchors reproduce the collected snapshot offline. Fail closed
            # if future membership-only matches need a new catalogue snapshot.
            result = classify(finish.deck, rules, {})
            if result != finish.classification:
                raise ValueError(f"{finish.id}: stale finish classification")
            # A merged mirror can have a different primary finish ID.
            if finish.id in evidence.study_exclusions or any(
                source.id in evidence.study_exclusions for source in finish.sources
            ):
                continue
            if result.parent_id != guide.id:
                continue
            if not result.variant_id:
                study.unresolved[guide.id] += 1
            elif result.variant_id not in variants:
                raise ValueError(f"{finish.id}: unknown variant classification")
            else:
                groups[result.variant_id].append(finish)
        variant: str
        cohort: list[Finish]
        zone: Literal["main", "extra", "side"]
        for variant, cohort in groups.items():
            for zone in ("main", "extra", "side"):
                sample: ZoneSample = ZoneSample(
                    guide_id=guide.id,
                    variant_id=variant,
                    zone=zone,
                    denominator=len(known_zone(cohort, zone)),
                    cutoff=guide.as_of,
                )
                study.samples.append(sample)
                study.usage.extend(
                    Inclusion(
                        guide_id=guide.id,
                        variant_id=variant,
                        zone=zone,
                        card=cid,
                        numerator=n,
                        denominator=total,
                        cutoff=guide.as_of,
                    )
                    for cid, (n, total) in sorted(zone_usage(cohort, zone).items())
                )
    return study


def check_destination(destination: Path, source: Path) -> None:
    target_path: Path = destination.resolve()
    data_path: Path = source.resolve()
    if (
        destination.is_symlink()
        or destination.name in ("", "..")
        or target_path.is_relative_to(data_path)
        or data_path.is_relative_to(target_path)
        or source.absolute().is_relative_to(destination.absolute())
        or any(
            part.is_symlink() and part.parent.resolve().is_relative_to(target_path)
            for part in (source, *source.parents)
        )
    ):
        raise ValueError("Build destination overlaps source data or is unsafe")


def build_dataset(
    dataset: Dataset,
    destination: Path,
    findings: list[Finding] | None = None,
    *,
    replays: ReplayBundle | None = None,
    study: StudyBundle | None = None,
    meta_root: Path | None = None,
    lessons_root: Path | None = None,
) -> None:
    check_destination(destination, Path("data"))
    check_destination(destination, lessons_root or Path("data/lessons"))
    if meta_root is not None:
        check_destination(destination, meta_root)
    dataset = Dataset.model_validate(dataset.model_dump())
    redirects: dict[str, str] = {}
    originals: dict[str, Deck] = {deck.id: deck for deck in dataset.decks}
    dataset.decks = deduplicate_decks(dataset.decks, redirects=redirects)
    if redirects:
        canonical: dict[str, Deck] = {deck.id: deck for deck in dataset.decks}
        guide: Guide
        for guide in dataset.guides:
            scoped: dict[str, set[str]] = {}
            member: str
            for member in guide.deck_ids if guide.deck_ids is not None else originals:
                target: str = redirects.get(member, member)
                fallback: str | None = originals[member].variant_id
                scoped.setdefault(target, set()).update(
                    guide.deck_variant_ids.get(member, [fallback] if fallback else [])
                )
            if guide.deck_ids is not None:
                guide.deck_ids = list(scoped)
            guide.deck_variant_ids = {
                target: sorted(ids)
                for target, ids in scoped.items()
                if ids
                != (
                    {canonical[target].variant_id}
                    if canonical[target].variant_id
                    else set()
                )
            }
    dataset = Dataset.model_validate(
        dataset.model_dump(exclude={"sources": {"__all__": {"path"}}})
    )
    # The legacy replay citation ends with an author-only documentation pointer.
    source: Source
    for source in dataset.sources:
        if source.id == "replay-text-check":
            source.notes = source.notes.removesuffix(
                " Detailed links and rule scope in docs/replay-evidence.md."
            )
    check_public(dataset.model_dump(mode="json"))
    check_public([f.model_dump(mode="json") for f in findings or []])
    if study:
        check_public(study.model_dump(mode="json"))
    if replays:
        check_public(replays.model_dump(mode="json"))
    deck: Deck

    destination.parent.mkdir(parents=True, exist_ok=True)
    staging: Path = Path(
        tempfile.mkdtemp(prefix=f".{destination.name}-", dir=destination.parent)
    )
    backup: Path = destination.with_name(f".{destination.name}-{uuid4().hex}.previous")
    try:
        generate_lessons(dataset, lessons_root or Path("data/lessons"), staging / "lessons", destination / "lessons")
        editions: Path = staging / "meta/editions"
        editions.mkdir(parents=True)
        index: MetaIndex = (
            archive(meta_root, date.today(), staging=editions)
            if meta_root is not None
            else MetaIndex()
        )
        (staging / "meta/index.json").write_text(
            index.model_dump_json(indent=2), encoding="utf-8"
        )
        (staging / "meta-index-schema.json").write_text(
            json.dumps(MetaIndex.model_json_schema(), indent=2)
        )
        (staging / "meta-edition-schema.json").write_text(
            json.dumps(MetaEdition.model_json_schema(), indent=2)
        )
        existing_art: Path = destination / "art"
        if not existing_art.is_symlink() and existing_art.is_dir():
            (staging / "art").mkdir()
            image: Path
            for image in existing_art.iterdir():
                if (
                    not re.fullmatch(r"[1-9][0-9]{0,9}\.jpg", image.name)
                    or int(image.stem) > 4294967295
                    or image.is_symlink()
                    or not image.is_file()
                ):
                    continue
                image_bytes: bytes = image.read_bytes()
                try:
                    with Image.open(BytesIO(image_bytes), formats=["JPEG"]) as jpeg:
                        jpeg.load()
                except (OSError, Image.DecompressionBombError):
                    continue
                (staging / "art" / image.name).write_bytes(image_bytes)
        (staging / "content.json").write_text(
            dataset.model_dump_json(indent=2), encoding="utf-8"
        )
        (staging / "lesson-schema.json").write_text(
            json.dumps(LessonDocument.model_json_schema(), indent=2), encoding="utf-8"
        )
        (staging / "schema.json").write_text(
            json.dumps(Dataset.model_json_schema(), indent=2), encoding="utf-8"
        )
        (staging / "findings.json").write_text(
            json.dumps([finding.model_dump() for finding in findings or []], indent=2),
            encoding="utf-8",
        )
        publication: StudyBundle = (study or StudyBundle()).model_copy(deep=True)
        if study:
            guides: dict[str, Guide] = {g.id: g for g in dataset.guides}
            source_ids: set[str] = {s.id for s in dataset.sources}
            referenced: set[str] = {aid for g in dataset.guides for aid in g.advice_ids}
            if any(
                a.id not in referenced or a.status != "reviewed"
                for a in publication.advice
            ):
                raise ValueError("Unreachable or unreviewed study advice")
            Evidence(advice=publication.advice).check_references(
                dataset, projection=True
            )
            key: str
            value: Classification
            publication.classifications = {}
            for key, value in study.classifications.items():
                owner: Guide | None = guides.get(value.parent_id or "")
                target = redirects.get(key, key)
                if (
                    not owner
                    or key not in originals
                    or owner.deck_ids is not None
                    and target not in owner.deck_ids
                    or value.variant_id != originals[key].variant_id
                    or value.override
                    and not set(value.override.citations) <= source_ids
                    or target in publication.classifications
                    and publication.classifications[target] != value
                ):
                    raise ValueError(f"{key}: invalid study classification")
                publication.classifications[target] = value
            denominators: dict[tuple[str, str, str], int] = {}
            sample: ZoneSample
            for sample in study.samples:
                owner = guides.get(sample.guide_id)
                scope: tuple[str, str, str] = (
                    sample.guide_id,
                    sample.variant_id,
                    sample.zone,
                )
                if (
                    not owner
                    or sample.variant_id not in {v.id for v in owner.variants}
                    or sample.cutoff != owner.as_of
                    or scope in denominators
                    or sample.denominator < 0
                ):
                    raise ValueError("Invalid study sample scope or count")
                denominators[scope] = sample.denominator
            row: Inclusion
            for row in study.usage:
                if (
                    denominators.get((row.guide_id, row.variant_id, row.zone))
                    != row.denominator
                    or row.cutoff != guides[row.guide_id].as_of
                    or not 0 < row.numerator <= row.denominator
                ):
                    raise ValueError("Invalid study inclusion scope or counts")
        (staging / "study.json").write_text(
            publication.model_dump_json(indent=2), encoding="utf-8"
        )
        (staging / "study-schema.json").write_text(
            json.dumps(StudyBundle.model_json_schema(), indent=2), encoding="utf-8"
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
