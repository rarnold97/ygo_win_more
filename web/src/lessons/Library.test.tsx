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

test('local practice launches and shows busy and error feedback', async () => {
  vi.stubGlobal('location', {hostname:'127.0.0.1', protocol:'http:'});
  let resolveLaunch!: (value: unknown) => void;
  const launch = new Promise((resolve) => { resolveLaunch = resolve; });
  const practice = {id:'lucina-ash',revision:1,title:'Lucina Ash',objective:'Stop the line',provenance:'Source',ready:true,reason:'',steps:[]};
  vi.stubGlobal('fetch', vi.fn((url: string) => url === '/api/practice' ? Promise.resolve({ok:true,json:async () => ({lessons:[practice]})}) : url === '/api/practice/launch' ? launch : Promise.resolve({ok:true,json:async () => ({format:'ygolesson-index',version:1,lessons:[]})})));
  render(<LessonLibrary />);
  const button = await screen.findByRole('button', {name:'Open in MDPro3'});
  fireEvent.click(button);
  expect(screen.getByRole('button', {name:'Opening…'}).hasAttribute('disabled')).toBe(true);
  resolveLaunch({ok:false,json:async () => ({message:'MDPro3 unavailable'})});
  expect((await screen.findByRole('status')).textContent).toBe('MDPro3 unavailable');
});

test('groups ready tutorials and selects their guidance by default', async () => {
  vi.stubGlobal('location', {hostname:'127.0.0.1', protocol:'http:'});
  const base = {revision:1,objective:'Practice',provenance:'Source',ready:true,reason:'',steps:['Summon Medius']};
  vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve({ok:true,json:async () => url === '/api/practice' ? {lessons:[{...base,id:'lucina-ash',title:'Lucina Ash'}, {...base,id:'tutorial-medius',title:'Medius tutorial'}, {...base,id:'tutorial-draft',title:'Draft',ready:false}]} : {format:'ygolesson-index',version:1,lessons:[]}})));
  render(<LessonLibrary />);
  const select = await screen.findByLabelText('Choose a practice lesson') as HTMLSelectElement;
  expect(select.value).toBe('tutorial-medius');
  expect(screen.getByRole('group', {name:'Tutorials'}).textContent).toContain('Medius tutorial');
  expect(screen.getByRole('group', {name:'Interruptions'}).textContent).toContain('Lucina Ash');
  expect(screen.getByText('Tutorial steps').nextElementSibling?.textContent).toContain('Summon Medius');
  fireEvent.change(screen.getByLabelText('Search drafts'), {target:{value:'tutorial'}});
  expect(screen.getByText('Draft')).toBeTruthy();
});

test('separates unavailable runtime from drafts and avoids duplicate step numbers', async () => {
  vi.stubGlobal('location', {hostname:'127.0.0.1', protocol:'http:'});
  const base = {revision:1,objective:'Practice',provenance:'Source',ready:false,steps:['1. Summon Medius']};
  vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve({ok:true,json:async () => url === '/api/practice' ? {lessons:[{...base,id:'verified',title:'Verified',reason:'Set YGOTOOLS_MDPRO3_ROOT to a compatible package'}, {...base,id:'tutorial-draft',title:'Draft',reason:'Draft'}]} : {format:'ygolesson-index',version:1,lessons:[]}})));
  render(<LessonLibrary />);
  expect(await screen.findByText(/Set YGOTOOLS_MDPRO3_ROOT/)).toBeTruthy();
  expect(screen.getByText('App unavailable (1)')).toBeTruthy();
  expect(screen.getByText('Browse unverified drafts (1)')).toBeTruthy();
  expect(screen.getByText('Draft', {selector: 'p'})).toBeTruthy();
  expect(screen.getByText('Summon Medius')).toBeTruthy();
});
