from pathlib import Path
import pytest
from yugioh_tools.decks import parse_ydk, parse_ydke, to_ydk, to_ydke
from yugioh_tools.models import Deck


def test_sample_roundtrip() -> None:
    deck: Deck = parse_ydk(Path("samples/sample_power_patron_decklist.ydk").read_text())
    assert [len(deck.main), len(deck.extra), len(deck.side)] == [43, 15, 15]
    assert parse_ydke(to_ydke(deck)).main == deck.main
    assert parse_ydke(to_ydke(deck)).extra == deck.extra
    assert parse_ydk(to_ydk(deck)).side == deck.side


def test_known_binary_and_headers() -> None:
    assert parse_ydke("ydke://AQAAAA==!!!").main == [1]
    assert to_ydke(Deck(main=[1])) == "ydke://AQAAAA==!!!"
    assert parse_ydke(to_ydke(Deck(main=[0, 4294967295]))).main == [0, 4294967295]
    assert parse_ydk(
        "\ufeff#created by x\r\n#main\r\n1\r\n#extra\n2\n! side\n3"
    ).side == [3]
    assert parse_ydk("#main\n1\n#side\n2").side == [2]


@pytest.mark.parametrize(
    "text",
    [
        "ydke://AA==!!!",
        "ydke://@@==!!!",
        "ydke://AQAAAA==!!",
        "ydke://AQAAAA==!!!!",
        "ydke://==!!!",
        "x" * 1048577,
    ],
)
def test_bad_ydke(text: str) -> None:
    with pytest.raises(ValueError):
        parse_ydke(text)


@pytest.mark.parametrize(
    "text",
    [
        "#main\n4294967296",
        "#main\n-1",
        "#main\nnope",
        "1",
        "#main\n1\n!bogus",
        "x" * 1048577,
    ],
)
def test_bad_ydk(text: str) -> None:
    with pytest.raises(ValueError):
        parse_ydk(text)


def test_line_number() -> None:
    with pytest.raises(ValueError, match="line 2"):
        parse_ydk("#main\nbad")
