"""Reviewed teaching and release attestations, separate from workbook content."""

import json
from datetime import date
from pathlib import Path
from typing import Annotated, Literal, Self
from urllib.parse import SplitResult, parse_qs, urlsplit

from pydantic import Field, StringConstraints, model_validator

from yugioh_tools.models import Card, Dataset, Guide, Passcode, Record, RouteId, Source

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class Review(Record):
    reviewer: Text
    checked: date
    citations: list[Text] = Field(min_length=1)
    reason: Text


class Release(Record):
    card: Passcode
    region: Text
    available: date
    source: Text


class Comparison(Record, frozen=True):
    """Reviewed matrix scope, independent of the wording of the explanation."""

    target: RouteId
    timing: RouteId
    answers: Literal["one", "two", "multiple", "any"]


class Advice(Record):
    id: RouteId
    opponent_id: RouteId
    opponent_variant_id: RouteId | None = None
    player_guide_id: RouteId | None = None
    player_variant_id: RouteId | None = None
    direction: Literal["first", "second", "turn-zero", "either"]
    window: Text
    trigger: Text
    cards: list[Passcode]
    action: Text
    rationale: Text
    caveat: str
    category: Literal["hand-trap", "board-breaker", "side", "matchup", "endboard"]
    rating: Literal["preferred", "situational", "low impact", "unknown"] | None = None
    comparison: Comparison | None = None
    ruling_source: RouteId | None = None
    basis: Literal["mechanic", "expert", "observed", "consensus"]
    citations: list[Text] = Field(min_length=1)
    creator_ids: list[RouteId] = Field(default_factory=list)
    banlist: date
    valid_from: date
    valid_until: date | None = None
    region: Text
    status: Literal["draft", "reviewed", "disputed"]
    review: Review | None = None

    @model_validator(mode="after")
    def check_claim(self) -> Self:
        if self.basis == "consensus" and len(set(self.creator_ids)) < 2:
            raise ValueError("Consensus needs two distinct creators")
        if self.status == "reviewed" and not self.review:
            raise ValueError("Reviewed advice needs a review")
        if self.status == "reviewed" and self.rating and not self.comparison:
            raise ValueError("Reviewed ratings require comparison conditions")
        if self.player_variant_id and not self.player_guide_id:
            raise ValueError("Player variant requires a guide")
        if (
            self.valid_from < self.banlist
            or self.valid_until
            and self.valid_until < self.valid_from
        ):
            raise ValueError("Invalid advice applicability dates")
        return self


class Evidence(Record):
    advice: list[Advice] = Field(default_factory=list)
    releases: list[Release] = Field(default_factory=list)
    study_exclusions: dict[RouteId, Review] = Field(default_factory=dict)

    def check_references(self, dataset: Dataset, *, projection: bool = False) -> None:
        cards: dict[int, Card] = {c.id: c for c in dataset.cards}
        sources: dict[str, Source] = {s.id: s for s in dataset.sources}
        guides: dict[str, Guide] = {g.id: g for g in dataset.guides}
        advice: dict[str, Advice] = {a.id: a for a in self.advice}
        if len(advice) != len(self.advice):
            raise ValueError("Duplicate advice IDs")
        identity: str
        review: Review
        for identity, review in self.study_exclusions.items():
            if (
                identity not in review.citations
                or not set(review.citations) <= sources.keys()
                or sources[identity].kind != "tournament"
            ):
                raise ValueError(f"{identity}: invalid study exclusion citation")
        release: Release
        for release in self.releases:
            source: Source | None = sources.get(release.source)
            if (
                release.card not in cards
                or cards[release.card].resolution != "resolved"
            ):
                raise ValueError("Unknown release card")
            url: SplitResult | None = urlsplit(source.url or "") if source else None
            if (
                not source
                or source.kind != "official"
                or not url
                or url.scheme != "https"
                or url.hostname
                not in {
                    "www.db.yugioh-card.com",
                    "www.yugioh-card.com",
                    "yugioh-card.com",
                    "www.konami.com",
                }
                or "/limited/" in url.path
            ):
                raise ValueError(
                    "Release requires an official Konami TCG availability citation"
                )
        tip: Advice
        for tip in self.advice:
            if any(
                cid not in cards or cards[cid].resolution != "resolved"
                for cid in tip.cards
            ):
                raise ValueError(f"{tip.id}: unresolved advice card")
            if (
                not set(tip.citations + (tip.review.citations if tip.review else []))
                <= sources.keys()
            ):
                raise ValueError(f"{tip.id}: unknown citation")
            cited: list[Source] = [sources[sid] for sid in tip.citations]
            creators: set[str] = {
                s.creator_id or s.id
                for s in cited
                if s.kind == "creator" and (s.creator_id or tip.basis != "consensus")
            }
            if (
                not set(tip.creator_ids) <= creators
                or tip.basis == "expert"
                and not tip.creator_ids
            ):
                raise ValueError(
                    f"{tip.id}: creator attribution lacks a supporting citation"
                )
            if tip.ruling_source:
                ruling: Source | None = sources.get(tip.ruling_source)
                ruling_url: SplitResult = urlsplit(
                    ruling.url if ruling and ruling.url else ""
                )
                if not (
                    tip.basis == "mechanic"
                    and tip.cards
                    and ruling
                    and ruling.kind == "official"
                    and ruling_url.scheme == "https"
                    and ruling_url.netloc == "www.db.yugioh-card.com"
                    and ruling_url.path == "/yugiohdb/faq_search.action"
                    and "fid" in parse_qs(ruling_url.query)
                    and ruling.id in tip.citations
                    and tip.review
                    and ruling.id in tip.review.citations
                ):
                    raise ValueError(f"{tip.id}: unsupported mechanic ruling")
            elif tip.status == "reviewed" and tip.basis == "mechanic":
                if not tip.cards or not any(
                    s.id in cards[tip.cards[0]].sources
                    and s.kind in ("card-text", "official")
                    for s in cited
                ):
                    raise ValueError(f"{tip.id}: unsupported mechanic citation")
            if (
                tip.status == "reviewed"
                and tip.basis == "observed"
                and not any(s.kind == "tournament" for s in cited)
            ):
                raise ValueError(f"{tip.id}: unsupported observed citation")
            if tip.player_guide_id and tip.player_guide_id not in guides:
                raise ValueError(f"{tip.id}: unknown player guide")
            for gid, variant in [
                (tip.player_guide_id, tip.player_variant_id),
                (tip.opponent_id, tip.opponent_variant_id),
            ]:
                if (
                    gid in guides
                    and variant
                    and variant not in {v.id for v in guides[gid].variants}
                ):
                    raise ValueError(f"{tip.id}: unknown variant {variant}")
        guide: Guide
        for guide in dataset.guides:
            for aid in guide.advice_ids:
                if projection and aid not in advice:
                    continue  # Draft and disputed records stay in research.
                if aid not in advice or advice[aid].player_guide_id not in (
                    None,
                    guide.id,
                ):
                    raise ValueError(
                        f"{guide.id}: missing or out-of-scope advice {aid}"
                    )
                tip = advice[aid]
                if not tip.player_guide_id and tip.opponent_id != guide.id:
                    raise ValueError(f"{guide.id}: out-of-scope opponent advice {aid}")
                if tip.status == "reviewed" and (
                    tip.banlist.isoformat() != guide.banlist
                    or tip.valid_from > guide.as_of
                    or tip.valid_until
                    and tip.valid_until < guide.as_of
                    or tip.region not in ("TCG", guide.region)
                ):
                    raise ValueError(
                        f"{guide.id}: advice {aid} outside applicability window or region"
                    )


def load_evidence(
    root: Path, dataset: Dataset, *, include_exclusions: bool = True
) -> Evidence:
    tables: dict[str, object] = {}
    for name in ("advice", "releases", "study_exclusions"):
        if name == "study_exclusions" and not include_exclusions:
            continue
        path: Path = root / "research" / f"{name}.json"
        if path.exists():
            tables[name] = json.loads(path.read_text(encoding="utf-8"))
    evidence: Evidence = Evidence.model_validate(tables)
    evidence.check_references(dataset)
    return evidence
