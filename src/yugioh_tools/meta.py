"""Offline, unpublished TCG Advanced counter-guide evidence."""

import json
import re
from collections import Counter, defaultdict
from datetime import date, datetime
from hashlib import sha256
from ipaddress import ip_address
from pathlib import Path
from typing import Literal
from urllib.parse import unquote

from pydantic import Field, HttpUrl, TypeAdapter, ValidationError, field_validator

from yugioh_tools.banlists import check_card_counts
from yugioh_tools.evidence import Advice, Evidence, Release, Review, Text
from yugioh_tools.handtraps import active_banlist
from yugioh_tools.models import (
    BanlistSnapshot,
    Card,
    Dataset,
    Passcode,
    Record,
    RouteId,
    Source,
)
from yugioh_tools.tournaments import (
    Finish,
    eligible_finishes,
    tournament_cards,
    zone_usage,
)


class Matchup(Record):
    id: RouteId
    title: Text
    parent_id: RouteId
    variant_id: RouteId | None
    advice_ids: list[RouteId]


class FrozenCard(Record):
    id: Passcode
    name: Text
    text: Text
    release: Release


class Citation(Record):
    id: RouteId
    title: Text
    kind: str
    creator_id: RouteId | None
    url: str | None
    retrieved: date
    source_date: date | None
    sha256: str | None
    start_line: int | None
    end_line: int | None


def public_url(value: str | None) -> str | None:
    if not value or not re.fullmatch(r"https?://[^\s\\]+", value, re.I):
        return None
    try:
        parsed: HttpUrl = HttpUrl(value)
    except ValidationError:
        return None
    host: str = (parsed.host or "").rstrip(".").strip("[]").lower()
    if (
        parsed.username
        or parsed.password
        or host.endswith((".local", ".localhost", ".internal", ".lan", ".home.arpa"))
    ):
        return None
    # HttpUrl canonicalizes shortened, integer and hexadecimal IPv4 spellings.
    try:
        if not ip_address(host).is_global:
            return None
    except ValueError:
        if "." not in host:
            return None
    return str(parsed)


def check_public(value: object) -> None:
    """Check public projections, never the private authoring dataset."""
    item: object
    if isinstance(value, dict):
        key: str
        for key, item in value.items():
            check_public(key)
            if key == "art" and item is not None:
                if item != f"/generated/art/{value.get('id')}.jpg":
                    raise ValueError("Invalid public artwork path")
                continue
            if key == "url" and isinstance(item, str) and not public_url(item):
                raise ValueError("Nonpublic source URL")
            check_public(item)
    elif isinstance(value, list):
        for item in value:
            check_public(item)
    elif isinstance(value, str):
        decoded: str = unquote(value)
        if re.search(
            r"(?:^|[^\w.-])(?:data|cache|private|video_transcripts|db_replays|Bundles|TCG_banlists|\.worktrees|\.superpowers)[/\\]",
            decoded,
            re.I,
        ):
            raise ValueError("Local reference in public evidence")
        url: str
        for url in re.findall(r'https?://[^\s"<>]+', value, re.I):
            if not public_url(url):
                raise ValueError("Nonpublic URL in public evidence")
        # Public URL paths may name documents; queries and fragments can leak local paths.
        prose: str = re.sub(r'https?://[^\s"<>?#]+', " ", decoded, flags=re.I).replace(
            "\\", "/"
        )
        if re.search(
            r'\b(?:file|javascript|vbscript|blob):|\bdata:[^\s]|\b\w+://|[a-z]:/|(?:^|[\s"(\x27`=?#&])(?:~/|\.\.?/|//|/[\w.-]+/)|'
            r"\b[\w.-]+/[\w.-]+\.(?:md|json|xlsx?|csv|txt|sqlite|db|ydk|log|ya?ml|html?)\b",
            prose,
            re.I,
        ):
            raise ValueError("Local reference in public evidence")


def known_at(source: Source | Citation, cutoff: date) -> bool:
    return source.retrieved <= cutoff and (
        source.source_date is None or source.source_date <= cutoff
    )


class Observation(Record):
    id: RouteId
    provider_label: Text
    event: str | None
    event_at: datetime
    player: str | None
    players: int
    placement: float
    region: Text
    main: list[Passcode]
    extra: list[Passcode]
    side: list[Passcode] | None
    parent_id: RouteId | None
    variant_id: RouteId | None
    rule_version: Text
    tags: list[str]
    matched_cards: dict[str, list[Passcode]]
    exclusion: Review | None
    citations: list[RouteId]
    legality: Literal["unverified"] = "unverified"


class MetaWindow(Record):
    editorial_cutoff: date
    collection_cutoff: date


class Core(Record):
    name: Text
    main: list[Passcode] = Field(min_length=2)

    @field_validator("main")
    @classmethod
    def distinct_signals(cls, signals: list[int]) -> list[int]:
        if len(set(signals)) != len(signals):
            raise ValueError("Core passcodes must be distinct")
        return signals


class Package(Record):
    parent_id: RouteId
    main: list[Passcode] = Field(min_length=1)
    extra: list[Passcode] = Field(min_length=1)


class MetaRules(Record):
    version: Text
    checked: date
    reviewer: Text
    basis: Text
    cores: dict[RouteId, Core]
    packages: dict[Text, Package]


class Ranking(Record):
    parent_id: RouteId
    name: Text
    finishes: int
    wins: int
    events: int
    share: float


class MetaReport(Record):
    version: Literal[1]
    method: Literal["latest-100-top-eight-v1"]
    cohort: Literal["TCG Advanced top-eight finishes, >8 players"]
    effective: date
    collection_cutoff: date
    collection_sha256: str | None = Field(pattern="^[0-9a-f]{64}$")
    rule_version: Text
    rule_digest: Text
    rules: MetaRules
    sample_ids: list[RouteId]
    sample_size: int
    unranked: int
    below_top_ten: int
    missing_side: int
    event_count: int
    rows: list[Ranking]
    parents: dict[RouteId, RouteId | None]
    matched_cards: dict[RouteId, dict[RouteId, list[Passcode]]]
    card_names: dict[int, Text]
    zone_usage: dict[str, dict[int, tuple[int, int]]]
    exclusions: dict[RouteId, Text]
    outside_cap: int
    field_usage: None = None


def project_finishes(
    finishes: list[Finish], exclusions: dict[str, Review]
) -> list[Observation]:
    observations: list[Observation] = []
    row: Finish
    for row in finishes:
        refs: set[str] = {s.id for s in row.sources}
        exclusion: Review | None = next(
            (exclusions[s] for s in [row.id, *sorted(refs)] if s in exclusions),
            None,
        )
        observations.append(
            Observation(
                id=row.id,
                provider_label=row.provider_label,
                event=row.deck.event,
                event_at=row.event_at,
                player=row.deck.player,
                players=row.players,
                placement=row.placement,
                region=row.region,
                main=row.deck.main,
                extra=row.deck.extra,
                side=row.deck.side if row.side_known else None,
                parent_id=None if exclusion else row.classification.parent_id,
                variant_id=None if exclusion else row.classification.variant_id,
                rule_version=row.classification.rule_version,
                tags=[] if exclusion else row.classification.tags,
                matched_cards=row.classification.matched_cards,
                exclusion=exclusion,
                citations=sorted(refs),
            )
        )
    return observations


def observation_usage(
    observations: list[Observation],
) -> dict[str, dict[int, tuple[int, int]]]:
    zone: str
    usage: dict[str, dict[int, tuple[int, int]]] = {}
    for zone in ("main", "extra", "side"):
        known: list[list[int]] = [
            getattr(o, zone) for o in observations if getattr(o, zone) is not None
        ]
        counts: Counter[int] = Counter(cid for ids in known for cid in set(ids))
        usage[zone] = {cid: (n, len(known)) for cid, n in counts.items()}
    return usage


def rank_sample(
    finishes: list[Observation],
    effective: date,
    end: date,
    names: dict[int, str],
    rules: MetaRules,
    collection_sha256: str | None,
) -> MetaReport:
    sample: list[Observation] = finishes[:100]
    parents: dict[str, str | None] = {}
    matches: dict[str, dict[str, list[int]]] = {}
    reasons: dict[str, str] = {}
    groups: dict[str, list[Observation]] = defaultdict(list)
    events: dict[str, tuple[date, str]] = {}
    row: Observation
    for row in sample:
        main: set[int] = set(row.main)
        hits: dict[str, list[int]] = {
            key: core.main
            for key, core in rules.cores.items()
            if set(core.main) <= main
        }
        matches[row.id] = hits
        events[row.id] = (
            row.event_at.date(),
            " ".join((row.event or "").casefold().split()),
        )
        parents[row.id] = None
        if row.exclusion:
            reasons[row.id] = row.exclusion.reason
        elif len(hits) != 1:
            reasons[row.id] = "Multiple full cores" if hits else "No reviewed core"
        else:
            parent: str = next(iter(hits))
            package: Package | None = rules.packages.get(row.provider_label)
            if (
                package
                and package.parent_id == parent
                and set(package.main) <= main
                and set(package.extra) <= set(row.extra)
            ):
                hits[parent] = hits[parent] + package.main + package.extra
            elif row.provider_label != rules.cores[parent].name:
                reasons[row.id] = "Label and reviewed core do not agree"
                continue
            parents[row.id] = parent
            groups[parent].append(row)
    rankings: list[Ranking] = [
        Ranking(
            parent_id=k,
            name=rules.cores[k].name,
            finishes=len(v),
            wins=sum(r.placement == 1 for r in v),
            events=len({events[r.id] for r in v if events[r.id][1]}),
            share=len(v) / len(sample),
        )
        for k, v in groups.items()
    ]
    rankings.sort(key=lambda r: (-r.finishes, -r.wins, r.parent_id))
    usage: dict[str, dict[int, tuple[int, int]]] = observation_usage(sample)
    ids: set[int] = {i for counts in usage.values() for i in counts}
    if ids - names.keys():
        raise ValueError(
            f"Missing reviewed meta card names: {sorted(ids - names.keys())}"
        )
    return MetaReport(
        version=1,
        method="latest-100-top-eight-v1",
        cohort="TCG Advanced top-eight finishes, >8 players",
        effective=effective,
        collection_cutoff=end,
        collection_sha256=collection_sha256,
        rule_version=rules.version,
        rule_digest=sha256(
            json.dumps(rules.model_dump(mode="json"), sort_keys=True).encode()
        ).hexdigest(),
        rules=rules,
        sample_ids=list(parents),
        sample_size=len(sample),
        outside_cap=len(finishes) - len(sample),
        unranked=len(reasons),
        below_top_ten=sum(r.finishes for r in rankings[10:]),
        missing_side=sum(r.side is None for r in sample),
        event_count=len({e for e in events.values() if e[1]}),
        rows=rankings[:10],
        parents=parents,
        matched_cards=matches,
        card_names={i: names[i] for i in sorted(ids)},
        zone_usage=usage,
        exclusions=reasons,
    )


def rank_meta(
    records: list[Finish], effective: date, as_of: date, *, root: Path = Path("data")
) -> MetaReport:
    research: Path = root / "research"
    end: date = collection_end(root, effective, as_of)
    rules: MetaRules = MetaRules.model_validate_json(
        (research / "meta-rules.json").read_bytes()
    )
    exclusions: dict[str, Review] = TypeAdapter(dict[RouteId, Review]).validate_json(
        (research / "study_exclusions.json").read_bytes()
    )
    if rules.checked > as_of or any(r.checked > as_of for r in exclusions.values()):
        raise ValueError("Parent review after cutoff")
    eligible: list[Finish] = eligible_finishes(
        [r for r in records if all(known_at(s, end) for s in r.sources)],
        effective,
        end,
        snapshot=active_banlist(root, end),
        cards=tournament_cards(
            root,
            TypeAdapter(list[Card]).validate_json((root / "cards.json").read_bytes()),
        ),
    )
    return rank_sample(
        project_finishes(eligible, exclusions),
        effective,
        end,
        TypeAdapter(dict[int, Text]).validate_json(
            (research / "meta-card-names.json").read_bytes()
        ),
        rules,
        None,
    )


class MetaCandidate(Record):
    format: Literal["TCG Advanced"] = "TCG Advanced"
    effective: date
    banlist_digest: str
    banlist_source: str
    banlist_retrieved: date
    cutoff: date
    region: Literal["TCG"] = "TCG"
    matchups: list[Matchup]
    advice: list[Advice]
    cards: list[FrozenCard]
    citations: list[Citation]
    observations: list[Observation]
    zone_usage: dict[str, dict[int, tuple[int, int]]]
    methods: list[str]
    gaps: list[str]
    report: MetaReport | None = None


def collection_end(root: Path, effective: date, as_of: date) -> date:
    path: Path = root / "research/meta-window.json"
    if path.exists():
        window: MetaWindow = MetaWindow.model_validate_json(path.read_bytes())
        if window.editorial_cutoff == as_of:
            if not effective <= window.collection_cutoff <= as_of:
                raise ValueError("Tournament coverage outside editorial banlist window")
            return window.collection_cutoff
    return as_of


def prepare_meta(
    root: Path, as_of: date, *, finish_bytes: bytes | None = None
) -> MetaCandidate:
    snapshot: BanlistSnapshot = active_banlist(root, as_of)
    banlist_url: str | None = public_url(snapshot.source)
    if snapshot.retrieved > as_of or not banlist_url:
        raise ValueError("Active banlist requires a public source retrieved by cutoff")
    research: Path = root / "research"
    # Playbook dates and references must not dictate the edition's scope.
    dataset: Dataset = Dataset(
        cards=json.loads((root / "cards.json").read_text()),
        sources=json.loads((root / "sources.json").read_text()),
    )
    tables: dict[str, object] = {}
    name: str
    for name in ("advice", "releases", "study_exclusions"):
        path: Path = research / f"{name}.json"
        if path.exists():
            tables[name] = json.loads(path.read_text())
    evidence: Evidence = Evidence.model_validate(tables)
    tips: dict[str, Advice] = {a.id: a for a in evidence.advice}
    if len(tips) != len(evidence.advice):
        raise ValueError("Duplicate advice IDs")
    evidence.advice = [a for a in evidence.advice if not a.player_guide_id]
    evidence.check_references(dataset)
    sources: dict[str, Source] = {s.id: s for s in dataset.sources}
    cards: dict[int, Card] = {c.id: c for c in dataset.cards}
    available: dict[int, Release] = {}
    release: Release
    for release in evidence.releases:
        source: Source = sources[release.source]
        if (
            release.region == "TCG"
            and release.available <= as_of
            and known_at(source, as_of)
        ):
            available[release.card] = release

    groups: list[Matchup] = TypeAdapter(list[Matchup]).validate_json(
        (research / "matchups.json").read_bytes()
    )
    if len({m.id for m in groups}) != len(groups):
        raise ValueError("Duplicate matchup IDs")
    matchups: list[Matchup] = []
    included: dict[str, Advice] = {}
    cited: set[str] = set()
    gaps: list[str] = [
        "Unreviewed interactions and variants are unknown, not low impact."
    ]
    group: Matchup
    for group in groups:
        ids: list[str] = []
        aid: str
        for aid in group.advice_ids:
            if aid not in tips or aid in ids:
                raise ValueError(f"{group.id}: unknown or repeated advice {aid}")
            tip: Advice = tips[aid]
            review: Review | None = tip.review
            if (
                tip.player_guide_id
                or tip.basis == "observed"
                or tip.status != "reviewed"
                or not review
            ):
                continue
            if tip.opponent_id != group.parent_id or tip.opponent_variant_id not in (
                None,
                group.variant_id,
            ):
                raise ValueError(f"{aid}: incompatible opponent scope")
            refs: set[str] = set(tip.citations + review.citations)
            if (
                tip.region != "TCG"
                or tip.banlist != snapshot.effective
                or not snapshot.effective <= review.checked <= as_of
                or tip.valid_from > as_of
                or (tip.valid_until and tip.valid_until < as_of)
                or any(not known_at(sources[s], as_of) for s in refs)
            ):
                continue
            if (
                not tip.cards
                or any(
                    i not in available or not cards[i].text.strip() for i in tip.cards
                )
                or check_card_counts(Counter(tip.cards), cards, snapshot, as_of, aid)
            ):
                gaps.append(
                    f"{aid}: missing card text, release evidence or applicable legality."
                )
                continue
            cited.update(refs)
            included[aid] = tip
            ids.append(aid)
        if ids:
            matchups.append(group.model_copy(update={"advice_ids": ids}))
        else:
            gaps.append(f"{group.title}: no applicable reviewed advice.")

    # The first card is the interaction; later cards are targets or supporting context.
    cells: dict[tuple, list[Advice]] = defaultdict(list)
    for tip in included.values():
        cells[
            tip.opponent_id,
            tip.opponent_variant_id,
            tip.category,
            tip.cards[0],
            tip.direction,
            tip.comparison,
        ].append(tip)
    claims: list[Advice]
    for claims in cells.values():
        if len({a.rating for a in claims if a.rating not in (None, "unknown")}) > 1:
            for tip in claims:
                tip.rating = "unknown"
    frozen: list[FrozenCard] = []
    cid: int
    for cid in sorted({i for a in included.values() for i in a.cards}):
        frozen.append(
            FrozenCard(
                id=cid,
                name=cards[cid].name,
                text=cards[cid].text,
                release=available[cid],
            )
        )
        cited.add(available[cid].source)

    path = research / "finishes.json"
    end: date = collection_end(root, snapshot.effective, as_of)
    if finish_bytes is None:
        finish_bytes = path.read_bytes() if path.exists() else b"[]"
    records: list[Finish] = TypeAdapter(list[Finish]).validate_json(finish_bytes)
    # eligible_finishes collapses mirrors by (id, URL); compare provenance first.
    public: dict[str, Citation] = {
        s.id: Citation.model_validate(s, from_attributes=True) for s in dataset.sources
    }
    eligible: list[Finish] = []
    row: Finish
    for row in records:
        if not snapshot.effective <= row.event_at.date() <= end or not all(
            known_at(s, end) for s in row.sources
        ):
            continue
        for source in row.sources:
            citation: Citation = Citation.model_validate(source, from_attributes=True)
            if public.setdefault(source.id, citation) != citation:
                raise ValueError(f"{source.id}: conflicting public citation metadata")
        eligible.append(row)
    finishes: list[Finish] = eligible_finishes(
        eligible,
        snapshot.effective,
        end,
        snapshot=snapshot,
        cards=tournament_cards(root, dataset.cards),
    )
    observations: list[Observation] = project_finishes(
        finishes, evidence.study_exclusions
    )
    observation: Observation
    for observation in observations:
        cited.update(observation.citations)
        exclusion: Review | None = observation.exclusion
        if exclusion:
            if exclusion.checked > as_of or any(
                not known_at(sources[s], as_of) for s in exclusion.citations
            ):
                raise ValueError(f"{observation.id}: exclusion evidence after cutoff")
            cited.update(exclusion.citations)
    report: MetaReport | None = None
    if not observations:
        gaps.append(
            "Rankings unavailable: no eligible tournament observations; advice only."
        )
    else:
        gaps.append(
            "Reported lists are not independently verified for event-date regional legality. Unresolved parents remain unattributed."
        )
        rules: MetaRules = MetaRules.model_validate_json(
            (research / "meta-rules.json").read_bytes()
        )
        if rules.checked <= as_of:
            report = rank_sample(
                observations,
                snapshot.effective,
                end,
                TypeAdapter(dict[int, Text]).validate_json(
                    (research / "meta-card-names.json").read_bytes()
                ),
                rules,
                sha256(finish_bytes).hexdigest(),
            )
        else:
            gaps.append("Rankings unavailable: parent review after editorial cutoff.")
        if end != as_of:
            gaps.append(
                f"Tournament collection ends {end}; later results through editorial cutoff {as_of} are not covered."
            )
    citations: list[Citation] = []
    sid: str
    for sid in sorted(cited):
        citation = public[sid]
        citations.append(citation.model_copy(update={"url": public_url(citation.url)}))
    candidate: MetaCandidate = MetaCandidate(
        effective=snapshot.effective,
        banlist_digest=sha256(snapshot.model_dump_json().encode()).hexdigest(),
        banlist_source=banlist_url,
        banlist_retrieved=snapshot.retrieved,
        cutoff=as_of,
        report=report,
        matchups=matchups,
        advice=list(included.values()),
        cards=frozen,
        citations=citations,
        observations=observations,
        zone_usage={z: zone_usage(finishes, z) for z in ("main", "extra", "side")},
        methods=[
            "Recommendations: reviewed TCG releases and Advanced restrictions at cutoff. First card identifies the interaction; ratings apply only under the stated conditions.",
            "Reported observations: deduplicated Advanced top-eight finishes at events over eight players, effective date through collection cutoff inclusive. Zone counts are lists containing a card over lists reporting that zone; not effectiveness.",
            "Rankings: latest 100 by descending UTC time then ID after deduplication. Top-finish share includes unresolved lists; not entrant share or win rate. Sort by finishes, first places, then ascending parent ID. Events use normalized name and UTC date, excluding unnamed events. Report zone usage is sampled; observation usage is uncapped.",
        ],
        gaps=gaps,
    )
    check_public(candidate.model_dump(mode="json"))
    return candidate
