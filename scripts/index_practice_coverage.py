"""Index local private course notes without copying their contents."""
import hashlib
import json
import re
from pathlib import Path

ROOT: Path = Path(__file__).resolve().parents[1]
SOURCE_ROOT: Path = ROOT.parent.parent if ROOT.parent.name == '.worktrees' else ROOT
SOURCES: list[tuple[str, str, int, int, str]] = [
    ('medius-historical', 'video_transcripts/elfnote_ars_magna_patron/trif_gaming_medius_power_patron_master_class.md', 1, 48, 'data/practice/medius/COVERAGE.md'),
    ('medius-update', 'video_transcripts/elfnote_ars_magna_patron/trif_gaming_medius_power_patron_master_class_post_october_banlist.md', 49, 58, 'data/practice/updates/COVERAGE.md'),
    ('medius-video', 'video_transcripts/elfnote_ars_magna_patron/trif_gaming_post_banlist_yt_transcript.md', 0, 0, 'data/practice/medius/COVERAGE.md'),
    ('toon', 'video_transcripts/toon/trif_gaming_toon_master_class.md', 1, 63, 'data/practice/toon/COVERAGE.md'),
    ('yaccine', 'video_transcripts/toon/yaccine_toon_tri_brigade_combos_video_yt.md', 0, 0, 'data/practice/toon/COVERAGE.md'),
]

sources: list[dict[str, object]] = []
rows: list[dict[str, object]] = []
for source_id, path, first, last, coverage in SOURCES:
    data: bytes = (SOURCE_ROOT / path).read_bytes()
    lines: list[str] = data.decode('utf-8').splitlines()
    sources.append({'id': source_id, 'path': path, 'sha256': hashlib.sha256(data).hexdigest(), 'line_count': len(lines)})
    starts: list[tuple[int, int]] = []
    cursor: int = 0
    for number in range(first, last + 1) if first else []:
        pattern: re.Pattern[str] = re.compile(rf'^## Lesson {number}(?:\b|:)')
        start: int = next(i for i in range(cursor, len(lines)) if pattern.match(lines[i]))
        starts.append((number, start + 1))
        cursor = start + 1
    if not starts:
        starts = [(0, 1)]
    for index, (number, start_line) in enumerate(starts):
        end_line: int = starts[index + 1][1] - 1 if index + 1 < len(starts) else len(lines)
        linked: bool = (source_id == 'medius-historical' and number in (47, 48)) or (source_id == 'toon' and number == 63)
        rows.append({'id': f'{source_id}-{number}' if number else source_id, 'source_id': source_id, 'label': f'Lesson {number}' if number else 'Transcript', 'start_line': start_line, 'end_line': end_line, 'disposition': 'linked-only' if linked else 'partial', 'coverage_refs': [coverage], 'explanation': ('Linked material was not inspected.' if linked else 'Partial index; consult the linked coverage notes for reviewed decisions and remaining gaps.'), 'scenario_ids': []})
# Audit records are the authoritative review of each source row.
audits: dict[str, dict[str, object]] = {}
audit_paths: dict[str, str] = {}
for audit_file in sorted((ROOT / 'data/practice').glob('audit-*/audit.json')):
    records: dict[str, dict[str, object]] = json.loads(audit_file.read_text())
    for row_id, record in records.items():
        if row_id in audits:
            raise ValueError(f'Duplicate review: {row_id}')
        audits[row_id] = record
        audit_paths[row_id] = str(audit_file.relative_to(ROOT))
row_lookup: dict[str, dict[str, object]] = {str(row['id']): row for row in rows}
expected: set[str] = set(row_lookup)
if set(audits) != expected:
    raise ValueError(f'Missing reviews: {sorted(expected - audits.keys())}; stale reviews: {sorted(audits.keys() - expected)}')
new_mapping: dict[str, str] = {}
new_documents: dict[str, dict[str, object]] = {}
for row_id, record in audits.items():
    row: dict[str, object] = row_lookup[row_id]
    if not record['review']:
        raise ValueError(f'Empty review: {row_id}')
    row['explanation'] = record['review']
    if row['disposition'] != 'linked-only':
        row['disposition'] = 'reviewed' if record['refs'] or record['new'] else 'no-window'
    elif record['refs'] or record['new']:
        raise ValueError(f'Linked-only row has decisions: {row_id}')
    row['coverage_refs'] = [audit_paths[row_id]]
    for entry in record['new']:
        if len(entry) != 5:
            raise ValueError(f'Invalid decision in {row_id}: {entry}')
        slug, title, span, objective, unresolved = entry
        match: re.Match[str] | None = re.fullmatch(r'(\d+)[–-](\d+)', span)
        if not match or not (row['start_line'] <= int(match[1]) <= int(match[2]) <= row['end_line']):
            raise ValueError(f'Invalid line span in {row_id}: {span}')
        if slug in new_mapping:
            raise ValueError(f'Duplicate decision: {slug}')
        new_mapping[slug] = row_id
        source: str = next(str(source['path']) for source in sources if source['id'] == row['source_id'])
        node_data: list[tuple[str, str, str]] = [('decision', 'player', objective)]
        document: dict[str, object] = {
            'format': 'ygolesson', 'version': 1, 'id': slug, 'revision': 1,
            'title': title, 'objective': objective,
            'provenance': f'{source}, {row_id}, lines {span}. Private study draft.', 'status': 'draft',
            'setup': {'player': {'lp': 8000, 'main': [], 'extra': [], 'opening': []}, 'opponent': {'lp': 8000, 'main': [], 'extra': [], 'opening': []}, 'first': 'player', 'seed': 1, 'seed_convention': 'ocgcore-u32-v1', 'draw_direction': 'first', 'draw_count': 0, 'rules': unresolved},
            'graph': {'revision': 1, 'nodes': [{'id': node_id, 'actor': actor, 'action': 'other', 'unresolved': unresolved, 'note': note} for node_id, actor, note in node_data],
                'edges': [],
                'variants': [{'id': slug, 'name': title, 'root': 'decision', 'watch_default': True}], 'starts': [{'id': 'start', 'name': 'Start', 'node': 'decision', 'variant': slug}], 'goals': []}, 'recording': None}
        new_documents[slug] = document
existing_decisions: set[str] = {path.stem for path in (ROOT / 'data/practice/decisions').glob('*.ygolesson')}
if existing_decisions - new_mapping.keys():
    raise ValueError(f'Stale generated decisions: {sorted(existing_decisions - new_mapping.keys())}')
other_ids: set[str] = {json.loads(path.read_text())['id'] for path in (ROOT / 'data/practice').rglob('*.ygolesson') if path.parent.name != 'decisions'}
if other_ids & new_mapping.keys():
    raise ValueError(f'New decisions duplicate existing scenarios: {sorted(other_ids & new_mapping.keys())}')
from yugioh_tools.lessons import parse_lesson
for slug, document in new_documents.items():
    payload: str = json.dumps(document, indent=2, ensure_ascii=False) + '\n'
    parse_lesson(payload.encode())
    destination: Path = ROOT / 'data/practice/decisions' / f'{slug}.ygolesson'
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(payload)
scenarios: list[dict[str, object]] = []
for file in sorted((ROOT / 'data/practice').rglob('*.ygolesson')):
    document: dict[str, object] = json.loads(file.read_text())
    provenance: str = str(document.get('provenance', ''))
    matches: list[str] = []
    other_refs: list[str] = []
    if document['id'] in new_mapping:
        matches = [new_mapping[document['id']]]
    elif document['id'] == 'lucina-ash':
        other_refs = ['data/duel/lucina-ash.json']
    elif document['id'] == 'lucina-droll':
        matches = ['medius-update-55']
        other_refs = ['data/duel/lucina-droll.json']
    elif document['id'] in ('tutorial-guide-lucina-to-photon-lord', 'tutorial-guide-lucina-to-theorealized-medius'):
        matches = ['medius-update-54']
        other_refs = ['data/guides/trif-medius.json']
    elif 'Yaccine' in provenance:
        matches = ['yaccine']
    elif 'Ultimate Toon Master Class' in provenance:
        matches = [f'toon-{n}' for n in re.findall(r'(?<!\d)(\d+):\d+', provenance)]
    elif 'YouTube transcript' in provenance:
        matches = ['medius-video']
    elif 'Historical' in provenance:
        number_matches: list[str] = re.findall(r'lesson (\d+)', provenance, re.I)
        line_match: re.Match[str] | None = re.search(r'lines? (\d+)', provenance, re.I)
        if number_matches:
            matches = list(dict.fromkeys(f'medius-historical-{number}' for number in number_matches))
        elif line_match:
            line: int = int(line_match.group(1))
            matches = [str(row['id']) for row in rows if row['source_id'] == 'medius-historical' and row['start_line'] <= line <= row['end_line']]
    elif re.search(r'post[ -](?:october|oct)', provenance, re.I):
        number_matches = re.findall(r'lesson (\d+)', provenance, re.I)
        if number_matches:
            matches = list(dict.fromkeys(f'medius-update-{number}' for number in number_matches))
    if not matches and not other_refs:
        raise ValueError(f'Unmapped provenance in {file}: {provenance}')
    unresolved: list[str] = [str(node['unresolved']) for node in document.get('graph', {}).get('nodes', []) if node.get('unresolved')]
    scenarios.append({'id': document['id'], 'path': str(file.relative_to(ROOT)), 'title': document.get('title'), 'objective': document.get('objective'), 'provenance': provenance, 'unresolved': unresolved, 'lesson_refs': matches, 'primary_lesson_refs': list(matches), 'other_refs': other_refs})
    for row in rows:
        if row['id'] in matches:
            row['scenario_ids'].append(document['id'])
scenario_lookup: dict[str, dict[str, object]] = {str(scenario['id']): scenario for scenario in scenarios}
if len(scenario_lookup) != len(scenarios):
    raise ValueError('Duplicate scenario IDs')
for row_id, record in audits.items():
    for scenario_id in record['refs']:
        if scenario_id not in scenario_lookup:
            raise ValueError(f'Dangling scenario reference {scenario_id} in {row_id}')
        row: dict[str, object] = row_lookup[row_id]
        scenario: dict[str, object] = scenario_lookup[scenario_id]
        if scenario_id not in row['scenario_ids']:
            row['scenario_ids'].append(scenario_id)
        if row_id not in scenario['lesson_refs']:
            scenario['lesson_refs'].append(row_id)
for row in rows:
    explanation: str = str(row['explanation'])
    references: set[str] = set(re.findall(r'([a-z0-9-]+)\.ygolesson', explanation))
    references.update(re.findall(r'`([a-z0-9-]+)`', explanation))
    for scenario_id in sorted(references & scenario_lookup.keys()):
        scenario: dict[str, object] = scenario_lookup[scenario_id]
        if scenario_id not in row['scenario_ids']:
            row['scenario_ids'].append(scenario_id)
        if row['id'] not in scenario['lesson_refs']:
            scenario['lesson_refs'].append(row['id'])
for row in rows:
    if row['disposition'] == 'no-window' and row['scenario_ids']:
        row['disposition'] = 'reviewed'
output: dict[str, object] = {'version': 1, 'sources': sources, 'lessons': rows, 'scenarios': scenarios, 'additional_coverage_refs': ['data/practice/medius/HISTORICAL.md', 'data/practice/tutorials/COVERAGE.md', 'data/practice/matchups/COVERAGE.md'], 'limitations': 'Linked replay materials were not inspected. Study drafts are not verified replays.', 'replay_links': ['db_replays/toon_vs_meta.md']}
(ROOT / 'data/practice/coverage.json').write_text(json.dumps(output, indent=2) + '\n')
