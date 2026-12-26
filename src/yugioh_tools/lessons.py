"""Bounded, declarative lesson interchange format. Parsing does not verify a duel."""
import json
import math
from typing import Annotated, Literal, Self, Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Slug = Annotated[str, Field(min_length=1, max_length=64, pattern=r'^[a-z0-9]+(?:-[a-z0-9]+)*$')]
Text = Annotated[str, Field(max_length=2000)]


def has_text(value: str | None) -> bool:
    whitespace: str = '\u0009\u000a\u000b\u000c\u000d\u0020\u0085\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000'
    return bool(value) and any(char not in whitespace for char in value)


class Record(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True, serialize_by_alias=True)


class CardCopy(Record):
    id: Slug
    passcode: int = Field(ge=1, le=4294967295)


class Seat(Record):
    lp: int = Field(ge=1, le=999999)
    main: list[CardCopy] = Field(max_length=60)
    extra: list[CardCopy] = Field(max_length=15)
    opening: list[Slug] = Field(max_length=60)


class Setup(Record):
    player: Seat
    opponent: Seat
    first: Literal['player', 'opponent']
    seed: int = Field(ge=0, le=4294967295)
    seed_convention: Literal['ocgcore-u32-v1']
    draw_direction: Literal['first', 'last']
    draw_count: int = Field(ge=0, le=60)
    rules: Text


class Timing(Record):
    after: Slug | None = None
    event: Text
    occurrence: int = Field(ge=1, le=10000)
    turn: int = Field(ge=1, le=10000)
    phase: Text
    chain: int = Field(ge=0, le=64)


class Node(Record):
    id: Slug
    actor: Literal['player', 'opponent']
    action: Literal['activate', 'summon', 'set', 'pass', 'select', 'phase', 'other']
    copy_id: Slug | None = Field(default=None, validation_alias="copy", serialization_alias="copy")
    effect: str | None = Field(default=None, max_length=200)
    unresolved: str | None = Field(default=None, max_length=500)
    choices: list[Slug] = Field(default_factory=list, max_length=64)
    from_zone: str | None = Field(default=None, max_length=64)
    targets: list[Slug] = Field(default_factory=list, max_length=64)
    costs: list[Slug] = Field(default_factory=list, max_length=64)
    materials: list[Slug] = Field(default_factory=list, max_length=64)
    placement: str | None = Field(default=None, max_length=64)
    position: str | None = Field(default=None, max_length=64)
    timing: Timing | None = None
    catalog_locale: str | None = Field(default=None, max_length=32)
    catalog_revision: str | None = Field(default=None, max_length=128)
    note: Text = ''
    presentation: dict[str, str | int | float | bool | None] = Field(default_factory=dict, max_length=32)


class Edge(Record):
    id: Slug
    source: Slug
    target: Slug
    variants: list[Slug] = Field(min_length=1, max_length=64)
    kind: Literal['continuation', 'player_alternative', 'opponent']
    order: int = Field(ge=0, le=10000)
    label: Text = ''


class Variant(Record):
    id: Slug
    name: Text
    root: Slug
    watch_default: bool = False
    setup: Setup | None = None


class Prompt(Record):
    kind: Literal['command', 'chain', 'yes_no', 'option', 'cards', 'position', 'place', 'order', 'announce']
    options: list[Text] = Field(max_length=128)


class Start(Record):
    id: Slug
    name: Text
    node: Slug
    variant: Slug
    prefix: list[Slug] = Field(default_factory=list, max_length=2048)
    expected_prompt: Prompt | None = None


class Goal(Record):
    id: Slug
    node: Slug
    caption: Text
    kind: Literal['card_in_zone', 'event', 'life_points']
    value: Text
    seat: Literal['player', 'opponent'] | None = None
    zone: Literal['deck', 'extra', 'hand', 'monster', 'spell', 'graveyard', 'banished'] | None = None


class Graph(Record):
    revision: int = Field(ge=1)
    nodes: list[Node] = Field(min_length=1, max_length=512)
    edges: list[Edge] = Field(max_length=2048)
    variants: list[Variant] = Field(min_length=1, max_length=64)
    starts: list[Start] = Field(min_length=1, max_length=256)
    goals: list[Goal] = Field(max_length=512)


class Window(Record):
    turn: int = Field(ge=1, le=10000)
    phase: str = Field(min_length=1, max_length=64)
    after_event: str = Field(min_length=1, max_length=200)
    occurrence: int = Field(ge=1, le=10000)
    chain: int = Field(ge=0, le=64)


class Answer(Record):
    action: Literal['activate', 'summon', 'set', 'pass', 'select', 'phase', 'other']
    copy_id: Slug | None = Field(default=None, validation_alias='copy', serialization_alias='copy')
    effect: str | None = Field(default=None, max_length=200)
    targets: list[Slug] = Field(default_factory=list, max_length=64)
    costs: list[Slug] = Field(default_factory=list, max_length=64)
    materials: list[Slug] = Field(default_factory=list, max_length=64)
    zone: str | None = Field(default=None, max_length=64)
    position: str | None = Field(default=None, max_length=64)


class ZoneFact(Record):
    copy_id: Slug = Field(validation_alias='copy', serialization_alias='copy')
    seat: Literal['player', 'opponent']
    zone: Literal['deck', 'extra', 'hand', 'monster', 'spell', 'graveyard', 'banished']
    position: str = Field(min_length=1, max_length=64)


class Event(Record):
    kind: Literal['summon', 'activate', 'resolve', 'negate', 'move', 'phase', 'other']
    actor: Literal['player', 'opponent']
    copy_id: Slug | None = Field(default=None, validation_alias='copy', serialization_alias='copy')
    occurrence: int = Field(ge=1, le=10000)


class Checkpoint(Record):
    turn: int = Field(ge=1, le=10000)
    phase: str = Field(min_length=1, max_length=64)
    player_lp: int = Field(ge=0, le=999999)
    opponent_lp: int = Field(ge=0, le=999999)
    chain: int = Field(ge=0, le=64)
    expected_prompt: Prompt
    zones: list[ZoneFact] = Field(max_length=256)


class Outcome(Record):
    goal: Slug
    achieved: bool
    observation: str = Field(min_length=1, max_length=2000)


class RecordedDecision(Record):
    id: Slug
    node: Slug
    edge: Slug | None = None
    actor: Literal['player', 'opponent']
    action: Literal['activate', 'summon', 'set', 'pass', 'select', 'phase', 'other']
    window: Window
    prompt: Prompt
    choices: list[Answer] = Field(min_length=1, max_length=64)
    events: list[Event] = Field(max_length=128)
    outcomes: list[Outcome] = Field(max_length=128)
    checkpoint: Checkpoint


class PathOutcome(Record):
    result: Literal['achieved', 'failed']
    summary: str = Field(min_length=1, max_length=2000)


class RecordedPath(Record):
    variant: Slug
    setup: Setup
    outcome: PathOutcome
    decisions: list[RecordedDecision] = Field(min_length=1, max_length=2048)


class Hint(Record):
    node: Slug
    prefix: list[Slug] = Field(max_length=512)
    answers: list[Text] = Field(max_length=64)


class Recording(Record):
    graph_revision: int = Field(ge=1)
    engine_fingerprint: str = Field(pattern=r'^[0-9a-f]{64}$')
    paths: list[RecordedPath] = Field(min_length=1, max_length=64)


class LessonDocument(Record):
    format: Literal['ygolesson']
    version: Literal[1]
    id: Slug
    revision: int = Field(ge=1)
    title: Text
    objective: Text
    provenance: Text
    status: Literal['draft', 'playable']
    setup: Setup
    graph: Graph
    recording: Recording | None = None
    hints: list[Hint] = Field(default_factory=list, max_length=512)

    @model_validator(mode='before')
    @classmethod
    def bounded_numbers(cls, value: Any) -> Any:
        pending: list[Any] = [value]
        while pending:
            item: Any = pending.pop()
            if type(item) in (int, float) and (not math.isfinite(item) or abs(item) > 9007199254740991):
                raise ValueError('number exceeds interoperable range')
            if isinstance(item, dict):
                pending.extend(item.values())
            elif isinstance(item, list):
                pending.extend(item)
        return value

    @field_validator('version', mode='before')
    @classmethod
    def strict_version(cls, value: Any) -> Any:
        if type(value) is not int or value != 1:
            raise ValueError('version must be integer 1')
        return value

    @model_validator(mode='after')
    def validate_graph(self) -> Self:
        if any(n.action == 'activate' and not ((n.copy_id and has_text(n.effect)) or (has_text(n.unresolved))) for n in self.graph.nodes):
            raise ValueError('activation requires card and effect or unresolved intent')
        setups: list[Setup] = [self.setup] + [v.setup for v in self.graph.variants if v.setup is not None]
        for setup in setups:
            entries: list[CardCopy] = setup.player.main + setup.player.extra + setup.opponent.main + setup.opponent.extra
            if len({c.id for c in entries}) != len(entries):
                raise ValueError('duplicate card copy')
            for seat in (setup.player, setup.opponent):
                if len(set(seat.opening)) != len(seat.opening) or not set(seat.opening) <= {c.id for c in seat.main}:
                    raise ValueError('invalid opening copies')
        copies: list[CardCopy] = self.setup.player.main + self.setup.player.extra + self.setup.opponent.main + self.setup.opponent.extra
        copy_ids: set[str] = {c.id for setup in setups for seat in (setup.player, setup.opponent) for c in seat.main + seat.extra}
        for seat in (self.setup.player, self.setup.opponent):
            if len(set(seat.opening)) != len(seat.opening) or not set(seat.opening) <= {c.id for c in seat.main}:
                raise ValueError('invalid opening copies')
        nodes: dict[str, Node] = {n.id: n for n in self.graph.nodes}
        variants: dict[str, Variant] = {v.id: v for v in self.graph.variants}
        for entries in (self.graph.nodes, self.graph.edges, self.graph.variants, self.graph.starts, self.graph.goals):
            if len({entry.id for entry in entries}) != len(entries):
                raise ValueError('duplicate id')
        if any(n.copy_id is not None and n.copy_id not in copy_ids or n.timing is not None and n.timing.after is not None and n.timing.after not in nodes for n in nodes.values()):
            raise ValueError('missing node or copy')
        if any(not set(n.choices + n.targets + n.costs + n.materials) <= copy_ids for n in nodes.values()):
            raise ValueError('missing choice copy')
        if any(h.node not in nodes or any(p not in nodes for p in h.prefix) for h in self.hints):
            raise ValueError('missing hint node')
        if any(v.root not in nodes for v in variants.values()):
            raise ValueError('missing root')
        if any(e.source not in nodes or e.target not in nodes or not set(e.variants) <= variants.keys() for e in self.graph.edges):
            raise ValueError('missing edge reference')
        if any(s.node not in nodes or s.variant not in variants for s in self.graph.starts) or any(g.node not in nodes for g in self.graph.goals):
            raise ValueError('missing start or goal reference')
        for goal in self.graph.goals:
            if not has_text(goal.value):
                raise ValueError('empty goal')
            if goal.kind == 'life_points' and (goal.seat is None or not goal.value.isascii() or not goal.value.isdecimal() or int(goal.value) > 999999):
                raise ValueError('invalid life points goal')
            if goal.kind == 'event' and goal.value not in {'summon', 'activate', 'resolve', 'negate', 'move', 'phase', 'other'}:
                raise ValueError('invalid goal event')
            if goal.kind == 'card_in_zone' and (goal.value not in copy_ids or goal.seat is None or goal.zone is None):
                raise ValueError('invalid goal copy')
        edge_orders: set[tuple[str, str, int]] = set()
        adjacency: dict[tuple[str, str], list[Edge]] = {}
        edge: Edge
        for edge in self.graph.edges:
            if len(set(edge.variants)) != len(edge.variants):
                raise ValueError('duplicate edge variant')
            variant_id: str
            for variant_id in edge.variants:
                key: tuple[str, str, int] = (edge.source, variant_id, edge.order)
                if key in edge_orders:
                    raise ValueError('duplicate edge order')
                edge_orders.add(key)
                adjacency.setdefault((edge.source, variant_id), []).append(edge)
        all_seen: set[str] = set()
        reachable_by_variant: dict[str, set[str]] = {}
        for variant in variants.values():
            seen: set[str] = set()
            active: set[str] = set()
            stack: list[tuple[str, bool]] = [(variant.root, False)]
            while stack:
                node, leaving = stack.pop()
                if leaving:
                    active.remove(node)
                    continue
                if node in active:
                    raise ValueError('cycle')
                if node in seen:
                    continue
                seen.add(node)
                active.add(node)
                stack.append((node, True))
                outgoing: list[Edge] = adjacency.get((node, variant.id), [])
                if nodes[node].actor == 'opponent' and len(outgoing) > 1:
                    raise ValueError('conflicting opponent branches')
                stack.extend((e.target, False) for e in outgoing)
            allowed_variant: set[str] = {c.id for seat in ((variant.setup or self.setup).player, (variant.setup or self.setup).opponent) for c in seat.main + seat.extra}
            for node_id in seen:
                ref_node: Node = nodes[node_id]
                refs: set[str] = set(ref_node.choices + ref_node.targets + ref_node.costs + ref_node.materials)
                if ref_node.copy_id:
                    refs.add(ref_node.copy_id)
                if not refs <= allowed_variant:
                    raise ValueError('invalid variant copy')
            all_seen.update(seen)
            reachable_by_variant[variant.id] = seen
            if any(s.node not in seen for s in self.graph.starts if s.variant == variant.id):
                raise ValueError('unreachable start')
        for current, value in nodes.items():
            if not value.timing or not value.timing.after:
                continue
            earlier: bool = False
            for variant_id, seen in reachable_by_variant.items():
                after: str = value.timing.after
                if after == current or after not in seen or current not in seen:
                    continue
                reachable: set[str] = set()
                pending: list[str] = [after]
                while pending:
                    item: str = pending.pop()
                    if item not in reachable:
                        reachable.add(item)
                        pending.extend(e.target for e in adjacency.get((item, variant_id), []))
                if current in reachable:
                    earlier = True
                    break
            if not earlier:
                raise ValueError('timing must precede node')
        if all_seen != nodes.keys():
            raise ValueError('unreachable node')
        union: dict[str, list[str]] = {}
        for edge in self.graph.edges:
            union.setdefault(edge.source, []).append(edge.target)
        visited: set[str] = set()
        visiting: set[str] = set()
        for root_id in nodes:
            todo: list[tuple[str, bool]] = [(root_id, False)]
            while todo:
                item, leaving = todo.pop()
                if leaving:
                    visiting.remove(item)
                elif item in visiting:
                    raise ValueError('cycle across variants')
                elif item not in visited:
                    visited.add(item)
                    visiting.add(item)
                    todo.append((item, True))
                    todo.extend((target, False) for target in union.get(item, []))
        if (self.status == 'playable') != (self.recording is not None):
            raise ValueError('recording required only for playable')
        if self.recording and self.recording.graph_revision != self.graph.revision:
            raise ValueError('stale recording')
        if self.recording:
            work: int = 0
            actual: dict[str, set[tuple[str, ...]]] = {v: set() for v in variants}
            starts_matched: set[str] = set()
            path: RecordedPath
            for path in self.recording.paths:
                if path.variant not in variants or not path.decisions:
                    raise ValueError('invalid recording path')
                variant: Variant = variants[path.variant]
                if path.setup != (variant.setup or self.setup):
                    raise ValueError('recording setup mismatch')
                allowed: set[str] = {c.id for seat in (path.setup.player, path.setup.opponent) for c in seat.main + seat.extra}
                current: str = variant.root
                if path.decisions[0].node != current or path.decisions[0].edge is not None:
                    raise ValueError('recording does not start at root')
                ids: set[str] = set()
                route: list[str] = []
                seen_primary: set[str] = set()
                for decision in path.decisions:
                    work += 1 + len(decision.choices) + len(decision.events) + len(decision.outcomes)
                    if work > 8192 or decision.id in ids:
                        raise ValueError('recording work or decision ids invalid')
                    ids.add(decision.id)
                    if decision.node != current:
                        matching: list[Edge] = [e for e in adjacency.get((current, path.variant), []) if e.id == decision.edge and e.target == decision.node]
                        if len(matching) != 1:
                            raise ValueError('invalid recording transition')
                        route.append(matching[0].id)
                    elif decision.edge is not None:
                        raise ValueError('unexpected edge')
                    current = decision.node
                    if current not in nodes or decision.actor != nodes[current].actor or decision.action != nodes[current].action:
                        raise ValueError('recorded action does not match graph')
                    graph_node: Node = nodes[current]
                    if current not in seen_primary:
                        seen_primary.add(current)
                        resolved: bool = (graph_node.action == 'activate' and bool(graph_node.copy_id and has_text(graph_node.effect))) or (graph_node.action != 'other' and not has_text(graph_node.unresolved))
                        primary: Answer = decision.choices[0]
                        if resolved and (primary.action != graph_node.action or (graph_node.copy_id is not None and primary.copy_id != graph_node.copy_id) or (graph_node.effect is not None and primary.effect != graph_node.effect)):
                            raise ValueError('primary answer does not match graph action')
                    for answer in decision.choices:
                        refs: set[str] = set(answer.targets + answer.costs + answer.materials)
                        if answer.copy_id:
                            refs.add(answer.copy_id)
                        if not refs <= allowed or (answer.action == 'activate' and not (answer.copy_id and has_text(answer.effect))):
                            raise ValueError('invalid recorded answer')
                    if any(event.copy_id and event.copy_id not in allowed for event in decision.events) or any(fact.copy_id not in allowed for fact in decision.checkpoint.zones):
                        raise ValueError('invalid checkpoint or event copy')
                    if any(outcome.goal not in {g.id for g in self.graph.goals if g.node == current} for outcome in decision.outcomes):
                        raise ValueError('invalid goal outcome')
                if adjacency.get((current, path.variant)):
                    raise ValueError('recording does not end at leaf')
                required_goals: set[str] = {g.id for g in self.graph.goals if g.node in {d.node for d in path.decisions}}
                recorded_goals: set[str] = {o.goal for d in path.decisions for o in d.outcomes}
                if not required_goals <= recorded_goals:
                    raise ValueError('missing goal outcome')
                if path.outcome.result == 'achieved' and any(not o.achieved for d in path.decisions for o in d.outcomes):
                    raise ValueError('contradictory path outcome')
                actual[path.variant].add(tuple(route))
                for start in self.graph.starts:
                    if start.variant != path.variant:
                        continue
                    prefix: list[str] = [d.id for d in path.decisions[:len(start.prefix)]]
                    if start.expected_prompt and prefix == start.prefix and len(prefix) < len(path.decisions):
                        next_decision: RecordedDecision = path.decisions[len(prefix)]
                        if next_decision.node == start.node and next_decision.prompt == start.expected_prompt:
                            starts_matched.add(start.id)
            if starts_matched != {start.id for start in self.graph.starts}:
                raise ValueError('unmatched recorded start')
            for variant in variants.values():
                expected: set[tuple[str, ...]] = set()
                pending_paths: list[tuple[str, tuple[str, ...]]] = [(variant.root, ())]
                while pending_paths:
                    if len(pending_paths) + len(expected) > 64:
                        raise ValueError('too many continuations')
                    node_id, route_tuple = pending_paths.pop()
                    outgoing = adjacency.get((node_id, variant.id), [])
                    if not outgoing:
                        expected.add(route_tuple)
                        if len(expected) > 64:
                            raise ValueError('too many continuations')
                    else:
                        pending_paths.extend((e.target, route_tuple + (e.id,)) for e in outgoing)
                if expected != actual[variant.id]:
                    raise ValueError('recording coverage incomplete')
        return self


def parse_lesson(data: bytes) -> LessonDocument:
    """Check wire bounds before asking JSON/Pydantic to allocate the document."""
    if len(data) > 1048576:
        raise ValueError('lesson too large')
    text: str = data.decode('utf-8', errors='strict')
    if text.startswith('\ufeff'):
        raise ValueError('BOM not permitted')
    depth: int = 0
    quoted: bool = False
    escaped: bool = False
    char: str
    for char in text:
        if quoted:
            if escaped:
                escaped = False
            elif char == '\\':
                escaped = True
            elif char == '"':
                quoted = False
        elif char == '"':
            quoted = True
        elif char in '[{':
            depth += 1
            if depth > 32:
                raise ValueError('lesson nesting too deep')
        elif char in ']}':
            depth -= 1
            if depth < 0:
                raise ValueError('invalid nesting')
    def unique_pairs(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
        result: dict[str, Any] = {}
        for key, value in pairs:
            if key in result:
                raise ValueError('duplicate JSON property')
            result[key] = value
        return result

    def invalid_constant(value: str) -> None:
        raise ValueError(f'invalid JSON constant: {value}')

    def bounded_int(value: str) -> int:
        result: int = int(value)
        if abs(result) > 9007199254740991:
            raise ValueError('integer exceeds interoperable range')
        return result

    def bounded_float(value: str) -> float:
        result: float = float(value)
        if not math.isfinite(result) or abs(result) > 9007199254740991:
            raise ValueError('number exceeds interoperable range')
        return result

    parsed: Any = json.loads(text, object_pairs_hook=unique_pairs, parse_constant=invalid_constant, parse_int=bounded_int, parse_float=bounded_float)
    pending_values: list[Any] = [parsed]
    while pending_values:
        item: Any = pending_values.pop()
        if isinstance(item, str) and any(0xD800 <= ord(char) <= 0xDFFF for char in item):
            raise ValueError('invalid Unicode scalar')
        if isinstance(item, dict):
            pending_values.extend(item.keys())
            pending_values.extend(item.values())
        elif isinstance(item, list):
            pending_values.extend(item)
    return LessonDocument.model_validate(parsed)
