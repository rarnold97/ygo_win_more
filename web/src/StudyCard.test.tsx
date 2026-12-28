import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { StudyCard } from './StudyCard';
import { CardTile } from './CardTile';
import type { Card } from './generated/content';

const card: Card = { id: 123, name: 'Example', text: 'Readable effect text', alias_of: null, aliases: [], card_type: 'Monster', attribute: null, level: 4, stat_kind: 'level', art: '/generated/art/123.jpg', resolution: 'resolved', sources: [] };
afterEach(cleanup);
beforeAll(() => { vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({ '123': { scan: '/local-study/scans/123.png', illustration: '/local-study/illustrations/123.jpg' } }) })); });
test('scan falls back to prepared and catalog art then text and resets on card change', async () => {
  const { container, rerender } = render(<StudyCard card={card} variant="preview" />);
  await waitFor(() => expect(container.querySelector('.study-card__art')).toBeInTheDocument());
  const image = container.querySelector('.study-card__art')!;
  await waitFor(() => expect(image).toHaveAttribute('src', '/local-study/scans/123.png'));
  fireEvent.error(image);
  expect(container.querySelector('.study-card__art')!).toHaveAttribute('src', '/local-study/illustrations/123.jpg');
  expect(screen.getByText('Readable effect text')).toBeInTheDocument();
  fireEvent.error(container.querySelector('.study-card__art')!);
  expect(container.querySelector('.study-card__art')!).toHaveAttribute('src', '/generated/art/123.jpg');
  fireEvent.error(container.querySelector('.study-card__art')!);
  expect(container.querySelector('.study-card__art')).toBeNull();
  expect(screen.getAllByText('Example')).toHaveLength(1);
  rerender(<StudyCard card={{ ...card, id: 456, name: 'Other', art: '/generated/art/456.jpg' }} variant="preview" />);
  await waitFor(() => expect(container.querySelector('.study-card__art')!).toHaveAttribute('src', '/generated/art/456.jpg'));
  rerender(<StudyCard card={card} variant="preview" />);
  expect(container.querySelector('.study-card__art')!).toHaveAttribute('src', '/local-study/scans/123.png');
});
test('waits for delayed manifest before requesting artwork and tracks failures by URL', async () => {
  vi.resetModules();
  let resolveManifest!: (value: unknown) => void;
  const pending = new Promise(resolve => { resolveManifest = resolve; });
  vi.stubGlobal('fetch', vi.fn().mockReturnValue(pending));
  const { StudyCard: FreshStudyCard } = await import('./StudyCard');
  const { container, rerender } = render(<FreshStudyCard card={card} variant="preview" />);
  expect(container.querySelector('.study-card__art')).toBeNull();
  await act(async () => resolveManifest({ ok: true, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({ '123': { illustration: '/local-study/illustrations/123.jpg' } }) }));
  expect(container.querySelector('.study-card__art')!).toHaveAttribute('src', '/local-study/illustrations/123.jpg');
  fireEvent.error(container.querySelector('.study-card__art')!);
  expect(container.querySelector('.study-card__art')!).toHaveAttribute('src', '/generated/art/123.jpg');
  const other = { ...card, id: 456, name: 'Other', art: '/generated/art/456.jpg' };
  rerender(<FreshStudyCard card={other} variant="preview" />);
  fireEvent.error(container.querySelector('.study-card__art')!);
  rerender(<FreshStudyCard card={{ ...other, art: '/generated/art/456.png' }} variant="preview" />);
  expect(container.querySelector('.study-card__art')!).toHaveAttribute('src', '/generated/art/456.png');
});

test('uses the generated local artwork index for cards without an art URL', async () => {
  vi.resetModules();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
    ok: true,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => url === '/generated/art/index.json' ? { '123': 123, '456': 789 } : {},
  })));
  const { StudyCard: FreshStudyCard } = await import('./StudyCard');
  const { container, rerender } = render(
    <FreshStudyCard card={{ ...card, art: null }} variant="tile" />,
  );
  await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', '/generated/art/123.jpg'));
  rerender(<FreshStudyCard card={{ ...card, id: 456, art: null }} variant="tile" />);
  expect(container.querySelector('img')).toHaveAttribute('src', '/generated/art/789.jpg');
});
test.each([false, true])('card button invokes parent once, small=%s', (small) => {
  const onCard = vi.fn();
  render(<CardTile card={card} small={small} onCard={onCard} />);
  fireEvent.click(screen.getByRole('button', { name: 'View Example' }));
  expect(onCard).toHaveBeenCalledExactlyOnceWith(card);
});

test('preview details can be owned by its parent', () => {
  render(<StudyCard card={card} variant="preview" details={false} />);
  expect(screen.queryByText('Readable effect text')).toBeNull();
});

test('prefers scan then finished face then plain fallbacks', async () => {
  vi.resetModules();
  const fetcher = vi.fn(async (url: string) => ({ ok: true, headers: new Headers({ 'content-type': 'application/json' }), json: async () => url === '/local-study/faces/index.json' ? { '42': '/local-study/faces/42.0123456789abcdef.webp' } : { '42': { scan: '/local-study/scans/42.png', illustration: '/local-study/illustrations/42.jpg' } } }));
  vi.stubGlobal('fetch', fetcher);
  const { StudyCard: Fresh } = await import('./StudyCard');
  const { container } = render(<Fresh card={{ ...card, id: 42, art: '/generated/art/42.jpg' }} variant='preview' />);
  const face = container.querySelector('.study-card__face')!;
  for (const expected of ['/local-study/scans/42.png', '/local-study/faces/42.0123456789abcdef.webp', '/local-study/illustrations/42.jpg', '/generated/art/42.jpg']) {
    await waitFor(() => expect(face.querySelector('img')?.getAttribute('src')).toBe(expected));
    expect(face.querySelectorAll('img')).toHaveLength(1);
    expect(face.textContent).toBe('');
    fireEvent.error(face.querySelector('img')!);
  }
  expect(face.querySelectorAll('img')).toHaveLength(0);
  expect(face.querySelectorAll('.study-card__placeholder')).toHaveLength(1);
  expect(fetcher.mock.calls.some(([url]) => url.startsWith('/local-study/frames/'))).toBe(false);
});

test.each([
  ['wrong ID', '/local-study/faces/43.0123456789abcdef.webp'],
  ['non-string', 42],
  ['uppercase hash', '/local-study/faces/42.0123456789abcdeF.webp'],
  ['short hash', '/local-study/faces/42.0123456789abcde.webp'],
  ['long hash', '/local-study/faces/42.0123456789abcdef0.webp'],
  ['query', '/local-study/faces/42.0123456789abcdef.webp?x=1'],
  ['traversal', '/local-study/faces/../42.0123456789abcdef.webp'],
  ['foreign origin', 'https://example.org/local-study/faces/42.0123456789abcdef.webp'],
])('rejects forged face: %s', async (_label, value) => {
  vi.resetModules();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, headers: new Headers({ 'content-type': 'application/json' }), json: async () => url.includes('/faces/') ? { '42': value } : { '42': { illustration: '/local-study/illustrations/42.jpg' } } })));
  const { StudyCard: Fresh } = await import('./StudyCard');
  const { container } = render(<Fresh card={{ ...card, id: 42, art: '/generated/art/42.jpg' }} variant="preview" />);
  await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', '/local-study/illustrations/42.jpg'));
  expect(container.querySelector('.study-card__face')!.textContent).toBe('');
});

test.each(['bad MIME', 'HTML', 'array', 'null', 'rejection', '404'])('invalid face manifest %s preserves catalog fallback', async kind => {
  vi.resetModules();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (!url.includes('/faces/')) return { ok: true, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({}) };
    if (kind === 'rejection') throw new Error('offline');
    if (kind === '404') return { ok: false };
    return { ok: true, headers: new Headers({ 'content-type': kind === 'bad MIME' || kind === 'HTML' ? 'text/html' : 'application/json' }), json: async () => kind === 'array' ? [] : null };
  }));
  const { StudyCard: Fresh } = await import('./StudyCard');
  const { container } = render(<Fresh card={{ ...card, id: 42, art: '/generated/art/42.jpg' }} variant="preview" />);
  await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', '/generated/art/42.jpg'));
});

test('face works without art index and waits for higher priority scan', async () => {
  vi.resetModules();
  let resolveArt!: (value: unknown) => void;
  const pending = new Promise(resolve => { resolveArt = resolve; });
  vi.stubGlobal('fetch', vi.fn((url: string) => url === '/local-study/index.json' ? pending : Promise.resolve({ ok: true, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({ '42': '/local-study/faces/42.0123456789abcdef.webp' }) })));
  const { StudyCard: Fresh } = await import('./StudyCard');
  const { container } = render(<Fresh card={{ ...card, id: 42 }} variant="tile" />);
  expect(container.querySelector('img')).toBeNull();
  await act(async () => resolveArt({ ok: false }));
  await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', '/local-study/faces/42.0123456789abcdef.webp'));
});

test('known scan does not wait for face index', async () => {
  vi.resetModules();
  let resolveFaces!: (value: unknown) => void;
  const pending = new Promise(resolve => { resolveFaces = resolve; });
  vi.stubGlobal('fetch', vi.fn((url: string) => url.includes('/faces/') ? pending : Promise.resolve({ ok: true, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({ '42': { scan: '/local-study/scans/42.png' } }) })));
  const { StudyCard: Fresh } = await import('./StudyCard');
  const { container } = render(<Fresh card={{ ...card, id: 42 }} variant="tile" />);
  await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', '/local-study/scans/42.png'));
  fireEvent.error(container.querySelector('img')!);
  expect(container.querySelector('img')).toBeNull();
  await act(async () => resolveFaces({ ok: true, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({ '42': '/local-study/faces/42.0123456789abcdef.webp' }) }));
  expect(container.querySelector('img')).toHaveAttribute('src', '/local-study/faces/42.0123456789abcdef.webp');
});

test('late errors from another card cannot demote the current or restored scan', async () => {
  vi.resetModules();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, headers: new Headers({ 'content-type': 'application/json' }), json: async () => url.includes('/faces/') ? { '42': '/local-study/faces/42.0123456789abcdef.webp' } : { '42': { scan: '/local-study/scans/42.png' }, '43': { scan: '/local-study/scans/43.png' } } })));
  const { StudyCard: Fresh } = await import('./StudyCard');
  const first = { ...card, id: 42 };
  const { container, rerender } = render(<Fresh card={first} variant="preview" />);
  await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', '/local-study/scans/42.png'));
  const old = container.querySelector('img')!;
  rerender(<Fresh card={{ ...card, id: 43 }} variant="preview" />);
  expect(container.querySelector('img')).toHaveAttribute('src', '/local-study/scans/43.png');
  fireEvent.error(old);
  expect(container.querySelector('img')).toHaveAttribute('src', '/local-study/scans/43.png');
  rerender(<Fresh card={first} variant="preview" />);
  expect(container.querySelector('img')).toHaveAttribute('src', '/local-study/scans/42.png');
});

test.each(['fetch', 'body'] as const)('times out a stalled face %s and ignores its late completion', async stalled => {
  vi.resetModules();
  let resolveLate!: (value: unknown) => void;
  const pending = new Promise<unknown>(resolve => { resolveLate = resolve; });
  const faceMap = { '42': '/local-study/faces/42.0123456789abcdef.webp' };
  const response = (json: () => Promise<unknown>) => ({ ok: true, headers: new Headers({ 'content-type': 'application/json' }), json });
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (!url.includes('/faces/')) return Promise.resolve(response(async () => ({ '42': { illustration: '/local-study/illustrations/42.jpg' } })));
    return stalled === 'fetch' ? pending : Promise.resolve(response(() => pending));
  }));
  const { StudyCard: Fresh } = await import('./StudyCard');
  vi.useFakeTimers();
  try {
    const { container } = render(<Fresh card={{ ...card, id: 42, art: '/generated/art/42.jpg' }} variant="preview" />);
    await act(async () => { await Promise.resolve(); });
    expect(container.querySelector('img')).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(container.querySelector('img')).toHaveAttribute('src', '/local-study/illustrations/42.jpg');
    await act(async () => resolveLate(stalled === 'fetch' ? response(async () => faceMap) : faceMap));
    expect(container.querySelector('img')).toHaveAttribute('src', '/local-study/illustrations/42.jpg');
  } finally {
    vi.useRealTimers();
  }
});

test.each(['fetch', 'body'] as const)('times out a stalled art %s and ignores a late scan', async stalled => {
  vi.resetModules();
  let resolveLate!: (value: unknown) => void;
  const pending = new Promise<unknown>(resolve => { resolveLate = resolve; });
  const scanMap = { '42': { scan: '/local-study/scans/42.png' } };
  const response = (json: () => Promise<unknown>) => ({ ok: true, headers: new Headers({ 'content-type': 'application/json' }), json });
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (url.includes('/faces/')) return Promise.resolve(response(async () => ({ '42': '/local-study/faces/42.0123456789abcdef.webp' })));
    return stalled === 'fetch' ? pending : Promise.resolve(response(() => pending));
  }));
  const { StudyCard: Fresh } = await import('./StudyCard');
  vi.useFakeTimers();
  try {
    const { container } = render(<Fresh card={{ ...card, id: 42, art: '/generated/art/42.jpg' }} variant="preview" />);
    await act(async () => { await Promise.resolve(); });
    expect(container.querySelector('img')).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(container.querySelector('img')).toHaveAttribute('src', '/local-study/faces/42.0123456789abcdef.webp');
    await act(async () => resolveLate(stalled === 'fetch' ? response(async () => scanMap) : scanMap));
    expect(container.querySelector('img')).toHaveAttribute('src', '/local-study/faces/42.0123456789abcdef.webp');
  } finally {
    vi.useRealTimers();
  }
});
