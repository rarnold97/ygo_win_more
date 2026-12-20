from datetime import date

from yugioh_tools import research
from yugioh_tools.models import Deck, UsageReport
from yugioh_tools.research import deduplicate_decks, summarize_usage


def test_mirrors_and_different_lists() -> None:
    a: Deck = Deck(
        id="a",
        event="Regional",
        player="Alice",
        event_date=date(2026, 10, 25),
        main=[1, 1, 2],
        sources=["one"],
        format="TCG Advanced",
        variant="Power Patron",
        banlist="2026-10-19",
    )
    b: Deck = a.model_copy(update={"id": "b", "main": [2, 1, 1], "sources": ["two"]})
    c: Deck = a.model_copy(update={"id": "c", "main": [1, 2, 3]})
    result: list[Deck] = deduplicate_decks([a, b, c])
    assert len(result) == 2
    assert result[0].sources == ["one", "two"]
    assert a.sources == ["one"]


def test_optional_variant_does_not_split_mirror_evidence() -> None:
    original: Deck = Deck(
        id="original",
        event="Regional",
        player="Alice",
        event_date=date(2026, 10, 25),
        main=[1],
        format="TCG Advanced",
        variant="Power Patron",
    )
    mirror: Deck = original.model_copy(
        update={"id": "mirror", "variant_id": "power-patron"}
    )
    decks: list[Deck] = [original, mirror]
    redirects: dict[str, str] = {}
    deduplicate_decks(decks, redirects=redirects)
    usage: UsageReport = summarize_usage(decks)
    assert redirects == {"mirror": "original"}
    assert usage.denominator == 1
    assert usage.rows[0].decks == 1


def test_usage_and_empty() -> None:
    decks: list[Deck] = [
        Deck(
            id="a",
            main=[1, 1, 1, 2],
            format="TCG Advanced",
            variant="PP",
            event_date=date(2026, 10, 25),
            banlist="x",
        ),
        Deck(
            id="b",
            main=[2],
            format="TCG Advanced",
            variant="PP",
            event_date=date(2026, 10, 26),
            banlist="x",
        ),
    ]
    report: UsageReport = summarize_usage(decks)
    assert report.denominator == 2
    assert report.rows[0].inclusion_rate == 1
    assert report.rows[1].inclusion_rate == 0.5
    assert report.rows[1].copies == {0: 1, 3: 1}
    assert summarize_usage([]).rows == []


def test_mixed_cohort_rejected() -> None:
    import pytest

    with pytest.raises(ValueError):
        summarize_usage(
            [
                Deck(format="TCG Advanced", variant="A"),
                Deck(format="TCG Advanced", variant="B"),
            ]
        )


def test_exact_name_resolution_rejects_ambiguity_without_reviewed_override() -> None:
    import pytest

    candidates: dict[str, list[int]] = {"Ancient Fairy Dragon": [25862681, 25862701]}
    with pytest.raises(ValueError, match="Ambiguous exact card name"):
        research.resolve_card_name("Ancient Fairy Dragon", candidates)
    assert (
        research.resolve_card_name(
            "Ancient Fairy Dragon",
            candidates,
            {"Ancient Fairy Dragon": 25862681},
        )
        == 25862681
    )
    with pytest.raises(ValueError, match="not a candidate"):
        research.resolve_card_name(
            "Ancient Fairy Dragon",
            candidates,
            {"Ancient Fairy Dragon": 1},
        )


def test_tournament_import_uses_identity_safe_resolution() -> None:
    import pytest

    from yugioh_tools.research import parse_yugiohmeta_html

    html: str = '<a href="/cards/Ancient%20Fairy%20Dragon">card</a><div class="extra-side-deck x"></div><div class="extra-side-deck x">Side Deck</div>'
    candidates: dict[str, list[int]] = {"Ancient Fairy Dragon": [25862681, 25862701]}
    with pytest.raises(ValueError, match="Ambiguous exact card name"):
        parse_yugiohmeta_html(html, candidates)
    deck: Deck = parse_yugiohmeta_html(
        html, candidates, {"Ancient Fairy Dragon": 25862681}
    )
    assert deck.main == [25862681]


def test_yugiohmeta_visible_cards() -> None:
    from yugioh_tools.research import parse_yugiohmeta_html

    deck: Deck = parse_yugiohmeta_html(
        '<div class="card-container x"><img alt="2 copies"><a href="/cards/Test%20Card">card</a></div><div class="extra-side-deck x"><div class="card-container x"><a href="/cards/Other">card</a></div></div><div class="extra-side-deck x">Side Deck</div>',
        {"Test Card": [1], "Other": [2]},
    )
    assert deck.main == [1, 1]
    assert deck.extra == [2]
    assert deck.side == []


def test_multiple_cards_in_rendered_container() -> None:
    from yugioh_tools.research import parse_yugiohmeta_html

    deck: Deck = parse_yugiohmeta_html(
        '<div class="card-container x"><img alt="2 copies"><a href="/cards/A">A</a><div class="card x"><a href="/cards/B">B</a></div></div><div class="extra-side-deck x"></div><div class="extra-side-deck x">Side Deck</div>',
        {"A": [1], "B": [2]},
    )
    assert deck.main == [1, 1, 2]


def test_variant_labels_do_not_split_mirrors_or_pool_usage() -> None:
    first: Deck = Deck(
        id="a",
        event="Regional",
        player="Alice",
        event_date=date(2026, 10, 19),
        variant="One",
        main=[1],
    )
    second: Deck = first.model_copy(update={"id": "b", "variant": "Two"})
    import pytest

    second.event = "  REGIONAL "
    first.player = "Alice Smith"
    second.player = "alice   smith"
    assert len(deduplicate_decks([first, second])) == 1
    with pytest.raises(ValueError, match="cohort"):
        summarize_usage([first, second])


def test_conflicting_variant_ids_do_not_pool_usage() -> None:
    import pytest

    with pytest.raises(ValueError, match="cohort"):
        summarize_usage([Deck(variant_id="pure"), Deck(variant_id="tri")])
