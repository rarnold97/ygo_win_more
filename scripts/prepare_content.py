"""Explicit authoring/import command; not run by normal builds. Review generated canonical data."""

import hashlib
import json
import re
import sqlite3
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path
from typing import Any

from yugioh_tools.decks import parse_ydk
from yugioh_tools.models import (
    Card,
    Combo,
    Dataset,
    Deck,
    EngineGroup,
    Guide,
    Requirement,
    Section,
    Source,
)
from yugioh_tools.omega import OmegaConfig, load_cards
from yugioh_tools.research import parse_yugiohmeta_html, resolve_card_name

root: Path = Path("data")
transcript: Path = Path(
    "video_transcripts/trif_gaming_medius_power_patron_master_class.md"
)
text: str = transcript.read_text()
digest: str = hashlib.sha256(transcript.read_bytes()).hexdigest()
config_path: Path = (
    Path("config.local.json")
    if Path("config.local.json").exists()
    else Path("config.example.json")
)
config: OmegaConfig = OmegaConfig.model_validate_json(config_path.read_text())
database: Path = config.database
connection: sqlite3.Connection = sqlite3.connect(
    database.resolve().as_uri() + "?mode=ro", uri=True
)
names: defaultdict[str, list[int]] = defaultdict(list)
card_id: int
card_name: str
for card_id, card_name in connection.execute(
    "SELECT t.id,t.name FROM texts t JOIN datas d ON t.id=d.id WHERE d.ot & 2 != 0"
):
    names[card_name].append(card_id)
connection.close()
reviewed_name_overrides: dict[str, int] = {}
ids: dict[str, int] = {
    "lucina": 13597785,
    "tinia": 59581480,
    "regina": 56651978,
    "fortuna": 85976588,
    "peacock": 12375297,
    "welcome": 64491754,
    "trap": 24092792,
    "june": 5559570,
    "strelitzia": 42302563,
    "medius": 97556336,
    "theo": 90875418,
    "past": 36709484,
    "theorealize": 48739627,
    "earth": 36270527,
    "wind": 62368221,
    "fire": 99753860,
    "spell": 37279096,
    "vidolium": 70488851,
    "nervedo": 17473466,
    "junoldo": 10266279,
    "terminus": 25661743,
    "purification": 31822037,
    "mediclius": 4063756,
}
alias: str
name: str
for alias, name in {
    "treasure": "Pendulum Treasure",
    "sp": "S:P Little Knight",
    "dharc": "Dharc the Dark Charmer, Gloomy",
    "selene": "Selene, Queen of the Master Magicians",
    "accesscode": "Accesscode Talker",
    "photon": "Number 90: Galaxy-Eyes Photon Lord",
    "crystal": "Crystal Wing Synchro Dragon",
    "dragster": "F.A. Dawn Dragster",
    "accel": "Accel Synchro Stardust Dragon",
    "croc": "Ravenous Crocodragon Archethys",
    "nonfinito": "Artmage Non-Finito",
    "diactorus": "Artmage Diactorus",
    "ash": "Ash Blossom & Joyous Spring",
    "droll": "Droll & Lock Bird",
    "fuwalos": "Mulcharmy Fuwalos",
    "purulia": "Mulcharmy Purulia",
    "nib": "Nibiru, the Primal Being",
    "imperm": "Infinite Impermanence",
}.items():
    ids[alias] = resolve_card_name(name, names, reviewed_name_overrides)
sources: list[Source] = [
    Source(
        id="omega",
        title="Local YGO Omega English card database",
        kind="card-text",
        path=str(database),
        sha256=hashlib.sha256(database.read_bytes()).hexdigest(),
        notes="Local simulator text; not an official ruling or proof of TCG availability.",
    ),
    Source(
        id="banlist",
        title="Konami TCG Advanced list effective October 19, 2026",
        kind="official",
        url="https://www.yugioh-card.com/en/limited/list_2026-10-19/",
        path="data/TCG_banlists/2026-10-19.md",
        source_date=date(2026, 10, 19),
    ),
    Source(
        id="sample",
        title="User-supplied Power Patron sample",
        kind="reference",
        path="samples/sample_power_patron_decklist.ydk",
        notes="Player, event, and exact variant provenance unknown; excluded from tournament usage.",
    ),
]
ranges: dict[str, tuple[int, int, str]] = {
    "roles": (343, 731, "Engine roles"),
    "ratios": (731, 853, "Ratios and variations"),
    "endboard": (1173, 1477, "Insulation and using the endboard"),
    "l11": (1477, 1835, "Elfnote combo guide"),
    "l12": (1837, 2279, "Medius and Ars Magna combo guide"),
    "l13": (2279, 2767, "Power Patron combo guide"),
    "second": (3031, 3259, "Going second decision tree"),
    "droll": (3259, 3409, "Playing through Droll"),
    "fuwalos": (3409, 3609, "Playing through Fuwalos"),
    "purulia": (3609, 3753, "Playing through Purulia"),
    "nib": (3753, 3865, "Playing through Nibiru"),
    "otk": (4187, 4253, "Finding OTK lines"),
    "follow": (4253, 4295, "Follow-up and resource management"),
    "variants": (4295, 4349, "Variant comparison"),
}
key: str
start: int
end: int
title: str
for key, (start, end, title) in ranges.items():
    sources.append(
        Source(
            id=key,
            title="Trif Gaming — " + title,
            kind="creator",
            path=str(transcript),
            start_line=start,
            end_line=end,
            sha256=digest,
            notes="User-supplied transcript. Original video/date not supplied. Original summaries, not judge-certified lines.",
        )
    )
decks: list[Deck] = []
record: tuple[str, str, str, str, str, int]
records: list[tuple[str, str, str, str, str, int]] = [
    (
        "lou",
        "Lou Orem",
        "Artmage",
        "South Park October 2026 Regional",
        "https://www.yugiohmeta.com/top-decks/south-park-october-2026-regional/artmage/lou-orem-/xyjnU",
        43,
    ),
    (
        "hank",
        "Hank Henning",
        "Power Patron Elfnote",
        "The Side Deck Remote Duel October 25th 2026 Regional",
        "https://www.yugiohmeta.com/top-decks/the-side-deck-remote-duel-october-25th-2026-regional/power-patron-elfnote/hank-henning/OAZPv/",
        45,
    ),
    (
        "alexander",
        "Alexander Martinez",
        "Elfnote",
        "Medellin October 2026 Regional",
        "https://www.yugiohmeta.com/top-decks/medellin-october-2026-regional/elfnote/alexander-martinez/IAwgC/",
        40,
    ),
]
for key, player, variant, event, url, expected in records:
    page: Path = root / "cache" / f"{key}-page.html"
    deck: Deck = parse_yugiohmeta_html(page.read_text(), names, reviewed_name_overrides)
    assert [len(deck.main), len(deck.extra), len(deck.side)] == [expected, 15, 15]
    deck.id = key
    deck.title = f"{player} · {variant}"
    deck.player = player
    deck.event = event
    deck.event_date = date(2026, 10, 25)
    deck.variant = variant
    deck.format = "TCG Advanced"
    deck.banlist = "2026-10-19"
    deck.sources = [key]
    deck.notes = "Published list, not independently certified legal. Compare restriction findings before using. Distinct variant; do not pool with Trif teaching."
    decks.append(deck)
    sources.append(
        Source(
            id=key,
            title=f"{player} — {event}",
            kind="tournament",
            url=url,
            source_date=date(2026, 10, 25),
            sha256=hashlib.sha256(page.read_bytes()).hexdigest(),
            notes="Visible card-name links and copy badges parsed; all names resolved exactly; section counts matched published totals.",
        )
    )
sample: Deck = parse_ydk(Path("samples/sample_power_patron_decklist.ydk").read_text())
sample.id = "user-sample"
sample.title = "Your supplied 43-card sample"
sample.sources = ["sample"]
sample.format = "TCG Advanced"
sample.notes = (
    "Imported sample only; not established as Trif’s exact list or a tournament result."
)
decks.append(sample)

# Action/card tuples are original summaries. The final loop expands identical
# data conventions once; each route retains its own sequence and citations.
relay: list[tuple[str, str, str]] = [
    (
        "Summon Theorealized Medius; add Past Lull",
        "theo past",
        "The Power Patron on the field enables the hand effect.",
    ),
    (
        "Past Lull summons Medius; add Vidolium",
        "past medius vidolium",
        "Preserve the original Medius in the GY where available.",
    ),
    (
        "Link Purification + Medius into S:P; banish Purification",
        "purification medius sp",
        "An Extra Deck monster was used as material, enabling the on-summon banish.",
    ),
    (
        "Theorealized Medius adds Earth",
        "theo earth",
        "The face-up monster banish enables this search.",
    ),
    (
        "Banish Earth → Wind → Citrinitas; activate it to add Fire",
        "earth wind spell fire",
        "Separate named effects and search windows; this is not Droll-safe.",
    ),
    (
        "Banish Fire to summon Wind; Link S:P + Wind into Mediclius",
        "fire wind sp mediclius",
        "Earth and Fire trigger from banishment after the Link Summon.",
    ),
    (
        "Fire banishes Wind from GY; draw one",
        "fire wind",
        "Do not assume the random draw is a particular extender.",
    ),
    (
        "Overlay Earth + Fire into Photon Lord; Wind revives",
        "earth fire photon wind",
        "Number 90 is insulation against later monster interaction, not protection for earlier summons.",
    ),
]
finish_lucina: list[tuple[str, str, str]] = [
    (
        "Welcome Home sends Wind; summon Fortuna; place Rhapsodia",
        "welcome wind fortuna trap",
        "Using the summon effect commits the Synchro-only Extra Deck restriction.",
    ),
    (
        "Vidolium revives Peacock; search and scale Junoldo",
        "vidolium peacock junoldo",
        "The Pendulum effect and face-up Extra Deck trigger are different effects.",
    ),
    (
        "Synchro Peacock + Fortuna into Strelitzia",
        "peacock fortuna strelitzia",
        "Save Regina until the last push.",
    ),
    (
        "Strelitzia revives Peacock; Synchro into Crystal Wing",
        "strelitzia peacock crystal",
        "Strelitzia’s revival also imposes the Synchro restriction.",
    ),
    (
        "Regina sends Citrinitas; summon Regina and a second Peacock",
        "regina spell peacock",
        "Requires another Peacock remaining in Deck.",
    ),
    (
        "Junoldo draws two/discards one; recover Vidolium",
        "junoldo vidolium",
        "No specific drawn card is assumed.",
    ),
    (
        "Synchro Regina + Peacock into Dawn Dragster; recover Regina",
        "regina peacock dragster",
        "Keep room for the opponent-turn Elfnote rotation.",
    ),
]
routes: list[dict[str, Any]] = [
    dict(
        id="lucina-last-resort",
        title="Lucina alone · the full relay",
        source="l11",
        lines=(1501, 1561),
        starters="lucina",
        steps=[
            (
                "Special Summon Lucina to center; search Peacock",
                "lucina peacock",
                "Last-resort isolated starter; Trif normally searches Tinia or Regina instead.",
            ),
            (
                "Normal Summon Peacock; raise Lucina by 3; make June Pride",
                "peacock lucina june",
                "Peacock searches Regina as Synchro Material.",
            ),
            (
                "June Pride summons Tinia + Lucina; place Welcome Home",
                "june tinia lucina welcome",
                "Keep Welcome Home’s summon effect unused.",
            ),
            (
                "Link Tinia + Lucina into Purification; add Theorealized Medius",
                "tinia lucina purification theo",
                "Peacock is already in the GY, enabling Purification.",
            ),
        ]
        + relay
        + finish_lucina,
        board="mediclius photon crystal dragster theo",
        usage="Use Dragster before sending its center-zone body with Rhapsodia. Mediclius banishes first, then Theorealized Medius can become Diactorus to free space. June Pride needs open Main Monster Zones.",
        follow="Regina and Vidolium in hand; Medius in GY. Preserve Welcome Home/Rhapsodia. Vidolium later needs Fusion + Synchro + Xyz to return.",
        branches=[
            (
                0,
                "If Droll follows this search",
                "Stop the search relay; this isolated Peacock search is specifically weak to Droll. Do not advertise a guaranteed recovery.",
                "droll",
            )
        ],
    ),
    dict(
        id="regina-discard",
        title="Regina + Elfnote discard · delay the commitment",
        source="l11",
        lines=(1563, 1631),
        starters="regina regina",
        steps=[
            (
                "Regina sends the second Regina; summon to center and summon Peacock",
                "regina peacock",
                "This is not literally cost-free: the demonstrated hand uses a second Regina.",
            ),
            (
                "Synchro Regina + Peacock into Strelitzia; recover Regina and search Tinia",
                "regina peacock strelitzia tinia",
                "Do not activate Strelitzia’s revival yet.",
            ),
            (
                "Summon Tinia; place Welcome Home",
                "tinia welcome",
                "Preserve the spell and Normal Summon.",
            ),
            (
                "Link Tinia + Strelitzia into Purification",
                "tinia strelitzia purification",
                "Peacock in the GY enables the search.",
            ),
        ]
        + relay
        + [
            (
                "Welcome Home sends Wind; summon Lucina; search Fortuna",
                "welcome wind lucina fortuna",
                "Lucina has not been used on this route.",
            ),
            (
                "Summon Fortuna and place Rhapsodia; Vidolium revives Peacock",
                "fortuna trap vidolium peacock",
                "Search and scale Junoldo before later summons.",
            ),
            (
                "Raise Fortuna by 3; Peacock + Fortuna make June Pride",
                "peacock fortuna june",
                "Do not confuse the Level-raising effect with the Synchro-only lock.",
            ),
            (
                "June Pride returns; summon Strelitzia from GY and Peacock from Deck",
                "june strelitzia peacock",
                "Requires open zones and a second Peacock.",
            ),
            (
                "Lucina + Peacock make Dragster; Strelitzia revives Peacock for Crystal Wing",
                "lucina peacock dragster strelitzia crystal",
                "Junoldo draws/discards and recovers follow-up.",
            ),
        ],
        board="mediclius photon crystal dragster theo",
        usage="Spend effects before clearing bodies. Reserve Main Monster Zones for June Pride rather than filling every zone with optional Links.",
        follow="Regina recovered; Medius stays in GY; Vidolium is reusable follow-up.",
        branches=[
            (
                3,
                "Strong Nibiru read: choose Past Lull instead",
                "Purification can search Past Lull rather than Theorealized Medius; establish Medius before extending. This sacrifices some endboard value and changes the rest of the route.",
                "nib",
            )
        ],
    ),
    dict(
        id="welcome-synchro-fallback",
        title="Welcome Home + Fuwalos · Synchro-locked fallback",
        source="l11",
        lines=(1747, 1773),
        starters="welcome fuwalos",
        steps=[
            (
                "Activate Welcome Home; send Fuwalos to summon Lucina",
                "welcome fuwalos lucina",
                "The illustrated cost is WIND, so the line chooses Lucina rather than Regina.",
            ),
            (
                "Lucina searches Peacock; Normal Summon it",
                "lucina peacock",
                "Assumes Normal Summon available and searches resolve.",
            ),
            (
                "Lucina + Peacock make Strelitzia; Peacock searches Regina",
                "lucina peacock strelitzia regina",
                "Already committed to Synchros by Welcome Home.",
            ),
            (
                "Strelitzia revives Peacock; make Crystal Wing in Extra Monster Zone",
                "strelitzia peacock crystal",
                "A fallback, not the main unlocked Link plan.",
            ),
            (
                "Regina sends Welcome Home; summon Regina and a second Peacock",
                "regina welcome peacock",
                "This particular route spends the continuous spell.",
            ),
            (
                "Raise Regina by 3; Synchro June Pride; recover Regina",
                "regina peacock june",
                "Regina remains future interaction/follow-up.",
            ),
            (
                "June Pride summons Fortuna + Peacock; place Rhapsodia",
                "june fortuna peacock trap",
                "Check zones and Deck targets.",
            ),
            (
                "Fortuna + Peacock make Dawn Dragster",
                "fortuna peacock dragster",
                "End on the trap and recovered Regina.",
            ),
        ],
        board="crystal dragster",
        usage="Use Crystal Wing against monster effects and Dragster against a Spell/Trap activation. Rhapsodia and Regina enable the opponent-turn Elfnote engine; these are not generic omni-negates.",
        follow="Keep Regina; Rhapsodia remains. Welcome Home was spent and must be re-established.",
    ),
    dict(
        id="tinia-spent-spell",
        title="Tinia as the last push · the two-Ars-Magna route",
        source="l11",
        lines=(1633, 1731),
        starters="tinia",
        steps=[
            (
                "Summon Tinia; place Citrinitas; search Medius",
                "tinia spell medius",
                "Scenario: earlier pushes were stopped; no assumption that all hand traps are exhausted.",
            ),
            (
                "Normal Medius summons Peacock; Tinia + Peacock make Strelitzia",
                "medius peacock tinia strelitzia",
                "Peacock searches Welcome Home; do not revive with Strelitzia yet.",
            ),
            (
                "Link Medius + Strelitzia into Purification; add Theorealized Medius",
                "medius strelitzia purification theo",
                "Peacock is in GY; retain Medius as insurance.",
            ),
            (
                "Summon Theorealized Medius; search Past Lull; summon second Medius",
                "theo past medius",
                "Medius’s summoned effect has already been used this turn.",
            ),
            (
                "Purification + Medius make S:P; banish Purification; search Earth",
                "purification medius sp theo earth",
                "Citrinitas has already searched: use only Earth and Fire.",
            ),
            (
                "Earth searches Fire; Fire summons Earth",
                "earth fire",
                "Do not try to reuse Citrinitas’s search.",
            ),
            (
                "S:P + Earth make Dharc; Fire revives",
                "sp earth dharc fire",
                "Intermediate Link supplies the needed revival trigger.",
            ),
            (
                "Fire banishes Earth; draw one",
                "fire earth",
                "The later Welcome Home needs a compatible send; use a real hand resource.",
            ),
            (
                "Dharc + Theorealized Medius make Mediclius; Earth revives",
                "dharc theo mediclius earth",
                "Sacrifice a potential Diactorus rather than prematurely spending Medius.",
            ),
            (
                "Earth + Fire make Photon Lord",
                "earth fire photon",
                "Now commit the remaining Elfnote push.",
            ),
            (
                "Welcome Home sends a WIND hand resource; summon Lucina; add Regina",
                "welcome lucina regina",
                "The source demonstrates Fuwalos; do not assume its random draw is guaranteed.",
            ),
            (
                "Regina sends Citrinitas; summon Peacock; make June Pride",
                "regina spell peacock june",
                "Recover Regina.",
            ),
            (
                "June Pride summons Fortuna + Strelitzia; place Rhapsodia",
                "june fortuna strelitzia trap",
                "Reserve the needed zones.",
            ),
            (
                "Strelitzia revives Peacock for Crystal Wing; trap sends Fortuna to revive Peacock",
                "strelitzia peacock crystal trap fortuna",
                "Welcome Home and Rhapsodia Attributes matter.",
            ),
            (
                "Peacock + Lucina make Dawn Dragster",
                "peacock lucina dragster",
                "Theorealized Medius was spent, not part of this endboard.",
            ),
        ],
        extra=[
            {
                "count": 1,
                "kind": "monster",
                "cards": [ids["fuwalos"]],
                "description": "WIND hand resource for the demonstrated Welcome Home send",
            }
        ],
        board="mediclius photon crystal dragster",
        usage="No Theorealized Medius remains. Prioritize the established negates and trap/Regina rotation, not an imaginary Diactorus.",
        follow="Regina in hand, Medius in GY, persistent Welcome Home/Rhapsodia.",
        branches=[
            (
                2,
                "Nibiru clears the board",
                "Preserve Medius in GY while clearing the center Token. Returning that Token does not revive Medius; continuation is unresolved unless another real monster/resource and unused effects make a legal line.",
                "nib",
            )
        ],
    ),
    dict(
        id="citrinitas-one-push",
        title="Citrinitas → Medius · Accel/Croc into the two-level-8 bridge",
        source="l12",
        lines=(1879, 1963),
        starters="spell",
        steps=[
            (
                "Citrinitas searches Medius; Normal Summon it and summon Peacock",
                "spell medius peacock",
                "This is the no-other-starter line, not the preferred use of Ars Magna.",
            ),
            (
                "Raise Peacock by 3; Medius + Peacock make Accel",
                "peacock medius accel",
                "This Level choice prevents June Pride later this turn.",
            ),
            (
                "Peacock searches Lucina; Accel revives Peacock",
                "peacock lucina accel",
                "Multiple triggers still require legal chain ordering.",
            ),
            (
                "Accel + Peacock make Crocodragon; draw one",
                "accel peacock croc",
                "Random draw is not a guaranteed extender.",
            ),
            (
                "Summon Lucina; search Tinia; Croc + Lucina make Purification",
                "lucina tinia croc purification",
                "Do not spend Medius in GY unnecessarily.",
            ),
            (
                "Purification searches Theorealized Medius; summon it and add Past Lull",
                "purification theo past",
                "Keep Tinia for after insulation.",
            ),
            (
                "Past Lull summons second Medius; make S:P with Purification",
                "past medius purification sp",
                "S:P banishes Purification; Theorealized Medius adds Earth.",
            ),
            (
                "Earth searches Fire; Fire summons Earth",
                "earth fire",
                "Citrinitas is already used.",
            ),
            (
                "S:P + Earth make Dharc; Fire revives",
                "sp earth dharc fire",
                "Intermediate Link enables the draw cycle.",
            ),
            (
                "Fire banishes Earth to draw; Dharc + Theorealized Medius make Mediclius",
                "fire earth dharc theo mediclius",
                "Earth revives from banishment; potential Diactorus is deliberately spent.",
            ),
            (
                "Earth + Fire make Photon Lord",
                "earth fire photon",
                "Do not substitute a nonexistent third Ars Magna.",
            ),
            (
                "Summon Tinia; place Welcome Home; send Tinia to summon Regina",
                "tinia welcome regina",
                "Finish Synchro-only after completing Links/Xyz.",
            ),
            (
                "Regina summons Fortuna; place Rhapsodia; send Fortuna to revive Peacock",
                "regina fortuna trap peacock",
                "The sent and revived Attributes must differ.",
            ),
            (
                "Regina + Peacock make Strelitzia; recover Regina",
                "regina peacock strelitzia",
                "Do not June Pride after the earlier Level-raise restriction.",
            ),
            (
                "Strelitzia revives Peacock; make Crystal Wing",
                "strelitzia peacock crystal",
                "This route does not end on Dragster.",
            ),
        ],
        board="mediclius photon crystal",
        usage="Use Photon Lord for monster interaction. Mediclius needs its actual arrow thresholds, not a blanket immunity assumption.",
        follow="Regina, Medius GY, Welcome Home and Rhapsodia are the remaining engine.",
        branches=[
            (
                1,
                "Peacock’s effect is negated by Veiler/Imperm",
                "The resolved negation changes the available level/lock; use Medius + Peacock as non-Link materials for Purification instead. Check current card text, not the failed Accel plan.",
                "imperm",
            )
        ],
    ),
    dict(
        id="lucina-earth-fire",
        title="Lucina + Earth + Fire · establish Photon Lord before Medius",
        source="l12",
        lines=(1965, 2037),
        starters="lucina earth fire",
        steps=[
            (
                "Summon Lucina; search Tinia before activating Ars Magna",
                "lucina tinia",
                "A real multi-card hand, rather than repeating the isolated-starter search.",
            ),
            (
                "Earth searches Wind; Wind searches Citrinitas; Fire summons Wind",
                "earth wind spell fire",
                "Save Citrinitas’s search for Theorealized Medius.",
            ),
            (
                "Link Lucina + Wind into S:P; Earth and Fire revive",
                "lucina wind sp earth fire",
                "No Power Patron in GY yet; do not waste Purification’s search.",
            ),
            (
                "Fire banishes Wind and draws; Earth + Fire make Photon Lord",
                "fire wind earth photon",
                "Wind revives on the Xyz Summon.",
            ),
            (
                "Citrinitas searches Theorealized Medius; S:P + Wind make Mediclius",
                "spell theo sp wind mediclius",
                "Now a Power Patron is on field.",
            ),
            (
                "Summon Theorealized Medius; search Past Lull; summon Tinia and place Welcome Home",
                "theo past tinia welcome",
                "Keep multiple pushes until after monster-negate insulation.",
            ),
            (
                "Past Lull summons Medius; Medius summons Peacock",
                "past medius peacock",
                "Medius is not using its GY effect.",
            ),
            (
                "Tinia + Peacock make Strelitzia; Peacock searches Junoldo",
                "tinia peacock strelitzia junoldo",
                "Regina can be accessed through Welcome Home.",
            ),
            (
                "Strelitzia revives Peacock; make Crystal Wing; scale Junoldo",
                "strelitzia peacock crystal junoldo",
                "Complete all Link plays first.",
            ),
            (
                "Welcome Home sends Medius; summon Regina and second Peacock",
                "welcome medius regina peacock",
                "The target Attribute must differ from the sent card.",
            ),
            (
                "Regina + Peacock make June Pride; recover Regina",
                "regina peacock june",
                "Peacock’s Level effect enables this pairing.",
            ),
            (
                "June Pride summons Peacock + Fortuna; place Rhapsodia",
                "june peacock fortuna trap",
                "Keep Regina in hand until the final trap send if used.",
            ),
            (
                "Fortuna + Peacock make Dragster; trap sends Regina to revive Strelitzia",
                "fortuna peacock dragster trap regina strelitzia",
                "Junoldo supplies draw/discard and recovery.",
            ),
        ],
        board="mediclius photon theo crystal dragster strelitzia",
        usage="The source describes a crowded board: check physical space before using June Pride and before taking optional draws. Free zones are resources.",
        follow="Welcome Home/Rhapsodia and Medius GY remain; Junoldo recovers a Power Patron.",
    ),
    dict(
        id="delayed-medius-effect",
        title="Lucina + Earth · save Medius’s summoned effect",
        source="l12",
        lines=(2051, 2087),
        starters="lucina earth",
        steps=[
            (
                "Summon Lucina; search Tinia",
                "lucina tinia",
                "Save Tinia to rebuild rather than making the first search an Ars Magna search.",
            ),
            (
                "Earth searches Wind; Wind searches Citrinitas",
                "earth wind spell",
                "Citrinitas searches Medius.",
            ),
            (
                "Normal Summon Medius; do not activate its summoned effect",
                "medius",
                "This deliberately preserves a later summoned effect after recovery.",
            ),
            (
                "Lucina + Medius make S:P; Earth and Wind revive",
                "lucina medius sp earth wind",
                "Tactical bridge endpoint, not a finished tournament endboard.",
            ),
            (
                "If no interruption: retain the staged bridge and choose the next push",
                "sp earth wind tinia",
                "No finished endboard is asserted at this checkpoint.",
            ),
        ],
        board="sp earth wind",
        usage="This is a staged bridge: do not pass assuming these are the full interruptions of the long route. The point is reserving Medius/Tinia rather than exhausting them.",
        follow="Continue according to interaction. Under Nibiru, a real monster from hand can be shuffled for Medius’s GY summon and then its unused summoned effect.",
        branches=[
            (
                3,
                "Nibiru resolves; retain a monster in hand",
                "Shuffle the spare monster for Medius from GY, then use its still-unused summoned effect. The token can be linked away with a DARK body if needed.",
                "nib",
            )
        ],
    ),
    dict(
        id="nervedo-nonfinito",
        title="Nervedo + Spell/Trap · Non-Finito into Photon Lord",
        source="l13",
        lines=(2287, 2339),
        starters="nervedo",
        extra=[
            {"count": 1, "kind": "spell-trap", "description": "Discard for Non-Finito"}
        ],
        steps=[
            (
                "Discard a Spell/Trap and Tribute Nervedo from hand for Non-Finito",
                "nervedo nonfinito",
                "A hand Pendulum goes to GY, not the face-up Extra Deck.",
            ),
            (
                "Non-Finito sets Citrinitas; activate it to search Earth",
                "nonfinito spell earth",
                "Citrinitas counts as an Artmage card for the Set.",
            ),
            (
                "Earth searches Fire; Fire summons Earth",
                "earth fire",
                "Nervedo already supplies the Power Patron in GY.",
            ),
            (
                "Non-Finito + Earth make Purification; Fire revives",
                "nonfinito earth purification fire",
                "Purification searches Theorealized Medius.",
            ),
            (
                "Summon Theorealized Medius; search Past Lull",
                "theo past",
                "Wait to banish for the Fire draw until this is on field.",
            ),
            (
                "Fire banishes Earth; draw one; Theorealized Medius searches Wind",
                "fire earth theo wind",
                "No specific drawn card is assumed.",
            ),
            (
                "Wind searches a second Citrinitas; save it",
                "wind spell",
                "Requires a second copy in Deck; cannot search again with that name this turn.",
            ),
            (
                "Purification + Fire make Mediclius; Earth and Wind revive",
                "purification fire mediclius earth wind",
                "Both banished monsters respond to the Link Summon.",
            ),
            (
                "Earth + Wind make Photon Lord",
                "earth wind photon",
                "Bridge endpoint before returning to Elfnote.",
            ),
            (
                "Past Lull summons Medius; search Vidolium",
                "past medius vidolium",
                "The next Elfnote access needs further Nervedo/Peacock sequencing.",
            ),
        ],
        board="mediclius photon theo medius",
        usage="An insulated bridge board, not the full Synchro finish. Use remaining resources to access Peacock; do not claim an unused Elfnote negate already exists.",
        follow="Vidolium can revive Nervedo, supplying more Link material and a Peacock when Nervedo leaves the field. Past Lull was spent.",
        branches=[
            (
                1,
                "Ash negates Non-Finito’s Set effect",
                "If an appropriate Normal Summonable monster remains, use it with Non-Finito to make Purification; Nervedo in GY keeps the search live. The spare monster is an extra requirement.",
                "ash",
            )
        ],
    ),
    dict(
        id="treasure-one-push",
        title="Pendulum Treasure · seed the grave before Purification",
        source="l13",
        lines=(2413, 2489),
        starters="treasure",
        extra=[
            {
                "count": 1,
                "kind": "monster",
                "cards": [ids["fuwalos"]],
                "description": "Additional WIND send for the illustrated final Rhapsodia/Dragster finish",
            }
        ],
        steps=[
            (
                "Pendulum Treasure places Vidolium face-up in Extra Deck; search Terminus",
                "treasure vidolium terminus",
                "This is not the Nervedo-as-E-Tele branch.",
            ),
            (
                "Terminus sends that Vidolium to GY; search Medius",
                "terminus vidolium medius",
                "Only Power Patron monsters may attack this turn.",
            ),
            (
                "Normal Medius summons Nervedo; Link both into Purification",
                "medius nervedo purification",
                "Vidolium in GY enables Purification at activation.",
            ),
            (
                "Nervedo summons Peacock; Purification searches Theorealized Medius",
                "nervedo peacock purification theo",
                "This still exposes interruption windows; no guaranteed win claim.",
            ),
        ]
        + [
            relay[0],
            (
                "Past Lull summons a second Medius",
                "past medius",
                "The summoned Medius effect was already used; no additional search.",
            ),
        ]
        + [
            (
                "Purification + Medius make S:P; banish Purification; search Earth",
                "purification medius sp theo earth",
                "Medius’s once-per-turn summoned effect is already used; do not add another Vidolium here.",
            ),
            (
                "Earth → Wind → Citrinitas → Fire; Fire summons Wind",
                "earth wind spell fire",
                "Citrinitas has not searched earlier on this route.",
            ),
            (
                "Peacock + Wind make Crocodragon; draw and search Lucina",
                "peacock wind croc lucina",
                "No Peacock Level increase is needed for the Level 9 Synchro.",
            ),
            (
                "Medius in GY returns Croc to Extra Deck and revives",
                "medius croc",
                "This spends the GY insurance; do not label this fully Nibiru-safe.",
            ),
            (
                "S:P + Medius make Mediclius; Earth and Fire revive",
                "sp medius mediclius earth fire",
                "Restore two bodies at the arrows where supported.",
            ),
            (
                "Fire banishes Wind; draw; Earth + Fire make Photon Lord; Wind revives",
                "fire wind earth photon",
                "Keep room for the Elfnote finish.",
            ),
            (
                "Summon Lucina; add Regina; Regina sends Lucina and summons Peacock",
                "lucina regina peacock",
                "Requires the second Peacock in Deck.",
            ),
            (
                "Peacock raises Regina; make June Pride; recover Regina",
                "peacock regina june",
                "June Pride then returns itself.",
            ),
            (
                "June Pride summons Tinia + Peacock; Tinia places Welcome Home",
                "june tinia peacock welcome",
                "Known historical dependency: Tinia.",
            ),
            (
                "Welcome Home sends Wind; summon Fortuna and place Rhapsodia",
                "welcome wind fortuna trap",
                "Commit Synchro restriction only now.",
            ),
            (
                "Fortuna + Peacock make Strelitzia; revive Peacock for Crystal Wing",
                "fortuna peacock strelitzia crystal",
                "This uses Strelitzia’s revival.",
            ),
            (
                "Rhapsodia sends the extra Fuwalos; revive Peacock; make Dragster with Tinia",
                "trap fuwalos peacock tinia dragster",
                "Not literally a one-card finish: the supplied extra send is required.",
            ),
        ],
        board="mediclius photon crystal dragster theo",
        usage="The printed full finish uses an additional hand resource. Do not count it as a strict one-card route or claim earlier Nibiru immunity.",
        follow="Regina remains; Welcome Home/Rhapsodia persist. Medius GY effect was used this turn.",
    ),
    dict(
        id="lucina-nervedo-recovery",
        title="Stopped Lucina + Nervedo · rebuild the Power Patron bridge",
        source="l13",
        lines=(2493, 2537),
        starters="lucina nervedo",
        extra=[
            {"count": 1, "kind": "spell-trap", "description": "Discard for Non-Finito"}
        ],
        steps=[
            (
                "Summon Lucina; its search is stopped",
                "lucina",
                "Scenario assumes negation, not removal: Lucina remains usable as material.",
            ),
            (
                "Discard Spell/Trap; Tribute Nervedo from hand for Non-Finito",
                "nervedo nonfinito",
                "Put a Power Patron in GY independently of the stopped Lucina.",
            ),
            (
                "Non-Finito sets Citrinitas; Lucina + Non-Finito make Purification",
                "lucina nonfinito purification spell",
                "Use Purification before committing Citrinitas’s search.",
            ),
            (
                "Purification adds Theorealized Medius; summon it and add Past Lull",
                "purification theo past",
                "This continuation assumes Purification resolves.",
            ),
            (
                "Past Lull summons Medius; search Vidolium",
                "past medius vidolium",
                "A second independent push is still valuable.",
            ),
            (
                "Purification + Medius make S:P; banish Purification; add Earth",
                "purification medius sp theo earth",
                "Do not spend the GY Medius yet.",
            ),
            (
                "Earth searches Fire; Fire summons Earth",
                "earth fire",
                "Citrinitas was set but has not been used; this line chooses the two-8 package.",
            ),
            (
                "S:P + Theorealized Medius make Mediclius; Fire revives",
                "sp theo mediclius fire",
                "Sacrifice the Diactorus resource; this route skips the optional draw.",
            ),
            (
                "Earth + Fire make Photon Lord; Vidolium revives Nervedo and searches Junoldo",
                "earth fire photon vidolium nervedo junoldo",
                "Tactical endpoint: Normal Summon is still available.",
            ),
        ],
        board="mediclius photon nervedo",
        usage="This is a recovery bridge, not an already-complete Elfnote endboard. Theo was spent. Further Peacock access requires linking Nervedo with another body.",
        follow="Scale Junoldo before any later summon triggers; keep Medius GY and an unused Normal Summon for rebuilding.",
    ),
    dict(
        id="fuwalos-low-draw",
        title="Lucina + Earth under Fuwalos · bank opponent-turn plays",
        source="l12",
        lines=(2137, 2209),
        starters="lucina earth",
        steps=[
            (
                "Fuwalos resolved: summon Lucina and search Peacock",
                "lucina peacock fuwalos",
                "Different objective: minimize summons from Deck/Extra, not maximize the solitaire board.",
            ),
            (
                "Normal Peacock; Lucina + Peacock make Dawn Dragster; search Fortuna",
                "peacock lucina dragster fortuna",
                "This Synchro is the first illustrated Fuwalos draw.",
            ),
            (
                "Summon Fortuna; place Rhapsodia; Earth searches Wind",
                "fortuna trap earth wind",
                "Hand summons and banishment summons are not Fuwalos draws.",
            ),
            (
                "Wind searches Citrinitas; it searches Fire; Fire summons Earth",
                "wind spell fire earth",
                "Earth is the desired first interruption for this half-board plan.",
            ),
            (
                "Fortuna + Earth make Purification; Wind and Fire revive",
                "fortuna earth purification wind fire",
                "This Link is the second illustrated draw.",
            ),
            (
                "Purification searches Theorealized Medius; summon it; search Theorealize",
                "purification theo theorealize",
                "The source initially mentions Past Lull, then states Theorealize can be chosen when not opened; this route explicitly takes that choice.",
            ),
            (
                "Fire banishes Earth to draw; Theorealize sends Medius to GY",
                "fire earth theorealize medius",
                "Do not activate a Deck-summoning Past Lull under Fuwalos without budgeting another draw.",
            ),
            (
                "Medius returns Fire to Deck and revives; search Vidolium",
                "medius fire vidolium",
                "Preserve hand resources by returning the body that already drew.",
            ),
            (
                "Vidolium revives Peacock; search and scale Junoldo",
                "vidolium peacock junoldo",
                "Keep Peacock’s on-field Extra Deck restriction in mind before a Quick Link.",
            ),
        ],
        board="purification dragster theo peacock wind medius",
        usage="On their turn, use Peacock’s Synchro line before Quick Linking if its field restriction blocks Links. Wind can banish a Spell/Trap with Citrinitas plus a Power Patron Link; Purification can then become Mediclius and Theo can become Diactorus. Check arrows and free zones.",
        follow="Earth remains banished for an appropriate summon trigger. Junoldo/Rhapsodia can yield further resources. Do not quote the creator’s interruption count as independent guaranteed effects.",
        branches=[
            (
                1,
                "Already have another body: choose Strelitzia instead",
                "The route’s draw budget and opponent-turn options change; the source prefers Dragster for this exact hand. This is an explicit decision point, not an automatic upgrade.",
                "fuwalos",
            )
        ],
    ),
    dict(
        id="purulia-regina-chain",
        title="Regina + Peacock under Purulia · summon before it resolves",
        source="endboard",
        lines=(1403, 1455),
        starters="regina peacock wind spell fuwalos",
        steps=[
            (
                "Chain Regina to Purulia; send Peacock and summon Regina to center",
                "regina peacock purulia",
                "Regina resolves before Purulia starts applying. Requires a legal send and empty center zone.",
            ),
            (
                "Regina summons second Peacock from Deck",
                "regina peacock",
                "Deck summons do not feed Purulia.",
            ),
            (
                "Regina + Peacock make Strelitzia; recover Regina and search Welcome Home",
                "regina peacock strelitzia welcome",
                "Do not use the Synchro-locking revival yet.",
            ),
            (
                "Wind searches a second Citrinitas; activate one Citrinitas to search Earth",
                "wind spell earth",
                "The illustrated hand already has Citrinitas.",
            ),
            (
                "Earth searches Fire; Fire summons Wind",
                "earth fire wind",
                "Use banishment rather than hand summons.",
            ),
            (
                "Strelitzia + Wind make Purification; Earth and Fire revive",
                "strelitzia wind purification earth fire",
                "Search Past Lull rather than summoning Theorealized Medius from hand.",
            ),
            (
                "Fire banishes Wind and draws; Earth + Fire make Photon Lord; Wind revives",
                "fire wind earth photon",
                "No prescribed drawn extender is required.",
            ),
            (
                "Purification + Wind make Mediclius; Past Lull summons Medius",
                "purification wind mediclius past medius",
                "Past Lull was searched in the preceding step.",
            ),
            (
                "Medius adds Vidolium; Welcome Home sends Fuwalos and summons Fortuna",
                "medius vidolium welcome fuwalos fortuna",
                "The Fuwalos in the specified opening hand is the WIND send.",
            ),
            (
                "Fortuna places Rhapsodia; Vidolium revives Peacock and searches Junoldo",
                "fortuna trap vidolium peacock junoldo",
                "No Theorealized Medius hand summon.",
            ),
            (
                "Scale Junoldo; Peacock + Fortuna make June Pride",
                "junoldo peacock fortuna june",
                "Use the Peacock Level increase on Fortuna.",
            ),
            (
                "June Pride summons Strelitzia + Lucina; Lucina searches Regina",
                "june strelitzia lucina regina",
                "Summon from Deck/GY, not hand, under Purulia.",
            ),
        ],
        board="mediclius photon medius strelitzia lucina",
        usage="This route stops at the source’s pre-finish Elfnote rotation, rather than inventing a precise final Synchro. The zero-draw assertion assumes only the listed sources and timings; any extra hand summon changes it.",
        follow="Regina remains for their turn. Welcome Home and Rhapsodia persist; Strelitzia’s available effect is a further option.",
        branches=[
            (
                0,
                "Purulia already resolved before Regina was activated",
                "Do not claim a zero-draw opening: the Regina hand summon now feeds Purulia. Keep subsequent summons in Deck/GY/banishment where possible.",
                "purulia",
            )
        ],
    ),
]
combos: list[Combo] = []
route: dict[str, Any]
for route in routes:
    route_source: str = "route-" + route["id"]
    sources.append(
        Source(
            id=route_source,
            title="Trif route: " + route["title"],
            kind="creator",
            path=str(transcript),
            start_line=route["lines"][0],
            end_line=route["lines"][1],
            sha256=digest,
            notes="Source sequence checked against the supplied transcript; not a card-ruling certification.",
        )
    )
    steps: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []
    action: str
    keys: str
    explanation: str
    index: int
    for index, (action, keys, explanation) in enumerate(route["steps"]):
        step: dict[str, Any] = dict(
            id=f"s{index + 1}",
            action=action,
            cards=[ids[key] for key in keys.split()],
            phase="Opening"
            if index < 3
            else "Relay"
            if index < len(route["steps"]) - 4
            else "Finish",
            explanation=explanation,
            citations=[route_source],
        )
        if "center" in action:
            step["zone"] = "Center Main Monster Zone"
        if "Welcome Home sends" in action or "Strelitzia revives" in action:
            step["locks_added"] = [
                "Synchro-only Extra Deck restriction: check the resolving effect before continuing."
            ]
        steps.append(step)
        if index:
            edges.append(
                dict(
                    id=f"e{index}",
                    source=f"s{index}",
                    target=f"s{index + 1}",
                    condition="Continue",
                    category="continue",
                )
            )
    outcomes: list[dict[str, Any]] = [
        dict(
            id="main",
            step=steps[-1]["id"],
            board=[ids[key] for key in route["board"].split()],
            usage=route["usage"],
            follow_up=route["follow"],
            resources=[
                "Read the final steps for exact retained resources; random draws are unknown."
            ],
        )
    ]
    branch: tuple[int, str, str, str]
    for index, branch in enumerate(route.get("branches", [])):
        at, condition, action, key = branch
        branch_id: str = f"b{index + 1}"
        steps.append(
            dict(
                id=branch_id,
                action=action,
                cards=[ids[key]],
                phase="Interaction",
                explanation="Tactical response endpoint; the normal route does not automatically resume. Re-evaluate unused effects, zones and materials.",
                citations=[route_source],
            )
        )
        edges.append(
            dict(
                id=f"branch{index + 1}",
                source=f"s{at + 1}",
                target=branch_id,
                condition=condition,
                category="interruption",
            )
        )
        outcomes.append(
            dict(
                id=f"fallback{index + 1}",
                step=branch_id,
                board=[],
                usage="No fixed endboard asserted for this conditional response.",
                follow_up="Continue only after checking the explicitly described requirements.",
            )
        )
    used: set[int] = {cid for step in steps for cid in step["cards"]} | {
        ids[key] for key in route["board"].split()
    }
    combos.append(
        Combo(
            id=route["id"],
            title=route["title"],
            variant="Trif · Elfnote / Ars Magna / Power Patron",
            starters=[ids[key] for key in route["starters"].split()],
            requirements=route.get("extra", []),
            entry="s1",
            steps=steps,
            branches=edges,
            outcomes=outcomes,
            citations=[route_source],
            review="source-checked",
            review_notes="Actions and conditions summarized from cited lines. Card text is available for inspection; no simulator or judge certification.",
            legality="historical",
            warnings=[
                "Historical teaching: incompatible Forbidden cards or unverified current card availability. Not a current-format tournament recommendation."
            ],
            assumptions=[
                "No unlisted interaction unless a branch explicitly says otherwise.",
                "Starting Deck contains the cards named in the steps; hard-drawn one-of targets may require a different line.",
                "Bridge/tactical endpoints are labeled and do not assert the full solitaire endboard.",
            ],
            deck_requirements={
                "main": sorted(
                    used
                    & {
                        ids[k]
                        for k in (
                            "lucina",
                            "tinia",
                            "regina",
                            "fortuna",
                            "peacock",
                            "welcome",
                            "trap",
                            "medius",
                            "theo",
                            "past",
                            "theorealize",
                            "earth",
                            "wind",
                            "fire",
                            "spell",
                            "vidolium",
                            "nervedo",
                            "junoldo",
                            "terminus",
                        )
                    }
                ),
                "extra": sorted(
                    used
                    & {
                        ids[k]
                        for k in (
                            "june",
                            "strelitzia",
                            "purification",
                            "mediclius",
                            "sp",
                            "dharc",
                            "photon",
                            "crystal",
                            "dragster",
                            "accel",
                            "croc",
                            "nonfinito",
                        )
                    }
                ),
            },
        )
    )
# Deck prerequisites encode actual copy requirements, not just distinct names.
combo: Combo
for combo in combos:
    for alias in ("peacock",):
        if combo.id not in (
            "delayed-medius-effect",
            "nervedo-nonfinito",
            "lucina-nervedo-recovery",
            "fuwalos-low-draw",
        ):
            combo.deck_requirements["main"].append(ids[alias])
    if combo.id == "regina-discard":
        combo.deck_requirements["main"].append(ids["regina"])
    if combo.id in ("tinia-spent-spell", "citrinitas-one-push", "treasure-one-push"):
        combo.deck_requirements["main"].append(ids["medius"])
    if combo.id in ("nervedo-nonfinito", "purulia-regina-chain"):
        combo.deck_requirements["main"].append(ids["spell"])
    targets: Counter[int] = Counter(combo.deck_requirements["main"]) - Counter(
        combo.starters
    )
    combo.deck_targets = list(targets.elements())
    for edge in combo.branches:
        if (combo.id == "delayed-medius-effect" and edge.id == "branch1") or (
            combo.id == "nervedo-nonfinito" and edge.category == "interruption"
        ):
            edge.requirements = [
                Requirement(
                    count=1,
                    kind="monster",
                    description="An additional usable monster for the stated recovery",
                )
            ]
sections: list[Section] = []
section_data: list[tuple[str, str, str, str, str]] = [
    (
        "overview",
        "A Link deck with an Elfnote finish",
        "Trif’s system uses Elfnote to test interaction, builds a Power Patron/Theorealize/Ars Magna relay, establishes insulation, then commits the remaining Elfnote push. This site teaches those decisions without repeating the source’s guaranteed-win claims. All extracted routes are historical/unverified against the October 19 TCG Advanced snapshot. A replacement current-legal build is not invented.",
        "lucina purification theo earth photon",
        "roles",
    ),
    (
        "engines",
        "Three engines, different jobs",
        "Elfnote: center-zone starters and the final Synchro push. Power Patron: get a named Power Patron into the GY so Purification can search; Nervedo and Pendulum Treasure create independent pushes. Ars Magna: banishment-based extenders and rank-8 material; Citrinitas supplies a search once while face-up and makes Ars Magna field effects Quick only while you control a Power Patron Link. Earth triples original ATK of Power Patron Links for the turn; Fire permits up to three attacks on monsters. These conditions matter more than a raw interruption count.",
        "lucina peacock nervedo treasure earth wind fire spell",
        "roles",
    ),
    (
        "interaction",
        "Playing through interaction",
        "Droll: in the historical build, make the first search Tinia/Regina rather than spend an Ars Magna search first; Tinia is now Forbidden, so this is not current-format advice. Fuwalos: budget Deck/Extra summons and bank Quick Link/Diactorus plays for their turn, not a free Photon Lord draw. Purulia: chain Regina before resolution if legal, then prefer Deck/GY/banishment summons; do not assume a skipped activation proves they do not hold it. Nibiru: preserve Medius in GY and a way to free the center zone. Negation: distinguish a stopped effect from removal; only the former leaves the body for the advertised Link recovery.",
        "droll fuwalos purulia nib imperm",
        "droll",
    ),
    (
        "endboard",
        "Spend interaction in the right order",
        "Photon Lord is monster interaction, Crystal Wing is monster-effect negation, and Dragster answers a Spell/Trap activation—not three interchangeable omni-negates. Mediclius’s immunity depends on two pointed-to monsters. Use Mediclius’s opponent-turn banish before converting Theorealized Medius into Diactorus when you need space. Citrinitas needs a Power Patron Link for Ars Magna Quick Effects. Use a center-zone Dragster before Rhapsodia sends it; reserve zones for June Pride. Every conditional effect is not an independent guaranteed interruption.",
        "mediclius photon crystal dragster theo diactorus trap",
        "endboard",
    ),
    (
        "second",
        "Going second: pressure before the final push",
        "Use early S:P/Dharc/Selene/Accesscode pushes to draw answers before the Purification→Mediclius finish. Ars Magna can revive on qualifying opponent summons as well as your own. Preserve Earth’s ATK boost and Fire’s attack permission for Mediclius; check real damage, arrow conditions, attack restrictions and opposing effects rather than assume lethal. Do not activate a Synchro-only restriction before finishing the Link plan. Terminus permits only Power Patron attackers; S:P’s on-summon effect also restricts direct attacks that turn. The opponent’s exact board changes the route: this section is a sourced strategy note, not a universal board-breaking script.",
        "dharc selene accesscode sp mediclius earth fire terminus",
        "otk",
    ),
    (
        "follow-up",
        "Turn three: keep repeatable resources",
        "Welcome Home is reusable each turn; Citrinitas searches only once while face-up. When the Ars Magna Quick Effects are no longer needed, the source prefers spending used Citrinitas rather than Welcome Home. Medius in GY is insurance and follow-up, not a free body to spend thoughtlessly. Keep Regina and recover Vidolium where possible. Vidolium’s Extra Deck/GY summon requires returning a Fusion, Synchro and Xyz from field/GY; inspect the actual summon and zone conditions. Never assume a Token returned to the Deck actually returns or guarantees Medius summons.",
        "welcome spell medius regina vidolium",
        "follow",
    ),
    (
        "variants",
        "Keep creator preference separate from tournament evidence",
        "Trif prefers the small Nervedo/Pendulum Treasure package alongside Elfnote and Ars Magna. His no-large-Power-Patron variant trades Nervedo and two Treasures for additional Earth, Wind and Vidolium; he discusses Kusanagi instead of Non-Finito. This is creator opinion, not statistically proven superiority. Tournament lists below are separate Artmage, Elfnote, and mixed Power Patron Elfnote builds. Published results and legality checks can conflict; retain both with warnings.",
        "nervedo treasure vidolium nonfinito",
        "variants",
    ),
]
for key, title, body, keys, citation in section_data:
    sections.append(
        Section(
            id=key,
            title=title,
            body=body,
            cards=[ids[k] for k in keys.split()],
            citations=[citation],
        )
    )
guide: Guide = Guide(
    id="trif-medius",
    title="Medius / Power Patron",
    subtitle="Trif’s field guide · Elfnote × Ars Magna × Power Patron",
    version=digest[:12] + "-1",
    warnings=[
        "TCG Advanced only · snapshot October 28, 2026 / banlist October 19.",
        "Historical teaching: Tinia, Crystal Wing and Dawn Dragster are Forbidden. Current-format recommendations are intentionally empty until a legal replacement is researched.",
        "Not a duel simulator or judge ruling. Use for preparation, not electronic assistance during a sanctioned match.",
    ],
    sections=sections,
    combos=combos,
)
guide.intro = "Elfnote × Ars Magna × Power Patron. Trif’s sequencing, mapped into a source-linked playbook—with the costs, forks and follow-up left in."
guide.hero_cards = [ids["medius"], ids["mediclius"]]
guide.engine_groups = [
    EngineGroup(
        title=title, description=description, cards=[ids[key] for key in keys.split()]
    )
    for title, description, keys in [
        ("Elfnote", "Open a door. Save a push.", "lucina peacock regina"),
        (
            "Power Patron",
            "Put the right name in the GY.",
            "medius nervedo purification",
        ),
        ("Ars Magna", "Banish. Bridge. Come back.", "earth wind fire"),
    ]
]
guide.pathway = [
    EngineGroup(title=title, description=description)
    for title, description in [
        ("Test the response", "Elfnote"),
        ("Build the bridge", "Power Patron"),
        ("Insulate the push", "Ars Magna"),
        ("Commit last", "Elfnote finish"),
    ]
]
guide.evidence_notes = [
    "YGOPRODeck corroboration is unavailable (HTTP 403). Three lists from one database, three distinct variant cohorts (n=1 each).",
    "Published list legality conflicts are retained as findings, not silently repaired.",
]
guide = Guide.model_validate(guide.model_dump())
all_ids: set[int] = set(ids.values()) | {
    cid for deck in decks for cid in deck.main + deck.extra + deck.side
}
cards: dict[int, Card] = load_cards(database, all_ids)

card: Card
for card in cards.values():
    card.art = f"/generated/art/{card.id}.jpg"
for alias, cid in ids.items():
    cards[cid].aliases.append(alias)
dataset: Dataset = Dataset(
    cards=list(cards.values()), sources=sources, decks=decks, guides=[guide]
)
(root / "cards.json").write_text(
    json.dumps(
        [c.model_dump(mode="json") for c in dataset.cards], ensure_ascii=False, indent=2
    )
)
(root / "sources.json").write_text(
    json.dumps(
        [s.model_dump(mode="json") for s in sources], ensure_ascii=False, indent=2
    )
)
(root / "decks.json").write_text(
    json.dumps([d.model_dump(mode="json") for d in decks], ensure_ascii=False, indent=2)
)
(root / "guides/trif-medius.json").write_text(guide.model_dump_json(indent=2))
headings: list[tuple[int, str]] = [
    (i, line)
    for i, line in enumerate(text.splitlines(), 1)
    if line.startswith("## Lesson ")
]
coverage: list[dict[str, Any]] = []
for index, (start, title) in enumerate(headings):
    end = (
        headings[index + 1][0] - 1
        if index + 1 < len(headings)
        else len(text.splitlines())
    )
    number: re.Match[str] | None = re.search(r"Lesson (\d+)", title)
    lesson: int = int(number[1]) if number else 0
    covered: bool = lesson in (
        3,
        4,
        5,
        6,
        9,
        10,
        11,
        12,
        13,
        16,
        17,
        18,
        19,
        22,
        23,
        24,
    )
    coverage.append(
        dict(
            lesson=lesson,
            title=title[:180],
            start_line=start,
            end_line=end,
            status="extracted" if covered else "intentionally deferred",
            note="Original summaries/routes present; only cited passages source-checked, not the whole lesson."
            if covered
            else "Not included in v1; replays/videos mentioned without supplied content remain unavailable.",
        )
    )
(root / "guides/trif-coverage.json").write_text(
    json.dumps(
        dict(
            source_sha256=digest,
            lessons=coverage,
            route_count=len(combos),
            scope="Teaching routes include labeled tactical bridges; no current-legal complete routes certified.",
        ),
        indent=2,
    )
)
print(
    f"Authored {len(combos)} routes, {len(cards)} cards, {len(decks)} decks; all canonical references validated."
)
