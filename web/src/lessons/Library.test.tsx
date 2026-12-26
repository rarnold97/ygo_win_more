import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { LessonLibrary } from './Library';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const row = {id:'sample',revision:1,title:'Sample lesson',tags:['Nibiru'],guide:'Deck',variants:['Line'],requirements:[123],missing:[],length:22,sha256:'a'.repeat(64),withdrawn:false,successor:null};
function load(lessons: unknown[]) { vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ok:true,json:async () => ({format:'ygolesson-index',version:1,lessons})})); render(<LessonLibrary />); }
test('search and separate launch and download', async () => { load([row]); expect(await screen.findByText('Sample lesson')).toBeTruthy(); fireEvent.change(screen.getByLabelText('Search lessons'),{target:{value:'123'}}); expect(screen.getByText('Sample lesson')).toBeTruthy(); expect(screen.getByRole('link',{name:'Open lesson'}).getAttribute('href')).toBe('ygolesson://open/sample?revision=1'); });
test('rejects unsafe index', async () => { load([{...row,id:'../escape'}]); expect(await screen.findByRole('alert')).toBeTruthy(); expect(screen.queryByRole('link',{name:'Open lesson'})).toBeNull(); });
test('withdrawn and missing entries cannot launch', async () => { load([{...row,withdrawn:true}, {...row,id:'other',missing:[123]}]); expect(await screen.findByText('Withdrawn')).toBeTruthy(); expect(screen.queryByRole('link',{name:'Open lesson'})).toBeNull(); });
test('rejects zero-length launchable revision', async () => { load([{...row,length:0}]); expect(await screen.findByRole('alert')).toBeTruthy(); });
test('shows older unavailable reason', async () => { load([{...row,revision:1,unavailable:true,length:0,reason:'Awaiting verification'}, {...row,revision:2}]); expect(await screen.findByText('Older revisions')).toBeTruthy(); expect(screen.getByText(/Awaiting verification/)).toBeTruthy(); });

test('validates real generated index including code point boundaries and withdrawn history', async () => {
  const { execFileSync } = await import('node:child_process');
  const { validateIndex } = await import('./Library');
  const script = `
import json, tempfile
from pathlib import Path
from yugioh_tools.lesson_index import generate_lessons
from yugioh_tools.models import Dataset
with tempfile.TemporaryDirectory() as temp:
    root: Path = Path(temp) / 'input'
    root.mkdir()
    row: dict = {'id': 'example', 'revision': 9007199254740991, 'sha256': 'a' * 64, 'withdrawn': True, 'reason': '😀' * 2000, 'missing': [4294967295]}
    (root / 'history.json').write_text(json.dumps({'entries': [row]}))
    (root / 'library.json').write_text(json.dumps({'entries': [row]}))
    generate_lessons(Dataset(), root, Path(temp) / 'out', Path(temp) / 'old')
    print((Path(temp) / 'out/index.json').read_text())
`;
  const result = JSON.parse(execFileSync('uv', ['run', 'python', '-c', script], { cwd: '..', encoding: 'utf8' }));
  expect(validateIndex(result)[0].withdrawn).toBe(true);
  expect(validateIndex(result)[0].reason).toHaveLength(4000);
  expect(() => validateIndex({...result, lessons: [{...result.lessons[0], reason: '😀'.repeat(2001)}]})).toThrow();
  expect(() => validateIndex({...result, lessons: [{...result.lessons[0], deck: 'x'.repeat(2001)}]})).toThrow();
});
