"""Publish explicitly selected, desktop-validated lesson revisions."""
import json
from hashlib import sha256
from pathlib import Path
from typing import Annotated, Callable, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from yugioh_tools.lessons import LessonDocument, parse_lesson
from yugioh_tools.meta import check_public
from yugioh_tools.models import Dataset

Slug = Annotated[str, Field(pattern=r'^[a-z0-9]+(?:-[a-z0-9]+)*$', max_length=64)]
Digest = Annotated[str, Field(pattern=r'^[0-9a-f]{64}$')]


class Entry(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    id: Slug
    revision: int = Field(ge=1)
    sha256: Digest
    tags: list[str] = Field(default_factory=list)
    guide: str = ''
    withdrawn: bool = False
    successor: Slug | None = None
    unavailable: bool = False
    title: str = ''
    missing: list[Annotated[int, Field(ge=1, le=4294967295)]] = Field(default_factory=list, max_length=256)
    starters: list[str] = Field(default_factory=list)
    deck: str = ''
    interactions: list[str] = Field(default_factory=list)
    auxiliary: list[Annotated[int, Field(ge=1, le=4294967295)]] = Field(default_factory=list, max_length=256)
    reason: str = ''


class Validation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: Slug
    revision: int = Field(ge=1)
    sha256: Digest
    result: str


class Manifest(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    entries: list[Entry] = Field(default_factory=list)


IndexText = Annotated[str, Field(max_length=2000)]
Passcode = Annotated[int, Field(ge=1, le=4294967295)]


class IndexRow(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    id: Slug
    revision: int = Field(ge=1, le=9007199254740991)
    title: IndexText
    tags: list[IndexText] = Field(max_length=512)
    guide: IndexText
    variants: list[IndexText] = Field(max_length=512)
    requirements: list[Passcode] = Field(max_length=256)
    missing: list[Passcode] = Field(max_length=256)
    length: int = Field(ge=0, le=1048576)
    sha256: Digest
    withdrawn: bool
    successor: Slug | None
    unavailable: bool = False
    reason: IndexText = ''
    starters: list[IndexText] = Field(default_factory=list, max_length=512)
    deck: IndexText = ''
    interactions: list[IndexText] = Field(default_factory=list, max_length=512)

    @model_validator(mode='after')
    def validate_availability(self) -> 'IndexRow':
        if not set(self.missing) <= set(self.requirements):
            raise ValueError('missing cards must be requirements')
        if self.length == 0 and not (self.unavailable or self.withdrawn or self.missing):
            raise ValueError('launchable lesson cannot be empty')
        return self


class LessonIndex(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    format: Literal['ygolesson-index']
    version: Literal[1]
    lessons: list[IndexRow] = Field(max_length=10000)

    @model_validator(mode='after')
    def validate_unique(self) -> 'LessonIndex':
        keys: set[tuple[str, int]] = {(row.id, row.revision) for row in self.lessons}
        if len(keys) != len(self.lessons):
            raise ValueError('duplicate index revision')
        return self


def generate_lessons(dataset: Dataset, root: Path, output: Path, previous: Path, *, verifier: Callable[[bytes], bool] | None = None) -> None:
    manifest_path: Path = root / 'library.json'
    if manifest_path.is_symlink() or manifest_path.exists() and manifest_path.stat().st_size > 1048576:
        raise ValueError('invalid manifest')
    manifest: Manifest = Manifest.model_validate_json(manifest_path.read_bytes()) if manifest_path.exists() else Manifest()
    old: dict[tuple[str, int], str] = {}
    withdrawn: set[tuple[str, int]] = set()
    history_path: Path = root / 'history.json'
    if history_path.is_symlink() or history_path.exists() and history_path.stat().st_size > 1048576:
        raise ValueError('invalid history')
    if history_path.exists():
        history: Manifest = Manifest.model_validate_json(history_path.read_bytes())
        for prior in history.entries:
            key: tuple[str, int] = (prior.id, prior.revision)
            if key in old:
                raise ValueError('duplicate history revision')
            old[key] = prior.sha256
            if prior.withdrawn:
                withdrawn.add(key)
    previous_index: Path = previous / 'index.json'
    if previous_index.exists():
        prior_index: dict = json.loads(previous_index.read_text(encoding='utf-8'))
        for row in prior_index['lessons']:
            prior_key: tuple[str, int] = (row['id'], row['revision'])
            if old.get(prior_key) != row['sha256'] or row['withdrawn'] and prior_key not in withdrawn:
                raise ValueError('history does not preserve previous index')
    for entry in manifest.entries:
        key: tuple[str, int] = (entry.id, entry.revision)
        if key in old and entry.withdrawn != (key in withdrawn):
            raise ValueError('withdrawal state does not match durable history')
    output.mkdir(parents=True)
    cards: dict[int, str] = {c.id: c.name for c in dataset.cards}
    catalog: dict[str, object] = {'format': 'ygolesson-catalog', 'version': 1, 'locale': 'en', 'cards': [{'passcode': c.id, 'name': c.name, 'text': c.text or '', 'availability': 'unknown'} for c in dataset.cards]}
    catalog['revision'] = sha256(json.dumps(catalog, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
    (output / 'catalog.json').write_text(json.dumps(catalog, ensure_ascii=False), encoding='utf-8')
    seen: set[tuple[str, int]] = set()
    entries: list[dict[str, object]] = []
    for entry in manifest.entries:
        key: tuple[str, int] = (entry.id, entry.revision)
        if key not in old:
            raise ValueError('revision missing durable history pin')
        if key in seen or old[key] != entry.sha256:
            raise ValueError('duplicate or mutated lesson revision')
        seen.add(key)
        if entry.unavailable or entry.withdrawn:
            check_public(entry.model_dump(mode='json'))
            entries.append({'id': entry.id, 'revision': entry.revision, 'title': entry.title or entry.id, 'tags': entry.tags, 'guide': entry.guide, 'variants': [], 'requirements': entry.missing, 'missing': entry.missing, 'length': 0, 'sha256': entry.sha256, 'withdrawn': entry.withdrawn, 'successor': entry.successor, 'unavailable': True, 'starters': entry.starters, 'deck': entry.deck, 'interactions': entry.interactions, 'reason': entry.reason or 'Not verified by the desktop player'})
            continue
        path: Path = root / entry.id / f'{entry.revision}.ygolesson'
        if path.is_symlink() or path.parent.is_symlink():
            raise ValueError('lesson symlinks are forbidden')
        if not path.is_file() or path.stat().st_size > 1048576 or not path.resolve().is_relative_to(root.resolve()):
            raise ValueError('invalid lesson path or size')
        record_path: Path = root / 'validation' / entry.id / f'{entry.revision}.json'
        if record_path.is_symlink() or record_path.parent.is_symlink() or (root / 'validation').is_symlink() or not record_path.resolve().is_relative_to(root.resolve()) or record_path.stat().st_size > 16384:
            raise ValueError('invalid validation record')
        validation: Validation = Validation.model_validate_json(record_path.read_bytes())
        content: bytes = path.read_bytes()
        digest: str = sha256(content).hexdigest()
        if digest != entry.sha256 or (validation.id, validation.revision, validation.sha256, validation.result) != (entry.id, entry.revision, digest, "passed"):
            raise ValueError('lesson validation digest mismatch')
        if verifier is None or not verifier(content):
            raise ValueError("desktop validation unavailable")
        doc: LessonDocument = parse_lesson(content)
        if (doc.id, doc.revision) != key or doc.status != 'playable' or doc.recording is None:
            raise ValueError('lesson is not a matching playable revision')
        check_public(doc.model_dump(mode='json'))
        check_public(entry.model_dump(mode='json'))
        required: set[int] = {copy.passcode for setup in [doc.setup] + [v.setup for v in doc.graph.variants if v.setup is not None] for seat in (setup.player, setup.opponent) for copy in seat.main + seat.extra}
        required.update(entry.auxiliary)
        missing: list[int] = sorted(required - cards.keys())
        row: dict[str, object] = {'id': entry.id, 'revision': entry.revision, 'title': doc.title, 'tags': entry.tags, 'guide': entry.guide, 'variants': [v.name for v in doc.graph.variants], 'requirements': sorted(required), 'length': len(content), 'sha256': digest, 'withdrawn': entry.withdrawn, 'successor': entry.successor, 'missing': missing, 'unavailable': False, 'starters': entry.starters, 'deck': entry.deck, 'interactions': entry.interactions}
        entries.append(row)
        if not missing and not entry.withdrawn:
            target: Path = output / entry.id
            target.mkdir(exist_ok=True)
            (target / f'{entry.revision}.ygolesson').write_bytes(content)
    if not old.keys() <= seen:
        raise ValueError('published revisions must remain indexed')
    index: LessonIndex = LessonIndex.model_validate({'format': 'ygolesson-index', 'version': 1, 'lessons': entries})
    (output / 'index.json').write_text(index.model_dump_json(), encoding='utf-8')
