"""Optional, explicitly authored replay contracts; workbooks do not own these records."""

from datetime import date
from pathlib import Path
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator
from yugioh_tools.models import Dataset, Guide, Combo, Branch, BanlistSnapshot


class ReplayRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Instance(ReplayRecord):
    id: str
    card_id: int | None = None
    owner: Literal["player", "opponent"] = "player"
    zone: str
    position: Literal["attack", "defense", "set", "faceup"] = "faceup"
    known: bool = True
    host: str | None = None


class Change(ReplayRecord):
    instance: str
    zone: str
    position: Literal["attack", "defense", "set", "faceup"] = "faceup"
    host: str | None = None


class Effect(ReplayRecord):
    id: str
    label: str
    kind: Literal["search", "place", "summon", "manual", "ash", "droll"] = "manual"
    moves: list[Change] = Field(default_factory=list)
    facts: list[str] = Field(default_factory=list)
    target: str | None = None
    negated: bool = False
    manual: bool = False


class BoardState(ReplayRecord):
    instances: list[Instance] = Field(default_factory=list)
    facts: list[str] = Field(default_factory=list)
    chain: list[Effect] = Field(default_factory=list)
    window: Literal["none", "response", "after-add", "resolving"] = "none"
    added: bool = False
    after_add: bool = False
    log: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def unique_instances(self) -> Self:
        ids: list[str] = [item.id for item in self.instances]
        if len(ids) != len(set(ids)):
            raise ValueError("Duplicate instance ID")
        item: Instance
        slots: set[str] = set()
        for item in self.instances:
            if item.zone.startswith(
                (
                    "player:m",
                    "opponent:m",
                    "player:s",
                    "opponent:s",
                    "emz:",
                    "player:field",
                    "opponent:field",
                )
            ):
                if item.zone not in FIELD_ZONES or item.zone in slots:
                    raise ValueError("Invalid or occupied slot")
                slots.add(item.zone)
            elif item.zone not in PILE_ZONES and item.zone != "material":
                raise ValueError("Invalid zone")
            if item.zone == "material" and (
                item.host not in ids
                or item.host == item.id
                or not any(
                    host.id == item.host and host.zone in FIELD_ZONES
                    for host in self.instances
                )
            ):
                raise ValueError("Invalid material host")
        return self


FIELD_ZONES: set[str] = {
    f"{side}:{kind}{slot}"
    for side in ("player", "opponent")
    for kind in ("m", "s")
    for slot in range(1, 6)
} | {"emz:1", "emz:2", "player:field", "opponent:field"}
PILE_ZONES: set[str] = {
    f"{side}:{kind}"
    for side in ("player", "opponent")
    for kind in ("hand", "deck", "extra", "gy", "banished")
}


class ReplayAction(ReplayRecord):
    id: str
    actor: str | None = None
    label: str
    kind: Literal[
        "move", "activate", "resolve", "pass", "fact", "position", "attach", "detach"
    ]
    moves: list[Change] = Field(default_factory=list)
    facts: list[str] = Field(default_factory=list)
    requires: list[str] = Field(default_factory=list)
    effect: Effect | None = None
    costs: list[Change] = Field(default_factory=list)
    conditions: list["Condition"] = Field(default_factory=list)
    typed_cost: bool = False
    manual: bool = False


class Condition(ReplayRecord):
    card_id: int | None = None
    zone: str | None = None
    count: int = Field(default=1, ge=1)
    fact: str | None = None
    position: str | None = None
    host_card: int | None = None
    absent: bool = False

    @model_validator(mode="after")
    def meaningful(self) -> Self:
        if not self.fact and (self.card_id is None or self.zone is None):
            raise ValueError("Empty checkpoint condition")
        return self


class Checkpoint(ReplayRecord):
    id: str
    conditions: list[Condition]

    @model_validator(mode="after")
    def nonempty(self) -> Self:
        if not self.conditions:
            raise ValueError("Empty checkpoint")
        return self


class ReplayEdge(ReplayRecord):
    id: str
    source: str
    target: str
    requires: list[str] = Field(default_factory=list)
    actions: list[ReplayAction] = Field(min_length=1)


class ReplayDefinition(ReplayRecord):
    id: str
    guide_id: str
    combo_id: str
    title: str
    coverage: str
    sources: list[str] = Field(default_factory=list)
    opening: BoardState
    nodes: list[Checkpoint]
    edges: list[ReplayEdge]

    @model_validator(mode="after")
    def graph(self) -> Self:
        nodes: set[str] = {node.id for node in self.nodes}
        if len(nodes) != len(self.nodes) or len(
            {edge.id for edge in self.edges}
        ) != len(self.edges):
            raise ValueError("Duplicate graph ID")
        reached: set[str] = set()
        active: set[str] = set()

        def visit(node: str) -> None:
            edge: ReplayEdge
            if node in active:
                raise ValueError("Cyclic replay")
            if node in reached:
                return
            active.add(node)
            for edge in self.edges:
                if edge.source == node:
                    if edge.target not in nodes:
                        raise ValueError("Unknown checkpoint")
                    visit(edge.target)
            active.remove(node)
            reached.add(node)

        visit("start")
        if reached != nodes | {"start"} or any(
            edge.source not in reached for edge in self.edges
        ):
            raise ValueError("Unreachable checkpoint")
        return self


class HandtrapEntry(ReplayRecord):
    id: int
    name: str
    text: str
    art: str | None = None
    limit: int = Field(default=3, ge=0, le=3)


class UsageCount(ReplayRecord):
    id: int
    main: int
    side: int
    either: int


class UsageSnapshot(ReplayRecord):
    banlist: str
    retrieved: str
    sample_size: int
    missing_side: int
    dates: list[str]
    sources: list[str]
    list_ids: list[str] = Field(default_factory=list)
    counts: list[UsageCount]


class ReplayBundle(ReplayRecord):
    replays: list[ReplayDefinition] = Field(default_factory=list)
    catalogue: list[HandtrapEntry] = Field(default_factory=list)
    banlist: str = ""
    usage: UsageSnapshot | None = None


def load_replays(root: Path, dataset: Dataset) -> ReplayBundle:
    bundle: ReplayBundle = ReplayBundle(
        replays=[
            ReplayDefinition.model_validate_json(path.read_text())
            for path in sorted((root / "replays").glob("*.json"))
        ]
    )
    if len({(r.guide_id, r.combo_id) for r in bundle.replays}) != len(
        bundle.replays
    ) or len({r.id for r in bundle.replays}) != len(bundle.replays):
        raise ValueError("Duplicate replay")
    replay: ReplayDefinition
    for replay in bundle.replays:
        guide: Guide | None = next(
            (guide for guide in dataset.guides if guide.id == replay.guide_id), None
        )
        combo: Combo | None = (
            next((combo for combo in guide.combos if combo.id == replay.combo_id), None)
            if guide
            else None
        )
        if combo is None:
            raise ValueError(f"Unknown replay combo: {replay.id}")
        if {n.id for n in replay.nodes} - {s.id for s in combo.steps}:
            raise ValueError("Unknown replay step")
        if {e.id for e in replay.edges if e.source != "start"} - {
            b.id for b in combo.branches
        }:
            raise ValueError("Unknown replay branch")
        branches: dict[str, Branch] = {b.id: b for b in combo.branches}
        if any(
            e.target != combo.entry
            if e.source == "start"
            else (e.source, e.target) != (branches[e.id].source, branches[e.id].target)
            for e in replay.edges
        ):
            raise ValueError("Replay topology differs from authored combo")
        cards: set[int] = {c.id for c in dataset.cards}
        conditions: list[Condition] = [
            c for n in replay.nodes for c in n.conditions
        ] + [c for e in replay.edges for a in e.actions for c in a.conditions]
        if any(
            c.card_id is not None
            and c.card_id not in cards
            or c.host_card is not None
            and c.host_card not in cards
            for c in conditions
        ):
            raise ValueError("Unknown condition card")
        if set(replay.sources) - {s.id for s in dataset.sources}:
            raise ValueError(f"{replay.id}: unknown replay source")
        source_kinds: set[str] = {
            source.kind
            for source in dataset.sources
            if source.id in replay.sources and (source.url or source.path)
        }
        if (
            "creator" not in source_kinds
            or not source_kinds.intersection({"card-text", "official"})
            or combo.review != "card-text-checked"
            or combo.legality != "current"
            or not combo.review_notes.strip()
        ):
            raise ValueError(
                f"{replay.id}: missing publication provenance; expected cited "
                "demonstration and card-text evidence, current legality, and card-text review notes"
            )
        if any(
            i.card_id is not None and i.card_id not in cards
            for i in replay.opening.instances
        ):
            raise ValueError("Unknown replay card")
        ids: set[str] = {i.id for i in replay.opening.instances}
        if any(
            a.actor is not None and a.actor not in ids
            for e in replay.edges
            for a in e.actions
        ):
            raise ValueError("Unknown action actor")
        if any(
            move.instance not in ids
            for edge in replay.edges
            for action in edge.actions
            for move in action.moves
            + action.costs
            + (action.effect.moves if action.effect else [])
        ):
            raise ValueError("Unknown action instance")
    if (root / "handtraps/catalogue.json").exists():
        from yugioh_tools.handtraps import active_banlist, load_handtraps

        snapshot: BanlistSnapshot = active_banlist(root, date.today())
        bundle.banlist = snapshot.effective.isoformat()
        bundle.catalogue = load_handtraps(root, snapshot, date.today())
        usage_path: Path = root / "handtraps/usage.json"
        if usage_path.exists():
            usage: UsageSnapshot = UsageSnapshot.model_validate_json(
                usage_path.read_text()
            )
            if usage.banlist == bundle.banlist:
                bundle.usage = usage
    return bundle
