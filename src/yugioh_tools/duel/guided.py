"""Inventory prepared presentation files without accepting client paths."""
import hashlib
import json
import mmap
from functools import lru_cache
import os
import re
import sqlite3
from pathlib import Path

from yugioh_tools.lessons import LessonDocument, parse_lesson

FULL_DECK_PLAYER: Path = Path('/Volumes/OSCOO-MD200/Applications/MDPro3 Full Deck Studio')
DUELINGBOOK_PLAYER: Path = Path('/Volumes/OSCOO-MD200/Applications/MDPro3 DuelingBook 3D')


@lru_cache(maxsize=8)
def replay_capability(path: Path, size: int, modified: int, inode: int) -> bool:
    try:
        with path.open('rb') as file, mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_READ) as metadata:
            return metadata.find(b'ReplayLine') >= 0 and metadata.find(b'duelingbook-replay-v1') >= 0
    except (OSError, ValueError):
        return False


def compatible_player(player: Path) -> bool:
    executable: Path = player / 'MDPro3.app/Contents/MacOS/MDPro3'
    metadata: Path = player / 'MDPro3.app/Contents/Resources/Data/il2cpp_data/Metadata/global-metadata.dat'
    try:
        info: os.stat_result = metadata.stat()
        compatible: bool = replay_capability(metadata, info.st_size, info.st_mtime_ns, info.st_ino)
    except OSError:
        compatible = False
    return executable.is_file() and os.access(executable, os.X_OK) and (player / 'Data').is_dir() and compatible


def replay_player() -> Path:
    override: str | None = os.environ.get('MDPRO3_REPLAY_PLAYER')
    if override:
        return Path(override).resolve()
    return FULL_DECK_PLAYER.resolve() if compatible_player(FULL_DECK_PLAYER) else DUELINGBOOK_PLAYER.resolve()


def inventory(root: Path) -> list[tuple[dict[str, object], Path, Path]]:
    cache: Path = Path(os.environ.get('LESSON_REPLAY_CACHE', str(root / 'data/cache/duelingbook'))).resolve()
    player: Path = replay_player()
    available: bool = compatible_player(player)
    sources: list[tuple[Path, str, str | None, str | None]] = []
    manifest: Path = root / 'data/guided/index.json'
    try:
        index: object = json.loads(manifest.read_bytes())
        entries: object = index if isinstance(index, list) else index.get('lessons', []) if isinstance(index, dict) else []
        if isinstance(entries, list):
            for entry in entries:
                if isinstance(entry, dict) and all(isinstance(entry.get(key), str) for key in ('lessonId', 'guideId', 'comboId')) and re.fullmatch(r'guided-[a-z0-9]+(?:-[a-z0-9]+)*', entry['lessonId']):
                    sources.append((manifest.parent / (entry['lessonId'] + '.ygolesson'), 'guided', entry['guideId'], entry['comboId']))
    except (OSError, ValueError):
        pass
    for path in sorted((cache / 'lessons').glob('db-*.ygolesson')):
        if re.fullmatch(r'db-(?:[0-9]+-)?[0-9]+-m[1-9][0-9]*-g[1-9][0-9]*', path.stem):
            sources.append((path, 'replay', None, None))
    result: list[tuple[dict[str, object], Path, Path]] = []
    records: list[tuple[str, int, str | None, str | None, str, bytes]] = []
    seen: set[str] = set()
    for path, kind, guide, combo in sources:
        try:
            if path.is_symlink() or not path.is_file() or path.stat().st_size > 1048576:
                continue
            data: bytes = path.read_bytes()
            document: LessonDocument = parse_lesson(data)
            raw: dict = json.loads(data)
            if document.id != path.stem or document.id in seen or raw.get('status') != 'draft' or raw.get('setup', {}).get('rules') != 'duelingbook-replay-v1' or not all(isinstance(node.get('presentation'), dict) for node in raw.get('graph', {}).get('nodes', [])) or not raw.get('graph', {}).get('nodes'):
                continue
            graph: dict = raw['graph']
            nodes: list[dict] = graph['nodes']
            edges: list[dict] = graph['edges']
            variants: list[dict] = graph['variants']
            if len(variants) != 1 or variants[0]['root'] != nodes[0]['id'] or len(edges) != len(nodes) - 1 or any(edge['source'] != nodes[i]['id'] or edge['target'] != nodes[i + 1]['id'] for i, edge in enumerate(edges)):
                continue
            def number(fields: dict, key: str, low: int, high: int) -> int:
                value: object = fields.get(key)
                if type(value) is not int or not low <= value <= high:
                    raise ValueError('Invalid replay number')
                return value
            opening: dict = nodes[0]['presentation']
            hand: int = number(opening, 'hand', 0, 6)
            pieces: dict[int, tuple[int, str, int]] = {}
            for side in (0, 1):
                deck: int = number(opening, f'deck{side}', 0, 60 - hand)
                extra: int = number(opening, f'extra{side}', 0, 15)
                for index in range(hand):
                    pieces[side * 100 + index] = (side, 'hand', index)
                for index in range(deck):
                    pieces[side * 100 + hand + index] = (side, 'deck', index)
                for index in range(extra):
                    pieces[side * 100 + 60 + index] = (side, 'extra', index)
            for index in range(hand):
                if f'card{index}' in opening:
                    number(opening, f'card{index}', 1, 999999999)
            for node in nodes:
                presentation: dict = node['presentation']
                if not isinstance(presentation.get('play'), str):
                    raise ValueError('Missing replay action')
                if presentation['play'] == 'Start turn':
                    continue
                if 'phase' in presentation:
                    if number(presentation, 'phase', 1, 512) not in (1, 2, 4, 8, 256, 512):
                        raise ValueError('Invalid replay phase')
                elif 'life' in presentation:
                    number(presentation, 'life', 0, 999999)
                elif 'to' in presentation:
                    piece: int = number(presentation, 'piece', 0, 174)
                    if piece not in pieces:
                        raise ValueError('Unknown replay piece')
                    side_value: int = number(presentation, 'side', 0, 1)
                    position: int = number(presentation, 'position', 1, 8)
                    if position not in (1, 2, 4, 8):
                        raise ValueError('Invalid replay position')
                    zone: object = presentation['to']
                    if zone not in ('deck', 'hand', 'monster', 'spell', 'grave', 'banished', 'extra'):
                        raise ValueError('Invalid replay destination')
                    slot: int = 0
                    if zone in ('monster', 'spell'):
                        slot = number(presentation, 'slot', 0, 6 if zone == 'monster' else 5)
                        if any(other != piece and location == (side_value, zone, slot) for other, location in pieces.items()):
                            raise ValueError('Occupied replay zone')
                    pieces[piece] = (side_value, zone, slot)
                    if zone not in ('deck', 'extra') and not (zone == 'hand' and side_value == 1) and position in (1, 4) and 'code' in presentation:
                        number(presentation, 'code', 1, 999999999)
            seen.add(document.id)
            records.append((document.id, document.revision, guide, combo, hashlib.sha256(data).hexdigest(), data))
            artwork: set[int] = {value for node in raw['graph']['nodes'] for key, value in node['presentation'].items() if (key == 'code' or re.fullmatch(r'card[0-9]+', key)) and isinstance(value, int) and not isinstance(value, bool) and value > 0}
            player_setup: dict = raw['setup']['player']
            visible: set[str] = set(player_setup.get('opening', []))
            artwork.update(card['passcode'] for card in player_setup.get('main', []) if card.get('id') in visible and isinstance(card.get('passcode'), int) and card['passcode'] > 0)
            data_path: Path | None = next((candidate for candidate in (path.parent, cache / 'lessons', player) if (candidate / 'Art').is_dir() and all((candidate / 'Art' / f'{card}.jpg').is_file() for card in artwork)), None)
            ready: bool = available and data_path is not None
            reason: str = 'Native launch available.' if ready else 'Set MDPRO3_REPLAY_PLAYER to a compatible player.' if not available else 'Required artwork is missing; prepare card artwork.'
            row: dict[str, object] = {'id': document.id, 'revision': document.revision, 'title': document.title, 'objective': document.objective, 'provenance': document.provenance, 'kind': kind, 'sha256': hashlib.sha256(data).hexdigest(), 'ready': ready, 'reason': reason, 'steps': [node.note or node.unresolved or node.action for node in document.graph.nodes]}
            if guide is not None:
                row['guideId'] = guide
                row['comboId'] = combo
            result.append((row, path, data_path if data_path is not None else player))
        except (OSError, ValueError):
            continue
    try:
        cache.mkdir(parents=True, exist_ok=True)
        with sqlite3.connect(cache / 'index.sqlite3') as db:
            db.execute('CREATE TABLE IF NOT EXISTS guided_lessons (id TEXT PRIMARY KEY, revision INTEGER, guide_id TEXT, combo_id TEXT, sha256 TEXT, data BLOB)')
            ids: set[str] = {record[0] for record in records}
            for existing, in db.execute('SELECT id FROM guided_lessons').fetchall():
                if existing not in ids:
                    db.execute('DELETE FROM guided_lessons WHERE id=?', (existing,))
            db.executemany('INSERT INTO guided_lessons VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision, guide_id=excluded.guide_id, combo_id=excluded.combo_id, sha256=excluded.sha256, data=excluded.data WHERE guided_lessons.sha256 != excluded.sha256 OR guided_lessons.guide_id IS NOT excluded.guide_id OR guided_lessons.combo_id IS NOT excluded.combo_id', records)
    except (OSError, sqlite3.Error):
        pass
    return result
