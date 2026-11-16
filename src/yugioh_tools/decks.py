import base64
import re
import struct
from yugioh_tools.models import Deck

MAX_INPUT: int = 1048576


def parse_ydk(text: str) -> Deck:
    if len(text.encode("utf-8")) > MAX_INPUT:
        raise ValueError("Deck input exceeds 1 MiB")
    sections: dict[str, list[int]] = {"main": [], "extra": [], "side": []}
    section: str | None = None
    number: int
    raw: str
    for number, raw in enumerate(text.lstrip("\ufeff").splitlines(), 1):
        line: str = raw.strip()
        header: str = re.sub(r"\s+", "", line.lower())
        if header in ("#main", "#extra", "#side", "!side"):
            section = header[1:]
        elif not line or line.startswith("#"):
            continue
        elif (
            line.isascii() and line.isdecimal() and section and int(line) <= 4294967295
        ):
            sections[section].append(int(line))
        else:
            raise ValueError(f"Invalid card or section at line {number}: {line[:80]}")
    return Deck(**sections)


def parse_ydke(text: str) -> Deck:
    if len(text.encode("utf-8")) > MAX_INPUT:
        raise ValueError("Deck input exceeds 1 MiB")
    text = text.strip()
    if not text.startswith("ydke://"):
        raise ValueError("Expected ydke:// prefix")
    parts: list[str] = text[7:].split("!")
    if len(parts) != 4 or parts[-1] != "":
        raise ValueError("YDKE requires three sections and trailing !")
    sections: dict[str, list[int]] = {}
    name: str
    part: str
    for name, part in zip(("main", "extra", "side"), parts[:3], strict=True):
        if not re.fullmatch(
            r"(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?", part
        ):
            raise ValueError("Invalid Base64 section")
        payload: bytes = base64.b64decode(part, validate=True)
        if len(payload) % 4:
            raise ValueError("YDKE card payload must be divisible by four bytes")
        sections[name] = [item[0] for item in struct.iter_unpack("<I", payload)]
    return Deck(**sections)


def to_ydk(deck: Deck) -> str:
    return (
        "#created by yugioh-tools\n#main\n"
        + "\n".join(map(str, deck.main))
        + "\n#extra\n"
        + "\n".join(map(str, deck.extra))
        + "\n!side\n"
        + "\n".join(map(str, deck.side))
        + "\n"
    )


def to_ydke(deck: Deck) -> str:
    return (
        "ydke://"
        + "!".join(
            base64.b64encode(
                b"".join(struct.pack("<I", card) for card in section)
            ).decode("ascii")
            for section in (deck.main, deck.extra, deck.side)
        )
        + "!"
    )
