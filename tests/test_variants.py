from pathlib import Path

import pytest
from pydantic import ValidationError

from yugioh_tools.models import Deck
from yugioh_tools.variants import Classification, Quorum, RuleSet, classify

CORE: list[int] = [45536531, 7293697]
TRI: list[int] = [56196385, 14816857, 87209160]
FERRIJIT: int = 26847978


@pytest.fixture
def rules() -> RuleSet:
    return RuleSet.model_validate_json(Path("data/research/engines.json").read_bytes())


@pytest.mark.parametrize(
    ("main", "extra", "variant", "tags"),
    [
        (TRI, [FERRIJIT, 30581601], "tri-brigade", {"tri-brigade"}),
        ([8633261, 34022970], [7511613], "ryzeal", {"ryzeal"}),
        (
            TRI + [31425736, 68810435, 10966439],
            [FERRIJIT, 30581601, 67098897],
            "yummy-tri-brigade",
            {"yummy", "tri-brigade"},
        ),
        (
            [79875176, 29436665, 21296502, 53183600, 90960358],
            [71808988],
            "ftk",
            {"ftk"},
        ),
    ],
)
def test_engine_signals(
    rules: RuleSet, main: list[int], extra: list[int], variant: str, tags: set[str]
) -> None:
    result: Classification = classify(Deck(main=CORE + main, extra=extra), rules, {})
    assert (result.parent_id, result.variant_id, set(result.tags)) == (
        "toon",
        variant,
        tags,
    )
    assert set(result.matched_cards["toon"]) == set(CORE)
    assert result.override is None and result.rule_version == rules.version


@pytest.mark.parametrize(
    ("main", "extra", "side", "parent"),
    [
        (CORE + [57103969], [], [], "toon"),
        (CORE + [56196385] * 3, [FERRIJIT], [], "toon"),
        (CORE, [], TRI + [FERRIJIT], "toon"),
        (CORE, [FERRIJIT, 30581601], TRI, "toon"),
        (CORE + [79875176], [], [], "toon"),
        (CORE, [7511613], [], "toon"),
        (TRI, [FERRIJIT], [], None),
    ],
)
def test_weak_signals(
    rules: RuleSet,
    main: list[int],
    extra: list[int],
    side: list[int],
    parent: str | None,
) -> None:
    result: Classification = classify(
        Deck(main=main, extra=extra, side=side, title="Pure Toon"), rules, {}
    )
    assert (result.parent_id, result.variant_id) == (parent, None)


def test_competing_cores(rules: RuleSet) -> None:
    rules.cores["competitor"] = rules.cores["toon"]
    result: Classification = classify(
        Deck(main=CORE + TRI, extra=[FERRIJIT]), rules, {}
    )
    assert result.parent_id is result.variant_id is None
    assert {"competitor", "toon"} <= result.matched_cards.keys()


def test_review_only_applies_to_confirmed_composition(rules: RuleSet) -> None:
    # Lesson 51, Main and Extra. Zone order and Side choices are immaterial.
    deck: Deck = Deck(
        main=(
            [
                7293697,
                32236916,
                45536531,
                72921536,
                14558127,
                97268402,
                59438930,
                40366667,
                10045474,
                14883228,
            ]
            * 3
            + [33907039] * 2
            + [
                73628505,
                89997728,
                91500017,
                84211599,
                34314989,
                8915275,
                34298391,
                53094821,
            ]
        ),
        extra=[
            65741786,
            29301450,
            94259633,
            8264361,
            98462037,
            22850702,
            15982593,
            93483212,
            90091224,
            91279700,
            77675029,
            76504386,
            46772449,
            90448279,
            93039339,
        ],
    )
    result: Classification = classify(deck, rules, {})
    assert result.variant_id == "pure" and result.override and result.override.reason
    assert set(result.matched_cards["toon"]) == set(CORE)
    assert set(CORE) <= set(result.matched_cards["override"])
    deck.main[-1] = 56196385
    assert classify(deck, rules, {}).variant_id is None


@pytest.mark.parametrize(
    ("main", "extra", "variant"),
    [
        ([21296502, 53183600], [71808988], "combo-blue-eyes"),
        ([36270527, 62368221, 99753860, 37279096], [], "ars-magna"),
        ([21296502, 53183600, 29436665], [71808988], None),
    ],
)
def test_other_reviewed_packages(
    rules: RuleSet, main: list[int], extra: list[int], variant: str | None
) -> None:
    result: Classification = classify(Deck(main=CORE + main, extra=extra), rules, {})
    assert result.variant_id == variant


def test_verified_membership_corroborates_but_never_anchors(rules: RuleSet) -> None:
    deck: Deck = Deck(
        main=CORE + TRI + [10966439, 31425736], extra=[FERRIJIT, 93192592]
    )
    memberships: dict[int, list[int]] = {93192592: [0x1CA], 31425736: [0x1CA]}
    result: Classification = classify(deck, rules, memberships)
    assert (
        result.variant_id == "yummy-tri-brigade"
        and 93192592 in result.matched_cards["yummy"]
    )
    deck.main.remove(10966439)
    assert classify(deck, rules, memberships).tags == ["tri-brigade"]


@pytest.mark.parametrize(
    ("section", "key"),
    [("packages", "toon"), ("cores", "override"), ("packages", "override")],
)
def test_rule_load_rejects_evidence_key_collisions(
    rules: RuleSet, section: str, key: str
) -> None:
    payload: dict = rules.model_dump()
    payload[section][key] = payload["cores"]["toon"]
    with pytest.raises(ValidationError, match=key):
        RuleSet.model_validate(payload)


def test_overlapping_quorums_require_distinct_corroborators(rules: RuleSet) -> None:
    rules.cores["toon"].corroboration = [
        Quorum(zone="main", cards={10, 20, 30}, minimum=2),
        Quorum(zone="main", cards={10}, minimum=1),
    ]
    deck: Deck = Deck(main=[45536531, 10, 10, 20])
    assert classify(deck, rules, {}).parent_id is None
    deck.main.append(30)
    assert classify(deck, rules, {}).matched_cards["toon"] == [10, 20, 30, 45536531]
