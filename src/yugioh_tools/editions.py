"""Explicit local publication and offline reads of immutable meta editions."""

import fcntl
import json
import os
from datetime import UTC, date, datetime, timedelta
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Annotated, Any, Literal, Self

from pydantic import AwareDatetime, Field, model_validator

from yugioh_tools.evidence import Advice, Review, Text
from yugioh_tools.handtraps import NoEffectiveBanlist, active_banlist
from yugioh_tools.meta import (
    Citation,
    FrozenCard,
    Matchup,
    MetaCandidate,
    Observation,
    check_public,
    collection_end,
    known_at,
    observation_usage,
    rank_sample,
    prepare_meta,
    public_url,
)
from yugioh_tools.models import Record, Source

Kind = Literal["release", "correction", "backfill"]
Revision = Annotated[int, Field(strict=True, gt=0)]
EditionId = Annotated[
    str,
    Field(
        pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}--[0-9]{4}-[0-9]{2}-[0-9]{2}--r[1-9][0-9]*$"
    ),
]
Digest = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]


def unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    fields: dict[str, Any] = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError("Duplicate JSON key")
    return fields


def content_digest(payload: dict[str, object]) -> str:
    encoded: str = json.dumps(
        payload,
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    )
    return sha256(encoded.encode("utf-8")).hexdigest()


class FinishCoverage(Record):
    effective: date
    cutoff: date
    complete: bool = Field(strict=True)
    count: int = Field(strict=True, gt=0)
    sha256: Digest


def reviewed_candidate(root: Path, cutoff: date) -> MetaCandidate:
    research: Path = root / "research"
    manifest: Path = research / "finishes-coverage.json"
    path: Path = research / "finishes.json"
    raw: bytes = path.read_bytes() if path.exists() else b"[]"
    candidate: MetaCandidate = prepare_meta(root, cutoff, finish_bytes=raw)
    count: int = len(json.loads(raw, object_pairs_hook=unique_object))
    if count or manifest.exists():
        if not manifest.is_file():
            raise ValueError("Missing reviewed finish coverage")
        coverage: FinishCoverage = FinishCoverage.model_validate(
            json.loads(manifest.read_bytes(), object_pairs_hook=unique_object)
        )
        end: date = collection_end(root, candidate.effective, cutoff)
        if (
            not coverage.complete
            or coverage.effective != candidate.effective
            or coverage.cutoff != end
            or (
                candidate.report is not None
                and candidate.report.collection_cutoff != end
            )
            or (end != cutoff and not candidate.report)
            or coverage.sha256 != sha256(raw).hexdigest()
            or coverage.count != count
            or coverage.count != len(candidate.observations)
        ):
            raise ValueError(
                "Reviewed finish coverage does not match the promoted sample"
            )
    return candidate


class PublicationRequest(Record):
    candidate: MetaCandidate
    digest: Digest
    revision: Revision = 1
    kind: Kind = "release"
    previous_id: EditionId | None = None
    changes: str = ""
    review: Review | None = None


class EditionEntry(Record):
    id: EditionId
    effective: date
    cutoff: date
    published_at: AwareDatetime
    revision: Revision
    kind: Kind
    previous_id: EditionId | None
    changes: Text
    digest: Digest


class MetaIndex(Record):
    current_id: EditionId | None = None
    stale: bool = False
    editions: list[EditionEntry] = Field(default_factory=list)


class MetaEdition(MetaCandidate, EditionEntry):
    schema_version: Literal[1]
    method_version: Literal[1]
    source_version: Digest
    banlist_digest: Digest
    review: Review

    @model_validator(mode="after")
    def validate_snapshot(self) -> Self:
        payload: dict[str, object] = self.model_dump(mode="json", exclude={"digest"})
        if (
            content_digest(payload) != self.digest
            or content_digest(
                self.model_dump(mode="json", include=set(MetaCandidate.model_fields))
            )
            != self.source_version
        ):
            raise ValueError("Edition digest mismatch")
        if self.id != f"{self.effective}--{self.cutoff}--r{self.revision}":
            raise ValueError("Edition ID mismatch")
        if (
            self.published_at.utcoffset() != timedelta(0)
            or self.published_at > datetime.now(UTC)
            or not self.effective
            <= self.cutoff
            <= self.review.checked
            <= self.published_at.date()
            or self.banlist_retrieved > self.cutoff
        ):
            raise ValueError("Invalid publication, review or evidence dates")
        check_public(self.model_dump(mode='json'))
        if (
            not self.methods
            or not (self.advice or self.observations)
            or not public_url(self.banlist_source)
        ):
            raise ValueError("Missing evidence or methods")
        sources: dict[str, Citation] = {s.id: s for s in self.citations}
        tips: dict[str, Advice] = {a.id: a for a in self.advice}
        cards: dict[int, FrozenCard] = {c.id: c for c in self.cards}
        if (
            len(sources) != len(self.citations)
            or len(tips) != len(self.advice)
            or len(cards) != len(self.cards)
            or len({m.id for m in self.matchups}) != len(self.matchups)
            or len({o.id for o in self.observations}) != len(self.observations)
        ):
            raise ValueError("Duplicate evidence ID")
        source: Citation
        for source in self.citations:
            Source.model_validate(source, from_attributes=True)
            if (
                source.url != public_url(source.url)
                or source.retrieved > self.cutoff
                or source.source_date
                and source.source_date > self.cutoff
            ):
                raise ValueError("Invalid public citation")
        refs: set[str] = set(self.review.citations)
        group: Matchup
        linked: set[str] = set()
        for group in self.matchups:
            if not group.advice_ids or len(set(group.advice_ids)) != len(
                group.advice_ids
            ):
                raise ValueError("Empty or repeated matchup advice")
            aid: str
            for aid in group.advice_ids:
                if (
                    aid not in tips
                    or tips[aid].opponent_id != group.parent_id
                    or tips[aid].opponent_variant_id not in (None, group.variant_id)
                ):
                    raise ValueError("Invalid matchup reference")
                linked.add(aid)
        if (
            linked != tips.keys()
            or {cid for a in self.advice for cid in a.cards} != cards.keys()
        ):
            raise ValueError("Unresolved advice or card references")
        card: FrozenCard
        for card in self.cards:
            if (
                card.release.card != card.id
                or card.release.region != "TCG"
                or card.release.available > self.cutoff
                or card.release.source not in sources
                or sources[card.release.source].kind != "official"
            ):
                raise ValueError("Invalid frozen release")
            refs.add(card.release.source)
        tip: Advice
        for tip in self.advice:
            if (
                not tip.cards
                or tip.player_guide_id
                or tip.basis == "observed"
                or tip.status != "reviewed"
                or not tip.review
                or tip.region != "TCG"
                or tip.banlist != self.effective
                or not self.effective <= tip.review.checked <= self.cutoff
                or tip.valid_from > self.cutoff
                or tip.valid_until
                and tip.valid_until < self.cutoff
            ):
                raise ValueError("Unreviewed or inapplicable advice")
            refs.update(tip.citations + tip.review.citations)
            creators: set[str] = {
                s.creator_id or s.id
                for s in self.citations
                if s.id in tip.citations
                and s.kind == "creator"
                and (s.creator_id or tip.basis != "consensus")
            }
            if (
                not set(tip.creator_ids) <= creators
                or tip.basis == "expert"
                and not tip.creator_ids
                or tip.ruling_source
                and (
                    tip.ruling_source not in tip.citations
                    or tip.ruling_source not in tip.review.citations
                )
            ):
                raise ValueError("Invalid advice attribution")
        row: Observation
        for row in self.observations:
            if (
                not row.citations
                or not self.effective <= row.event_at.date() <= self.cutoff
                or row.players <= 8
                or not 1 <= row.placement <= 8
                or not row.main
                or row.variant_id
                and not row.parent_id
                or any(
                    not set(ids) <= set(row.main + row.extra + (row.side or []))
                    for ids in row.matched_cards.values()
                )
            ):
                raise ValueError("Invalid tournament observation")
            refs.update(row.citations)
            if row.exclusion:
                if row.exclusion.checked > self.cutoff or row.parent_id:
                    raise ValueError("Invalid exclusion")
                refs.update(row.exclusion.citations)
        if not refs <= sources.keys():
            raise ValueError("Unknown citation")
        if self.zone_usage != observation_usage(self.observations):
            raise ValueError("Invalid zone usage")
        if self.report:
            end: date = self.report.collection_cutoff
            if (
                not self.observations
                or not self.effective <= end <= self.cutoff
                or not self.report.collection_sha256
                or self.report.rules.checked > self.cutoff
                or any(
                    o.event_at.date() > end
                    or any(not known_at(sources[s], end) for s in o.citations)
                    for o in self.observations
                )
                or self.report
                != rank_sample(
                    sorted(
                        self.observations,
                        key=lambda o: (o.event_at, o.id),
                        reverse=True,
                    ),
                    self.effective,
                    end,
                    self.report.card_names,
                    self.report.rules,
                    self.report.collection_sha256,
                )
            ):
                raise ValueError("Invalid frozen ranking or collection window")
        return self


def archive(
    root: Path,
    on_date: date,
    extra: MetaEdition | None = None,
    staging: Path | None = None,
) -> MetaIndex:
    directory: Path = root / "meta/editions"
    if directory.parent.is_symlink() or directory.is_symlink():
        raise ValueError("Unsafe edition directory")
    records: list[MetaEdition] = [] if extra is None else [extra]
    path: Path
    if directory.exists():
        for path in directory.iterdir():
            if path.name.startswith(".pending-") and path.suffix == ".tmp":
                continue
            if path.is_symlink() or not path.is_file() or path.suffix != ".json":
                raise ValueError("Unsafe edition file")
            raw: bytes = path.read_bytes()
            payload: dict[str, Any] = json.loads(
                raw.decode("utf-8"), object_pairs_hook=unique_object
            )
            edition: MetaEdition = MetaEdition.model_validate(payload)
            if path.name != f"{edition.id}.json" or content_digest(
                payload
            ) != content_digest(edition.model_dump(mode="json")):
                raise ValueError("Invalid edition filename or payload")
            records.append(edition)
            if staging:
                (staging / path.name).write_bytes(raw)
    records.sort(key=lambda e: (e.effective, e.cutoff, e.revision))
    index: MetaIndex = MetaIndex()
    latest: MetaEdition | None = None
    previous: MetaEdition | None = None
    retrospective: bool = False
    statistical: bool = False
    for edition in records:
        if previous and (edition.effective, edition.cutoff) == (
            previous.effective,
            previous.cutoff,
        ):
            if (
                edition.revision == previous.revision
                or edition.kind != "correction"
                or edition.previous_id != previous.id
                or edition.published_at < previous.published_at
                or previous.observations
                and not edition.observations
            ):
                raise ValueError("Duplicate edition or invalid correction")
        else:
            if (
                edition.kind == "correction"
                or edition.previous_id is not None
                or edition.revision != 1
            ):
                raise ValueError("Invalid edition lineage")
            retrospective = edition.kind == "backfill"
        if not retrospective:
            if statistical and not edition.observations:
                raise ValueError(
                    "Cannot replace statistical evidence with an empty sample"
                )
            statistical = bool(edition.observations)
            if edition.cutoff <= on_date:
                latest = edition
        index.editions.append(
            EditionEntry.model_validate(
                edition.model_dump(include=set(EditionEntry.model_fields))
            )
        )
        previous = edition
    index.editions.reverse()
    if latest:
        index.current_id = latest.id
        try:
            index.stale = active_banlist(root, on_date).effective > latest.effective
        except NoEffectiveBanlist:
            index.stale = True
    return index


def edition_index(root: Path, on_date: date) -> MetaIndex:
    return archive(root, on_date)


def publish_edition(
    root: Path,
    candidate: MetaCandidate,
    *,
    revision: int,
    kind: Literal["release", "correction", "backfill"],
    previous_id: str | None,
    changes: str,
    review: Review,
    published_at: datetime,
) -> MetaEdition:
    if published_at.utcoffset() is None:
        raise ValueError("Publication requires a timezone")
    payload: dict[str, object] = candidate.model_dump(mode="json")
    reviewed_digest: str = content_digest(payload)
    fresh: MetaCandidate = reviewed_candidate(root, candidate.cutoff)
    if reviewed_digest != content_digest(fresh.model_dump(mode="json")):
        raise ValueError("Reviewed evidence changed; prepare and review again")
    payload.update(
        schema_version=1,
        method_version=1,
        source_version=reviewed_digest,
        id=f"{candidate.effective}--{candidate.cutoff}--r{revision}",
        revision=revision,
        kind=kind,
        previous_id=previous_id,
        changes=changes.strip(),
        review=Review.model_validate(review.model_dump()).model_dump(mode="json"),
        published_at=published_at.astimezone(UTC).isoformat().replace("+00:00", "Z"),
    )
    edition: MetaEdition = MetaEdition.model_validate(
        dict(payload, digest=content_digest(payload))
    )
    # Lock the stable data directory inode, shared even by the first two publishers.
    lock: int = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX)
        archive(root, published_at.date(), extra=edition)
        directory: Path = root / "meta/editions"
        directory.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(
            dir=directory, prefix=".pending-", suffix=".tmp", delete_on_close=False
        ) as temporary:
            temporary.write(edition.model_dump_json(indent=2).encode("utf-8"))
            temporary.close()
            os.link(temporary.name, directory / f"{edition.id}.json")
    finally:
        os.close(lock)
    return edition
