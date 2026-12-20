"""Composition signals, independent of provider labels and tournament eligibility."""

from typing import Literal, Self

from pydantic import Field, model_validator

from yugioh_tools.evidence import Review, Text
from yugioh_tools.models import Deck, Passcode, Record, RouteId

Zone = Literal["main", "extra"]


class Quorum(Record):
    zone: Zone
    cards: set[Passcode]
    memberships: set[int] = Field(default_factory=set)
    minimum: int = Field(ge=1)


class Signature(Record):
    citation: Text
    anchor_zone: Zone
    anchors: set[Passcode] = Field(min_length=1)
    corroboration: list[Quorum] = Field(min_length=1)
    exclude: set[Passcode] = Field(default_factory=set)

    def match(
        self, zones: dict[Zone, set[int]], memberships: dict[int, list[int]]
    ) -> list[int]:
        if not self.anchors <= zones[self.anchor_zone] or any(
            self.exclude & zone for zone in zones.values()
        ):
            return []
        evidence: set[int] = self.anchors.copy()
        # Each required slot needs its own card. Move earlier assignments when
        # a later quorum needs a card that the earlier one can do without.
        owner: dict[int, set[int]] = {}

        def assign(candidates: set[int], visited: set[int]) -> bool:
            cid: int
            for cid in candidates:
                if cid in visited:
                    continue
                visited.add(cid)
                if cid not in owner or assign(owner[cid], visited):
                    owner[cid] = candidates
                    return True
            return False

        group: Quorum
        for group in self.corroboration:
            hits: set[int] = {
                cid
                for cid in zones[group.zone] - self.anchors
                if cid in group.cards
                or group.memberships.intersection(memberships.get(cid, []))
            }
            if len(hits) < group.minimum or not all(
                assign(hits, set()) for _ in range(group.minimum)
            ):
                return []
            evidence.update(hits)
        return sorted(evidence)


class Adjudication(Record):
    main: list[Passcode] = Field(min_length=1)
    extra: list[Passcode]
    parent_id: RouteId
    variant_id: RouteId
    review: Review


class RuleSet(Record):
    version: Text
    cores: dict[RouteId, Signature]
    packages: dict[RouteId, Signature]
    # Within each parent, keys are sorted package IDs joined by '+'.
    variants: dict[RouteId, dict[str, RouteId]]
    overrides: list[Adjudication] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_evidence_keys(self) -> Self:
        if "override" in self.cores or "override" in self.packages:
            raise ValueError("Rule ID 'override' is reserved for adjudication evidence")
        shared: set[str] = self.cores.keys() & self.packages.keys()
        if shared:
            raise ValueError(
                f"Core and package IDs overlap: {', '.join(sorted(shared))}"
            )
        return self


class Classification(Record):
    parent_id: str | None
    variant_id: str | None
    tags: list[str]
    matched_cards: dict[str, list[int]]
    rule_version: str
    override: Review | None


def classify(
    deck: Deck, rules: RuleSet, memberships: dict[int, list[int]]
) -> Classification:
    zones: dict[Zone, set[int]] = {"main": set(deck.main), "extra": set(deck.extra)}
    cores: dict[str, list[int]] = {
        key: hits
        for key, rule in rules.cores.items()
        if (hits := rule.match(zones, memberships))
    }
    packages: dict[str, list[int]] = {
        key: hits
        for key, rule in rules.packages.items()
        if (hits := rule.match(zones, memberships))
    }
    parent: str | None = next(iter(cores)) if len(cores) == 1 else None
    tags: list[str] = sorted(packages)
    variant: str | None = (
        rules.variants.get(parent, {}).get("+".join(tags)) if parent and tags else None
    )
    evidence: dict[str, list[int]] = cores | packages
    review: Review | None = None
    decisions: list[Adjudication] = [
        item
        for item in rules.overrides
        if item.parent_id in cores
        and sorted(deck.main) == sorted(item.main)
        and sorted(deck.extra) == sorted(item.extra)
    ]
    if len(decisions) == 1:
        decision: Adjudication = decisions[0]
        parent, variant, review = (
            decision.parent_id,
            decision.variant_id,
            decision.review,
        )
        evidence["override"] = sorted(zones["main"] | zones["extra"])
    elif decisions:
        parent = variant = None
    return Classification(
        parent_id=parent,
        variant_id=variant,
        tags=tags,
        matched_cards=evidence,
        rule_version=rules.version,
        override=review,
    )
