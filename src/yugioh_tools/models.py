from __future__ import annotations

from datetime import date
from typing import Annotated, Literal, Self
from pydantic import BaseModel, ConfigDict, Field, model_validator

Passcode = Annotated[int, Field(strict=True, ge=0, le=4294967295)]


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Finding(Record):
    severity: Literal["warning", "error"] = "warning"
    code: str
    record_id: str
    message: str


class Source(Record):
    id: str
    title: str
    kind: Literal[
        "creator", "tournament", "card-text", "official", "reference", "inference"
    ]
    url: str | None = None
    path: str | None = None
    retrieved: date = Field(default_factory=date.today)
    source_date: date | None = None
    sha256: str | None = None
    start_line: int | None = None
    end_line: int | None = None
    notes: str = ""


class Card(Record):
    id: Passcode
    name: str
    text: str = ""
    alias_of: Passcode | None = None
    aliases: list[str] = Field(default_factory=list)
    card_type: str = ""
    attribute: str | None = None
    level: int | None = None
    stat_kind: Literal["level", "rank", "link"] | None = None
    art: str | None = None
    resolution: Literal["resolved", "unknown"] = "resolved"
    sources: list[str] = Field(default_factory=list)


class Deck(Record):
    id: str = "imported"
    title: str = "Imported deck"
    main: list[Passcode] = Field(default_factory=list)
    extra: list[Passcode] = Field(default_factory=list)
    side: list[Passcode] = Field(default_factory=list)
    sources: list[str] = Field(default_factory=list)
    variant: str = "unknown"
    format: Literal["TCG Advanced", "unverified"] = "unverified"
    event: str | None = None
    player: str | None = None
    event_date: date | None = None
    banlist: str | None = None
    notes: str = ""
    findings: list[Finding] = Field(default_factory=list)


class Requirement(Record):
    cards: list[Passcode] = Field(default_factory=list)
    count: int = Field(default=0, ge=0, le=60)
    kind: Literal["any", "monster", "spell-trap", "power-patron"] = "any"
    exclude: list[Passcode] = Field(default_factory=list)
    description: str = ""


class Step(Record):
    id: str
    action: str
    cards: list[Passcode] = Field(default_factory=list)
    phase: str = "Engine"
    explanation: str = ""
    costs: list[str] = Field(default_factory=list)
    effects_used: list[str] = Field(default_factory=list)
    locks_added: list[str] = Field(default_factory=list)
    locks_removed: list[str] = Field(default_factory=list)
    zone: str | None = None
    from_zone: str | None = None
    summon_events: int | None = None
    monsters_summoned: int | None = None
    state: dict[str, list[str]] | None = None
    citations: list[str] = Field(default_factory=list)


class Branch(Record):
    id: str
    source: str
    target: str
    condition: str
    category: Literal[
        "choice", "interruption", "additional-card", "prerequisite", "continue"
    ] = "continue"
    requirements: list[Requirement] = Field(default_factory=list)


class Outcome(Record):
    id: str
    step: str
    board: list[Passcode] = Field(default_factory=list)
    resources: list[str] = Field(default_factory=list)
    locks: list[str] = Field(default_factory=list)
    usage: str
    follow_up: str


class Combo(Record):
    id: str
    title: str
    variant: str
    direction: Literal["first", "second", "turn-zero", "either"] = "first"
    starters: list[Passcode] = Field(default_factory=list)
    requirements: list[Requirement] = Field(default_factory=list)
    deck_requirements: dict[str, list[Passcode]] = Field(default_factory=dict)
    deck_targets: list[Passcode] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    entry: str
    steps: list[Step]
    branches: list[Branch] = Field(default_factory=list)
    outcomes: list[Outcome]
    citations: list[str] = Field(default_factory=list)
    review: Literal["draft", "source-checked", "card-text-checked", "disputed"] = (
        "draft"
    )
    review_notes: str = ""
    legality: Literal["unverified", "historical", "current"] = "unverified"
    warnings: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_graph(self) -> Self:
        ids: list[str] = [step.id for step in self.steps]
        if len(ids) != len(set(ids)) or self.entry not in ids:
            raise ValueError("Duplicate step ID or missing entry")
        if len({edge.id for edge in self.branches}) != len(self.branches):
            raise ValueError("Duplicate branch ID")
        if not self.outcomes or len({o.id for o in self.outcomes}) != len(
            self.outcomes
        ):
            raise ValueError("Missing or duplicate outcomes")
        graph: dict[str, list[str]] = {key: [] for key in ids}
        edge: Branch
        for edge in self.branches:
            if edge.source not in graph or edge.target not in graph:
                raise ValueError("Unknown branch destination")
            graph[edge.source].append(edge.target)
        seen: set[str] = set()
        active: set[str] = set()
        stack: list[tuple[str, bool]] = [(self.entry, False)]
        while stack:
            node: str
            exiting: bool
            node, exiting = stack.pop()
            if exiting:
                active.remove(node)
                seen.add(node)
                continue
            if node in active:
                raise ValueError("Combo graph contains a cycle")
            if node in seen:
                continue
            active.add(node)
            stack.append((node, True))
            stack.extend((target, False) for target in reversed(graph[node]))
        if seen != set(ids):
            raise ValueError("Unreachable combo steps")
        terminals: set[str] = {key for key, targets in graph.items() if not targets}
        if {outcome.step for outcome in self.outcomes} != terminals:
            raise ValueError(
                "Every terminal needs an outcome, and outcomes must be terminal"
            )
        if self.review in ("source-checked", "card-text-checked"):
            if not self.citations or any(not step.citations for step in self.steps):
                raise ValueError("Reviewed routes require citations on every step")
        return self


class Section(Record):
    id: str
    title: str
    body: str
    cards: list[Passcode] = Field(default_factory=list)
    citations: list[str] = Field(default_factory=list)


class EngineGroup(Record):
    title: str
    description: str
    cards: list[Passcode] = Field(default_factory=list)


class Guide(Record):
    id: str
    title: str
    subtitle: str = ""
    intro: str = ""
    hero_cards: list[Passcode] = Field(default_factory=list)
    engine_groups: list[EngineGroup] = Field(default_factory=list)
    pathway: list[EngineGroup] = Field(default_factory=list)
    evidence_notes: list[str] = Field(default_factory=list)
    version: str = "1"
    format: Literal["TCG Advanced"] = "TCG Advanced"
    as_of: date = date(2026, 10, 28)
    banlist: str = "2026-10-19"
    warnings: list[str] = Field(default_factory=list)
    sections: list[Section] = Field(default_factory=list)
    combos: list[Combo] = Field(default_factory=list)


class Dataset(Record):
    schema_version: Literal["1"] = "1"
    cards: list[Card] = Field(default_factory=list)
    sources: list[Source] = Field(default_factory=list)
    decks: list[Deck] = Field(default_factory=list)
    guides: list[Guide] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_references(self) -> Self:
        group: list
        for group in (self.cards, self.sources, self.decks, self.guides):
            if len({record.id for record in group}) != len(group):
                raise ValueError("Duplicate record IDs")
        sources: set[str] = {source.id for source in self.sources}
        cards: dict[int, Card] = {card.id: card for card in self.cards}
        references: list[str] = [sid for card in self.cards for sid in card.sources]
        references.extend(sid for deck in self.decks for sid in deck.sources)
        guide: Guide
        for guide in self.guides:
            if len({combo.id for combo in guide.combos}) != len(guide.combos):
                raise ValueError("Duplicate combo IDs")
            references.extend(
                sid for section in guide.sections for sid in section.citations
            )
            if any(
                cid not in cards
                for cid in guide.hero_cards
                + [
                    cid
                    for group in guide.engine_groups + guide.pathway
                    for cid in group.cards
                ]
            ):
                raise ValueError("Unknown presentation card reference")
            if any(
                cid not in cards for section in guide.sections for cid in section.cards
            ):
                raise ValueError("Unknown section card reference")
            combo: Combo
            for combo in guide.combos:
                references.extend(combo.citations)
                references.extend(sid for step in combo.steps for sid in step.citations)
                required: list[int] = (
                    combo.starters
                    + [cid for step in combo.steps for cid in step.cards]
                    + [cid for outcome in combo.outcomes for cid in outcome.board]
                )
                required.extend(
                    cid
                    for requirement in combo.requirements
                    for cid in requirement.cards
                )
                required.extend(
                    cid
                    for branch in combo.branches
                    for requirement in branch.requirements
                    for cid in requirement.cards
                )
                if not set(combo.deck_requirements) <= {"main", "extra", "side"}:
                    raise ValueError("Invalid deck prerequisite section")
                required.extend(
                    cid for values in combo.deck_requirements.values() for cid in values
                )
                required.extend(combo.deck_targets)
                if any(cid not in cards for cid in required):
                    raise ValueError(f"Unknown card reference in {combo.id}")
                if combo.review in ("source-checked", "card-text-checked") and any(
                    cards[cid].resolution != "resolved" for cid in required
                ):
                    raise ValueError("Reviewed route has unresolved cards")
        if any(sid not in sources for sid in references):
            raise ValueError("Unknown source reference")
        return self


class BanlistEntry(Record):
    card_type: str
    name: str
    advanced: str
    traditional: str
    remarks: str
    effective: date


class BanlistSnapshot(Record):
    effective: date
    retrieved: date
    source: str
    entries: list[BanlistEntry]


class UsageRow(Record):
    card: int
    decks: int
    inclusion_rate: float
    copies: dict[int, int]


class UsageReport(Record):
    kind: Literal["local-sample", "provider-reported"] = "local-sample"
    denominator: int
    format: str | None
    variant: str | None
    start: date | None
    end: date | None
    rows: list[UsageRow]
    limitations: str = "Top-placing sampled lists only; not participation, win rate, or a representative meta estimate."
