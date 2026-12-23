import sys
from pathlib import Path

import pytest
from PIL import Image, ImageChops, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from study_face_layout import DX_LAYERS, render_face

FONTS: Path


@pytest.fixture(autouse=True)
def synthetic_fonts(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    data: bytes = ImageFont.load_default(size=20).path.getvalue()
    for filename in ('Yu-Gi-Oh! Matrix Regular Small Caps 1.ttf', 'Yu-Gi-Oh! ITC Stone Serif Small Caps Bold.ttf', 'Stone Serif Regular.ttf', 'Stone Serif Italic.ttf', 'BankGothic Md BT.ttf', 'Matrix Book.ttf', 'arial.ttf'):
        (tmp_path / filename).write_bytes(data)
    monkeypatch.setitem(globals(), 'FONTS', tmp_path)


def test_render_selects_layers_and_draws_text() -> None:
    layers: dict[str, Image.Image] = {key: Image.new('RGBA', (813, 1185)) for key in DX_LAYERS}
    layers['effect'].paste((220, 170, 110, 255), (0, 0, 813, 1185))
    layers['attribute-dark'].paste((0, 255, 0, 255), (680, 56, 754, 130))
    layers['level-4'].paste((255, 0, 0, 255), (517, 145, 728, 194))
    fields: dict[str, int | str] = dict(id=42, type=0x21, level=4, race=1, attribute=0x20, atk=0, def_=0, name='Test Name', desc='Full effect text.')
    fields['def'] = 0
    result: Image.Image = render_face(fields, Image.new('RGB', (20, 20), 'blue'), layers, FONTS)
    assert result.size == (813, 1185)
    assert result.getpixel((700, 70))[:3] == (0, 255, 0)
    assert result.getpixel((600, 160))[:3] == (255, 0, 0)
    assert result.getpixel((400, 400))[:3] == (0, 0, 255)
    assert ImageChops.difference(result.crop((60, 900, 750, 1060)).convert('RGB'), Image.new('RGB', (690, 160), (220, 170, 110))).getbbox()


def test_invalid_pendulum_text_is_rejected() -> None:
    layers: dict[str, Image.Image] = {key: Image.new('RGBA', (813, 1185), 'white') for key in DX_LAYERS}
    fields: dict[str, int | str] = {'id': 1, 'type': 0x1000021, 'level': 0x02080004, 'race': 1, 'attribute': 1, 'atk': 1, 'def': 1, 'name': 'Test', 'desc': 'unsplit'}
    with pytest.raises(ValueError, match='Pendulum'):
        render_face(fields, Image.new('RGB', (5, 5)), layers, FONTS)


def test_link_markers_and_rank_are_selected() -> None:
    layers: dict[str, Image.Image] = {key: Image.new('RGBA', (813, 1185)) for key in DX_LAYERS}
    layers['link'].paste('white', (0, 0, 813, 1185))
    layers['arrow-on-4'].paste('red', (350, 180, 360, 190))
    layers['arrow-on-12'].paste('red', (350, 840, 360, 850))
    fields: dict[str, int | str] = {'id': 1, 'type': 0x4000021, 'level': 2, 'race': 1, 'attribute': 1, 'atk': -2, 'def': 0x82, 'name': 'Link', 'desc': 'Two monsters'}
    result: Image.Image = render_face(fields, Image.new('RGB', (5, 5)), layers, FONTS)
    assert result.getpixel((355, 185)) == (255, 0, 0)
    assert result.getpixel((355, 845)) == (255, 0, 0)


def test_overflow_is_rejected() -> None:
    layers: dict[str, Image.Image] = {key: Image.new('RGBA', (813, 1185)) for key in DX_LAYERS}
    fields: dict[str, int | str] = {'id': 1, 'type': 2, 'level': 0, 'race': 0, 'attribute': 0, 'atk': 0, 'def': 0, 'name': 'Spell', 'desc': 'unbreakable' * 1000}
    with pytest.raises(ValueError, match='overflow'):
        render_face(fields, Image.new('RGB', (5, 5)), layers, FONTS)


def test_pendulum_separator_and_crlf_do_not_change_rendering() -> None:
    layers: dict[str, Image.Image] = {key: Image.new('RGBA', (813, 1185)) for key in DX_LAYERS}
    layers['effect'].paste('white', (0, 0, 813, 1185))
    fields: dict[str, int | str] = {'id': 1, 'type': 0x1000021, 'level': 0x02080004, 'race': 1, 'attribute': 1, 'atk': 1, 'def': 1, 'name': 'Test', 'desc': '[ Pendulum Effect ]\nUpper.\n[ Monster Effect ]\nLower.'}
    art: Image.Image = Image.new('RGB', (5, 5), 'blue')
    expected: Image.Image = render_face(fields, art, layers, FONTS)
    fields['desc'] = '[ Pendulum Effect ]\r\nUpper.\r\n----------------------------------------\r\n[ Monster Effect ]\r\nLower.'
    assert ImageChops.difference(expected, render_face(fields, art, layers, FONTS)).getbbox() is None


@pytest.mark.parametrize(('bits', 'key'), [(2, 'spell-label'), (2 | 0x80000, 'field'), (2 | 0x20000, 'continuous'), (2 | 0x10000, 'quick-play'), (2 | 0x40000, 'equip'), (2 | 0x80, 'ritual-icon'), (4, 'trap-label'), (4 | 0x20000, 'continuous'), (4 | 0x100000, 'counter')])
def test_spell_trap_subtype_pixels(bits: int, key: str) -> None:
    layers: dict[str, Image.Image] = {name: Image.new('RGBA', (813, 1185)) for name in DX_LAYERS}
    layers[key].paste((255, 0, 0, 255), (700, 150, 710, 160))
    fields: dict[str, int | str] = {'id': 1, 'type': bits, 'level': 0, 'race': 0, 'attribute': 0, 'atk': 0, 'def': 0, 'name': 'Test', 'desc': 'Text.'}
    result: Image.Image = render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)
    assert result.getpixel((705, 155)) == (255, 0, 0)


def test_outer_edge_and_link_word_use_template_layers() -> None:
    layers: dict[str, Image.Image] = {name: Image.new('RGBA', (813, 1185)) for name in DX_LAYERS}
    layers['outer-edge'].paste((255, 0, 0, 255), (0, 0, 10, 10))
    layers['link-label'].paste((0, 255, 0, 255), (610, 1085, 620, 1095))
    fields: dict[str, int | str] = {'id': 1, 'type': 0x4000021, 'level': 2, 'race': 1, 'attribute': 1, 'atk': 1, 'def': 0x82, 'name': 'Link', 'desc': 'Text.'}
    result: Image.Image = render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)
    assert result.getpixel((5, 5)) == (255, 0, 0)
    assert result.getpixel((615, 1090)) == (0, 255, 0)


def test_missing_glyph_is_rejected() -> None:
    layers: dict[str, Image.Image] = {name: Image.new('RGBA', (813, 1185)) for name in DX_LAYERS}
    fields: dict[str, int | str] = {'id': 1, 'type': 2, 'level': 0, 'race': 0, 'attribute': 0, 'atk': 0, 'def': 0, 'name': 'Test', 'desc': 'Missing \U0010ffff glyph'}
    with pytest.raises(ValueError, match='glyph'):
        render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)


def test_pendulum_flavor_marker_and_scales() -> None:
    layers: dict[str, Image.Image] = {name: Image.new('RGBA', (813, 1185)) for name in DX_LAYERS}
    fields: dict[str, int | str] = {'id': 1, 'type': 0x1000011, 'level': 0x02080004, 'race': 1, 'attribute': 1, 'atk': 0, 'def': 0, 'name': 'Normal', 'desc': '[ Pendulum Effect ]\nUpper\n---\n[ Flavor Text ]\nFlavor'}
    result: Image.Image = render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)
    fields['level'] = 0x05090004
    changed: Image.Image = render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)
    assert ImageChops.difference(result.crop((60, 800, 105, 860)), changed.crop((60, 800, 105, 860))).getbbox()
    assert ImageChops.difference(result.crop((705, 800, 755, 860)), changed.crop((705, 800, 755, 860))).getbbox()


def test_zero_and_unknown_stats_differ() -> None:
    layers: dict[str, Image.Image] = {name: Image.new('RGBA', (813, 1185)) for name in DX_LAYERS}
    fields: dict[str, int | str] = {'id': 1, 'type': 0x21, 'level': 1, 'race': 1, 'attribute': 1, 'atk': 0, 'def': 0, 'name': 'Test', 'desc': 'Text'}
    zero: Image.Image = render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)
    fields['atk'] = -2
    fields['def'] = -2
    unknown: Image.Image = render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)
    assert ImageChops.difference(zero.crop((500, 1080, 585, 1110)), unknown.crop((500, 1080, 585, 1110))).getbbox()
    assert ImageChops.difference(zero.crop((670, 1080, 750, 1110)), unknown.crop((670, 1080, 750, 1110))).getbbox()


def test_unsupported_title_glyph_rejected() -> None:
    layers: dict[str, Image.Image] = {name: Image.new('RGBA', (813, 1185)) for name in DX_LAYERS}
    fields: dict[str, int | str] = {'id': 1, 'type': 2, 'level': 0, 'race': 0, 'attribute': 0, 'atk': 0, 'def': 0, 'name': 'Title \U0010ffff', 'desc': 'Text'}
    with pytest.raises(ValueError, match='glyph'):
        render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)


def test_wrapped_rules_keep_every_character_and_paragraph(monkeypatch: pytest.MonkeyPatch) -> None:
    from PIL import ImageDraw

    layers: dict[str, Image.Image] = {name: Image.new('RGBA', (813, 1185)) for name in DX_LAYERS}
    text: str = ('One two three four five six seven eight nine ten. ' * 12) + '\nSecond paragraph ends here.'
    fields: dict[str, int | str] = {'id': 1, 'type': 2, 'level': 0, 'race': 0, 'attribute': 0, 'atk': 0, 'def': 0, 'name': 'Test', 'desc': text}
    seen: list[str] = []
    original = ImageDraw.ImageDraw.text

    def capture(self: ImageDraw.ImageDraw, xy: tuple[float, float], value: str, *args: object, **kwargs: object) -> None:
        if kwargs.get('anchor') == 'ls':
            seen.append(value)
        original(self, xy, value, *args, **kwargs)

    monkeypatch.setattr(ImageDraw.ImageDraw, 'text', capture)
    render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)
    assert ''.join(seen) == text.replace('\n', '')


@pytest.mark.parametrize('bits', [0x4000002, 0x100002, 0x80000004, 0x20001, 0x4000004])
def test_invalid_type_flags_rejected(bits: int) -> None:
    layers: dict[str, Image.Image] = {key: Image.new('RGBA', (813, 1185)) for key in DX_LAYERS}
    fields: dict[str, int | str] = {'id': 1, 'type': bits, 'level': 1, 'race': 1, 'attribute': 1, 'atk': 0, 'def': 0, 'name': 'Test', 'desc': 'Text'}
    with pytest.raises(ValueError):
        render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)


@pytest.mark.parametrize('desc', ['[ Pendulum Effect ]\nX\n[ Monster Effect ]\nY\n[ Monster Effect ]\nZ', '[ Monster Effect ]\nY\n[ Pendulum Effect ]\nX', '[ Pendulum Effect ]\nX\n[ Flavor Text ]\nY\n[ Monster Effect ]\nZ'])
def test_ambiguous_pendulum_markers_rejected(desc: str) -> None:
    layers: dict[str, Image.Image] = {key: Image.new('RGBA', (813, 1185)) for key in DX_LAYERS}
    fields: dict[str, int | str] = {'id': 1, 'type': 0x1000021, 'level': 0x02080004, 'race': 1, 'attribute': 1, 'atk': 0, 'def': 0, 'name': 'Test', 'desc': desc}
    with pytest.raises(ValueError, match='Pendulum'):
        render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)


def test_nonbreaking_space_is_not_dropped() -> None:
    layers: dict[str, Image.Image] = {key: Image.new('RGBA', (813, 1185)) for key in DX_LAYERS}
    fields: dict[str, int | str] = {'id': 1, 'type': 2, 'level': 0, 'race': 0, 'attribute': 0, 'atk': 0, 'def': 0, 'name': 'Test', 'desc': 'A\u00a0B'}
    spaced: Image.Image = render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)
    fields['desc'] = 'AB'
    unspaced: Image.Image = render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)
    assert ImageChops.difference(spaced, unspaced).getbbox()


def test_scales_independently_change_the_correct_side() -> None:
    layers: dict[str, Image.Image] = {key: Image.new('RGBA', (813, 1185)) for key in DX_LAYERS}
    fields: dict[str, int | str] = {'id': 1, 'type': 0x1000021, 'level': 0x02080004, 'race': 1, 'attribute': 1, 'atk': 0, 'def': 0, 'name': 'Test', 'desc': '[ Pendulum Effect ]\nX\n[ Monster Effect ]\nY'}
    baseline: Image.Image = render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)
    for packed, changed, unchanged in [(0x03080004, (60,800,105,860), (705,800,755,860)), (0x02090004, (705,800,755,860), (60,800,105,860))]:
        fields['level'] = packed
        result: Image.Image = render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)
        assert ImageChops.difference(baseline.crop(changed), result.crop(changed)).getbbox()
        assert ImageChops.difference(baseline.crop(unchanged), result.crop(unchanged)).getbbox() is None


def test_paragraph_break_and_final_line_leave_ink() -> None:
    layers: dict[str, Image.Image] = {key: Image.new('RGBA', (813, 1185)) for key in DX_LAYERS}
    fields: dict[str, int | str] = {'id': 1, 'type': 2, 'level': 0, 'race': 0, 'attribute': 0, 'atk': 0, 'def': 0, 'name': 'Test', 'desc': 'First paragraph.\nLast line sentinel.'}
    paragraphs: Image.Image = render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)
    fields['desc'] = 'First paragraph. Last line sentinel.'
    single: Image.Image = render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)
    assert ImageChops.difference(paragraphs.crop((65, 920, 748, 975)), single.crop((65, 920, 748, 975))).getbbox()
    fields['desc'] = 'First paragraph.\n'
    no_final: Image.Image = render_face(fields, Image.new('RGB', (4, 4)), layers, FONTS)
    assert ImageChops.difference(paragraphs.crop((65, 920, 748, 975)), no_final.crop((65, 920, 748, 975))).getbbox()


def test_pendulum_art_does_not_leak_below_rim() -> None:
    layers: dict[str, Image.Image] = {key: Image.new('RGBA', (813, 1185)) for key in DX_LAYERS}
    layers['pendulum-panel'].paste((0, 255, 0, 255), (53, 650, 758, 885))
    layers['pendulum-border'].paste((0, 0, 255, 255), (53, 738, 758, 746))
    fields: dict[str, int | str] = {'id': 1, 'type': 0x1000021, 'level': 0x02080004, 'race': 1, 'attribute': 1, 'atk': 0, 'def': 0, 'name': 'Test', 'desc': '[ Pendulum Effect ]\nUpper\n[ Monster Effect ]\nLower'}
    face: Image.Image = render_face(fields, Image.new('RGB', (8, 8), 'red'), layers, FONTS)
    assert face.getpixel((400, 730)) == (255, 0, 0)
    assert face.getpixel((400, 742)) == (0, 0, 255)
    assert all(face.getpixel((400, y)) == (0, 255, 0) for y in range(746, 752))
