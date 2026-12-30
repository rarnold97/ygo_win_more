import re
from functools import lru_cache
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont, ImageOps

from prepare_study_frames import frame_key

DX_LAYERS: dict[str, int] = {
    'normal': 1, 'effect': 2, 'synchro': 3, 'ritual': 4, 'fusion': 6,
    'spell': 9, 'trap': 10, 'xyz': 18, 'link': 19, 'pendulum': 59,
    'art-border': 108, 'link-border': 102, 'status-bar': 178,
    'outer-edge': 89, 'link-label': 176, 'atk-label': 175, 'def-label': 172,
    'attribute-trap': 122, 'attribute-spell': 123, 'attribute-earth': 124,
    'attribute-divine': 125, 'attribute-light': 126, 'attribute-fire': 127,
    'attribute-water': 128, 'attribute-wind': 129, 'attribute-dark': 130,
    'pendulum-border': 104, 'pendulum-scales': 72, 'pendulum-panel': 70,
    'continuous': 288, 'quick-play': 289, 'equip': 290, 'field': 291,
    'ritual-icon': 292, 'counter': 293, 'trap-label-icon': 294,
    'trap-label': 295, 'spell-label-icon': 296, 'spell-label': 297,
    **{f'level-{n}': 130 + n for n in range(1, 14)},
    **{f'rank-{n}': 143 + n for n in range(1, 14)},
    **{f'arrow-off-{n}': 26 + n for n in range(16)},
    **{f'arrow-on-{n}': 42 + n for n in range(16)},
}

RACES: dict[int, str] = dict(zip((1 << n for n in range(26)), (
    'Warrior', 'Spellcaster', 'Fairy', 'Fiend', 'Zombie', 'Machine', 'Aqua',
    'Pyro', 'Rock', 'Winged Beast', 'Plant', 'Insect', 'Thunder', 'Dragon',
    'Beast', 'Beast-Warrior', 'Dinosaur', 'Fish', 'Sea Serpent', 'Reptile',
    'Psychic', 'Divine-Beast', 'Creator God', 'Wyrm', 'Cyberse', 'Illusion',
)))
ATTRIBUTES: dict[int, str] = {1: 'earth', 2: 'water', 4: 'fire', 8: 'wind', 16: 'light', 32: 'dark', 64: 'divine'}


@lru_cache(maxsize=64)
def cached_font(path: Path, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(path), size)


@lru_cache(maxsize=8192)
def glyph_signature(font: ImageFont.FreeTypeFont, char: str) -> tuple[tuple[int, int], bytes]:
    mask: Any = font.getmask(char)
    return mask.size, bytes(mask)


@lru_cache(maxsize=8192)
def glyph_advance(font: ImageFont.FreeTypeFont, char: str) -> float:
    return font.getlength(' ' if char == '\u00a0' else char)


def render_face(fields: dict[str, int | str], art: Image.Image, layers: dict[str, Image.Image], fonts: Path) -> Image.Image:
    bits: int = int(fields['type'])
    monster_flags: int = 0x1 | 0x10 | 0x20 | 0x40 | 0x80 | 0x200 | 0x400 | 0x800 | 0x1000 | 0x2000 | 0x200000 | 0x400000 | 0x800000 | 0x1000000 | 0x2000000 | 0x4000000
    spell_flags: int = 0x2 | 0x80 | 0x10000 | 0x20000 | 0x40000 | 0x80000
    trap_flags: int = 0x4 | 0x20000 | 0x100000
    allowed: int = monster_flags if bits & 1 else spell_flags if bits & 2 else trap_flags
    if bits <= 0 or bits & ~allowed:
        raise ValueError('unsupported card type flags')
    family: str | None = frame_key(bits)
    if family is None:
        raise ValueError('unsupported card type')
    base: str = family.removesuffix('-pendulum')
    is_pendulum: bool = family.endswith('-pendulum')
    is_monster: bool = bool(bits & 1)
    text: str = str(fields['desc']).replace('\r\n', '\n').replace('\r', '\n')
    if any(char.isspace() and char not in (' ', '\n', '\u00a0') for char in text):
        raise ValueError('unsupported whitespace')
    upper: str = ''
    if is_pendulum:
        markers: list[str] = re.findall(r'\[\s*(Pendulum Effect|Monster Effect|Flavor Text)\s*\]', text, re.I)
        if len(markers) != 2 or markers[0].lower() != 'pendulum effect' or markers[1].lower() not in ('monster effect', 'flavor text'):
            raise ValueError('ambiguous Pendulum section markers')
        split: re.Match[str] | None = re.fullmatch(r'\s*\[ Pendulum Effect \]\s*(.*?)\s*\[ (?:Monster Effect|Flavor Text) \]\s*(.*)', text, re.S | re.I)
        if split is None:
            raise ValueError('Pendulum description requires explicit section markers')
        upper, text = split.groups()
        upper = re.sub(r'\n[ -]*-{3,}[ -]*$', '', upper).rstrip()
    if any(layer.size != (813, 1185) or layer.mode != 'RGBA' for layer in layers.values()):
        raise ValueError('layers must be full-canvas RGBA')
    face: Image.Image = Image.new('RGBA', (813, 1185), (255, 255, 255, 255))
    face.alpha_composite(layers[base])
    face.alpha_composite(layers['outer-edge'])
    bevel: Image.Image = Image.new('RGBA', (813, 1185))
    bevel_draw: ImageDraw.ImageDraw = ImageDraw.Draw(bevel)
    bevel_draw.polygon([(44, 47), (770, 47), (757, 58), (56, 58), (56, 128), (44, 139)], fill=(255, 255, 255, 55))
    bevel_draw.polygon([(770, 47), (770, 139), (44, 139), (56, 128), (757, 128), (757, 58)], fill=(0, 0, 0, 70))
    face.alpha_composite(bevel)
    if is_pendulum:
        face.alpha_composite(layers['pendulum'].crop((0, 877, 813, 1185)), (0, 877))
    fitted_art: Image.Image = ImageOps.fit(art.convert('RGB'), (705, 547) if is_pendulum else (642, 642), method=Image.Resampling.LANCZOS)
    face.paste(fitted_art, (53, 205) if is_pendulum else (86, 205))
    if is_pendulum:
        face.alpha_composite(layers['pendulum-panel'].crop((0, 746, 813, 877)), (0, 746))
        face.alpha_composite(layers['pendulum-border'])
        face.alpha_composite(layers['pendulum-scales'])
    else:
        if base == 'link':
            face.alpha_composite(layers['link-border'])
        else:
            rim: Image.Image = layers['art-border']
            blue_rim: Image.Image = ImageOps.colorize(ImageOps.grayscale(rim), (24, 30, 46), (172, 190, 216)).convert('RGBA')
            blue_rim.putalpha(rim.getchannel('A'))
            face.alpha_composite(blue_rim)
    if is_monster:
        attribute: int = int(fields['attribute'])
        if attribute not in ATTRIBUTES or int(fields['race']) not in RACES:
            raise ValueError('unknown monster attribute or race')
        face.alpha_composite(layers['attribute-' + ATTRIBUTES[attribute]])
        level: int = int(fields['level']) & 0xff
        if base == 'link':
            mask: int = int(fields['def'])
            arrows: tuple[int, ...] = (8, 64, 128, 256, 32, 4, 2, 1)
            if mask & ~sum(arrows) or level != mask.bit_count():
                raise ValueError('invalid Link markers or rating')
            for index, flag in enumerate(arrows):
                for part in (0, 1):
                    face.alpha_composite(layers[f"arrow-{'on' if mask & flag else 'off'}-{index * 2 + part}"])
        elif level:
            if level > 13:
                raise ValueError('invalid level or rank')
            face.alpha_composite(layers[f"{'rank' if base == 'xyz' else 'level'}-{level}"])
    else:
        face.alpha_composite(layers['attribute-' + base])
        subtypes: list[tuple[int, str]] = [(0x20000, 'continuous'), (0x10000, 'quick-play'), (0x40000, 'equip'), (0x80000, 'field'), (0x80, 'ritual-icon'), (0x100000, 'counter')]
        selected: list[str] = [name for flag, name in subtypes if bits & flag]
        if len(selected) > 1 or selected and ((base == 'trap' and selected[0] not in ('continuous', 'counter')) or (base == 'spell' and selected[0] == 'counter')):
            raise ValueError('invalid spell/trap subtype')
        face.alpha_composite(layers[base + ('-label-icon' if selected else '-label')])
        if selected:
            face.alpha_composite(layers[selected[0]])
    draw: ImageDraw.ImageDraw = ImageDraw.Draw(face)
    name_font: ImageFont.FreeTypeFont = cached_font(fonts / 'Yu-Gi-Oh! Matrix Regular Small Caps 1.ttf', 76)
    name: str = str(fields['name'])
    title_characters: set[str] = set(name) - {' '}
    fallback_path: Path = fonts / 'FOT-RodinPro-M.ttf'
    title_char: str
    if any(glyph_signature(name_font, title_char) == glyph_signature(name_font, '\U0010ffff') for title_char in title_characters):
        if fallback_path.is_file():
            name_font = cached_font(fallback_path, 76)
        for title_char in title_characters:
            if glyph_signature(name_font, title_char) == glyph_signature(name_font, '\U0010ffff'):
                raise ValueError(f'missing title glyph U+{ord(title_char):04X}')
    name_box: tuple[int, int, int, int] = name_font.getbbox(name)
    name_img: Image.Image = Image.new('RGBA', (max(1, name_box[2] - name_box[0]), max(1, name_box[3] - name_box[1])))
    name_draw: ImageDraw.ImageDraw = ImageDraw.Draw(name_img)
    name_draw.text((-name_box[0], -name_box[1]), name, font=name_font, fill='white' if base in ('spell', 'trap', 'link', 'xyz') else 'black')
    if name_img.width > 590:
        name_img = name_img.resize((590, name_img.height), Image.Resampling.LANCZOS)
    face.alpha_composite(name_img, (64, 69))
    heading: str = ''
    if is_monster:
        parts: list[str] = [RACES[int(fields['race'])]]
        for flag, label in ((0x40, 'Fusion'), (0x80, 'Ritual'), (0x2000, 'Synchro'), (0x800000, 'Xyz'), (0x4000000, 'Link'), (0x200, 'Spirit'), (0x400, 'Union'), (0x800, 'Gemini'), (0x1000, 'Tuner'), (0x1000000, 'Pendulum'), (0x200000, 'Flip'), (0x400000, 'Toon'), (0x20, 'Effect')):
            if bits & flag:
                parts.append(label)
        heading = '[ ' + ' / '.join(parts) + ' ]'
        heading_font: ImageFont.FreeTypeFont = ImageFont.truetype(str(fonts / 'Yu-Gi-Oh! ITC Stone Serif Small Caps Bold.ttf'), 26)
        if draw.textbbox((0, 0), heading, font=heading_font)[2] > 680:
            raise ValueError('monster heading overflow')
        draw.text((64, 891), heading, font=heading_font, fill='black')
        face.alpha_composite(layers['status-bar'])
        draw = ImageDraw.Draw(face)
        stat_font: ImageFont.FreeTypeFont = ImageFont.truetype(str(fonts / 'Stone Serif Regular.ttf'), 30)
        atk: int = int(fields['atk'])
        defense: int = int(fields['def'])
        face.alpha_composite(layers['atk-label'])
        face.alpha_composite(layers['link-label' if base == 'link' else 'def-label'])
        draw = ImageDraw.Draw(face)
        atk_text: str = '?' if atk < 0 else str(atk)
        draw.text((584 - draw.textlength(atk_text, font=stat_font), 1084), atk_text, font=stat_font, fill='black', anchor='lt')
        if base == 'link':
            link_font: ImageFont.FreeTypeFont = ImageFont.truetype(str(fonts / 'BankGothic Md BT.ttf'), 40)
            draw.text((749 - draw.textlength(str(level), font=link_font), 1084), str(level), font=link_font, fill='black', anchor='lt')
        else:
            defense_text: str = '?' if defense < 0 else str(defense)
            draw.text((748 - draw.textlength(defense_text, font=stat_font), 1084), defense_text, font=stat_font, fill='black', anchor='lt')
    if is_pendulum:
        scale_font: ImageFont.FreeTypeFont = ImageFont.truetype(str(fonts / 'Stone Serif Regular.ttf'), 40)
        draw.text((83, 817), str((int(fields['level']) >> 24) & 0xff), font=scale_font, fill='black', anchor='ma')
        draw.text((730, 817), str((int(fields['level']) >> 16) & 0xff), font=scale_font, fill='black', anchor='ma')
    pass_font: ImageFont.FreeTypeFont = ImageFont.truetype(str(fonts / 'Matrix Book.ttf'), 20)
    card_id: int = int(fields['id'])
    if not 0 <= card_id <= 99999999:
        raise ValueError('invalid passcode')
    draw.text((34, 1127), f'{card_id:08d}', font=pass_font, fill='white' if base == 'xyz' else 'black')
    boxes: list[tuple[str, tuple[int, int, int, int]]] = [(text, (65, 925 if is_monster else 894, 748, 1073 if is_monster else 1105))]
    if is_pendulum:
        boxes.insert(0, (upper, (129, 754, 684, 870)))
    content: str
    box: tuple[int, int, int, int]
    for content, box in boxes:
        font_path: Path = fonts / ('Stone Serif Italic.ttf' if is_monster and bits & 0x10 and (not is_pendulum or box[1] != 754) else 'Matrix Book.ttf')
        fitted: bool = False
        for size in range(27, 8, -1):
            font: ImageFont.FreeTypeFont = cached_font(font_path, size)
            fallback: ImageFont.FreeTypeFont = cached_font(fonts / 'arial.ttf', size)
            missing: tuple[tuple[int, int], bytes] = glyph_signature(font, '\U0010ffff')
            fallback_missing: tuple[tuple[int, int], bytes] = glyph_signature(fallback, '\U0010ffff')
            char_fonts: dict[str, ImageFont.FreeTypeFont] = {}
            char: str
            for char in set(content) - {'\n', ' ', '\u00a0'}:
                if glyph_signature(font, char) != missing:
                    char_fonts[char] = font
                elif glyph_signature(fallback, char) != fallback_missing:
                    char_fonts[char] = fallback
                elif fallback_path.is_file():
                    other_font: ImageFont.FreeTypeFont = cached_font(fallback_path, size)
                    if glyph_signature(other_font, char) == glyph_signature(other_font, '\U0010ffff'):
                        raise ValueError(f'missing glyph U+{ord(char):04X}')
                    char_fonts[char] = other_font
                else:
                    raise ValueError(f'missing glyph U+{ord(char):04X}')
            char_fonts[' '] = font
            char_fonts['\u00a0'] = font
            width: int = box[2] - box[0]
            left_pad: float = max([0.0] + [-char_font.getbbox(char, anchor='ls')[0] for char, char_font in char_fonts.items()])
            right_pad: float = max([0.0] + [char_font.getbbox(char, anchor='ls')[2] - glyph_advance(char_font, char) for char, char_font in char_fonts.items()])
            lines: list[tuple[str, bool]] = []
            compression: float
            for compression in (1.0, 0.95, 0.9, 0.85):
                lines = []
                for paragraph in content.split('\n'):
                    line: str = ''
                    line_width: float = 0
                    for token in re.findall(r'[^ ]+|[ ]+', paragraph):
                        token_width: float = sum(glyph_advance(char_fonts[c], c) for c in token)
                        if line and line_width + token_width > width / compression - left_pad - right_pad and not token.isspace():
                            lines.append((line, True))
                            line = ''
                            line_width = 0
                        line += token
                        line_width += token_width
                    lines.append((line, False))
                ink_top: int = 0
                ink_bottom: int = 0
                for char, char_font in char_fonts.items():
                    bounds: tuple[int, int, int, int] = char_font.getbbox(char, anchor='ls')
                    ink_top = min(ink_top, bounds[1])
                    ink_bottom = max(ink_bottom, bounds[3])
                spacing: int = max(size + 2, ink_bottom - ink_top + 1)
                if len(lines) * spacing <= box[3] - box[1] and all((sum(glyph_advance(char_fonts[c], c) for c in line) + left_pad + right_pad) * compression <= width for line, _ in lines):
                    break
            else:
                continue
            line: str
            justify: bool
            for index, (line, justify) in enumerate(lines):
                line_image: Image.Image = Image.new('RGBA', (max(1, int(width / compression) + 4), spacing))
                line_draw: ImageDraw.ImageDraw = ImageDraw.Draw(line_image)
                natural: float = sum(glyph_advance(char_fonts[c], c) for c in line)
                spaces: int = line.count(' ')
                extra: float = max(0, width / compression - left_pad - right_pad - natural) / spaces if justify and spaces else 0
                cursor: float = left_pad
                for char in line:
                    shown: str = ' ' if char == '\u00a0' else char
                    glyph_box: tuple[int, int, int, int] = char_fonts[char].getbbox(shown, anchor='ls')
                    if not shown.isspace() and (cursor + glyph_box[0] < 0 or (cursor + glyph_box[2]) * compression > width or -ink_top + glyph_box[1] < 0 or -ink_top + glyph_box[3] > spacing):
                        raise ValueError('rules ink overflow')
                    line_draw.text((cursor, -ink_top), shown, font=char_fonts[char], fill='black', anchor='ls')
                    cursor += glyph_advance(char_fonts[char], shown) + (extra if char == ' ' else 0)
                ink: tuple[int, int, int, int] | None = line_image.getchannel('A').getbbox()
                if ink and (ink[0] < 0 or ink[2] * compression > width or ink[3] > spacing):
                    raise ValueError('rules ink overflow')
                if compression != 1.0:
                    line_image = line_image.resize((width, spacing), Image.Resampling.LANCZOS)
                face.alpha_composite(line_image, (box[0], box[1] + index * spacing))
            fitted = True
            break
        if not fitted:
            raise ValueError('rules text overflow')
    return face.convert('RGB')
