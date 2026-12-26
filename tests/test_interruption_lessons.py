import json
import re
from pathlib import Path

import pytest

ROOT: Path = Path(__file__).resolve().parents[1]


def validate_index(index: dict[str, object]) -> None:
    sources: list[dict[str, object]] = index['sources']
    rows: list[dict[str, object]] = index['lessons']
    scenarios: list[dict[str, object]] = index['scenarios']
    source_ids: list[str] = [source['id'] for source in sources]
    row_ids: list[str] = [row['id'] for row in rows]
    scenario_ids: list[str] = [scenario['id'] for scenario in scenarios]
    assert len(source_ids) == len(set(source_ids))
    assert len(row_ids) == len(set(row_ids))
    assert len(scenario_ids) == len(set(scenario_ids))
    assert {scenario['path'] for scenario in scenarios} == {str(path.relative_to(ROOT)) for path in (ROOT / 'data/practice').rglob('*.ygolesson')}
    for scenario in scenarios:
        assert scenario['objective'] == json.loads((ROOT / scenario['path']).read_text())['objective']
        assert scenario['lesson_refs'] or scenario['other_refs']
        assert set(scenario['lesson_refs']) <= set(row_ids)
        for ref in scenario['lesson_refs']:
            assert scenario['id'] in next(row['scenario_ids'] for row in rows if row['id'] == ref)
        assert all((ROOT / ref).is_file() for ref in scenario['other_refs'])
    expected: set[str] = ({f'medius-historical-{n}' for n in range(1, 49)} | {f'medius-update-{n}' for n in range(49, 59)} | {f'toon-{n}' for n in range(1, 64)} | {'medius-video', 'yaccine'})
    assert set(row_ids) == expected
    sizes: dict[str, int] = {source['id']: source['line_count'] for source in sources}
    for row in rows:
        assert row['source_id'] in sizes
        assert 1 <= row['start_line'] <= row['end_line'] <= sizes[row['source_id']]
        assert row['disposition'] in {'reviewed', 'no-window', 'linked-only'}
        assert row['explanation']
        for ref in row['scenario_ids']:
            assert row['id'] in next(scenario['lesson_refs'] for scenario in scenarios if scenario['id'] == ref)
        assert set(row['scenario_ids']) <= set(scenario_ids)
        assert all((ROOT / ref).is_file() for ref in row['coverage_refs'])
    assert all((ROOT / ref).is_file() for ref in index['additional_coverage_refs'])


def test_coverage_index() -> None:
    index: dict[str, object] = json.loads((ROOT / 'data/practice/coverage.json').read_text())
    validate_index(index)


def test_missing_row_and_duplicate_scenario_fail() -> None:
    index: dict[str, object] = json.loads((ROOT / 'data/practice/coverage.json').read_text())
    index['lessons'].pop()
    with pytest.raises(AssertionError):
        validate_index(index)
    index = json.loads((ROOT / 'data/practice/coverage.json').read_text())
    index['scenarios'] = [{'id': 'duplicate'}, {'id': 'duplicate'}]
    with pytest.raises(AssertionError):
        validate_index(index)


def validate_audits(index: dict[str, object], audits: list[dict[str, object]]) -> None:
    rows: dict[str, dict[str, object]] = {row['id']: row for row in index['lessons']}
    scenarios: dict[str, dict[str, object]] = {scenario['id']: scenario for scenario in index['scenarios']}
    audit_ids: list[str] = [key for audit in audits for key in audit]
    assert len(audit_ids) == len(set(audit_ids)) == 123
    assert set(audit_ids) == set(rows)
    for audit in audits:
        for lesson_id, record in audit.items():
            row: dict[str, object] = rows[lesson_id]
            assert record['review'].strip()
            assert record['review'] in row['explanation']
            assert set(record['refs']) <= set(row['scenario_ids'])
            for decision in record['new']:
                slug, title, line_range, description, gap = decision
                assert all(value.strip() for value in decision)
                match: re.Match[str] | None = re.fullmatch(r'(\d+)[–-](\d+)', line_range)
                assert match is not None
                start, end = map(int, match.groups())
                assert row['start_line'] <= start <= end <= row['end_line']
                assert slug in row['scenario_ids']
                scenario: dict[str, object] = scenarios[slug]
                assert gap in scenario['unresolved']
                assert all(str(item).strip() for item in scenario['unresolved'])
                source: dict[str, object] = next(source for source in index['sources'] if source['id'] == row['source_id'])
                assert source['path'] in scenario['provenance']
                assert lesson_id in scenario['provenance'] and line_range in scenario['provenance']


def test_full_audit_coverage() -> None:
    index: dict[str, object] = json.loads((ROOT / 'data/practice/coverage.json').read_text())
    audits: list[dict[str, object]] = [json.loads(path.read_text()) for path in sorted((ROOT / 'data/practice').glob('audit-*/audit.json'))]
    validate_audits(index, audits)


def test_audit_detects_missing_review_and_scenario() -> None:
    index: dict[str, object] = json.loads((ROOT / 'data/practice/coverage.json').read_text())
    audits: list[dict[str, object]] = [json.loads(path.read_text()) for path in sorted((ROOT / 'data/practice').glob('audit-*/audit.json'))]
    record: dict[str, object] = next(record for audit in audits for record in audit.values() if record['new'])
    original_review: str = record['review']
    record['review'] = ''
    with pytest.raises(AssertionError):
        validate_audits(index, audits)
    record['review'] = original_review
    record['new'][0][0] = 'missing-scenario'
    with pytest.raises(AssertionError):
        validate_audits(index, audits)
