import { useEffect, useRef, useState } from 'react';
import type { Card } from './generated/content';
import './StudyCard.css';

export type StudyCardProps = { card: Card; variant: 'tile' | 'preview'; details?: boolean; headingLevel?: 2 | 3 };
type Entry = { scan?: string; illustration?: string };
let manifest: Promise<Record<string, Entry>> | undefined;
let faceManifest: Promise<Record<string, unknown>> | undefined;
let generatedManifest: Promise<Record<string, unknown>> | undefined;

function loadIndex<T>(url: string): Promise<Record<string, T>> {
  return new Promise(resolve => {
    const controller = new AbortController();
    const timer = setTimeout(() => { controller.abort(); resolve({}); }, 1000);
    fetch(url, { signal: controller.signal }).then(async response => {
      if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return {};
      const value: unknown = await response.json();
      return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, T> : {};
    }).catch(() => ({})).then(value => { clearTimeout(timer); resolve(value); });
  });
}

export function StudyCard({ card, variant, details = true, headingLevel }: StudyCardProps) {
  const [entries, setEntries] = useState<Record<string, Entry> | null>(null);
  const [faces, setFaces] = useState<Record<string, unknown> | null>(null);
  const [generated, setGenerated] = useState<Record<string, unknown> | null>(null);
  const [failure, setFailure] = useState<{ id: number; urls: string[] }>({ id: card.id, urls: [] });
  if (failure.id !== card.id) setFailure({ id: card.id, urls: [] });
  const failed = failure.id === card.id ? failure.urls : [];
  useEffect(() => {
    manifest ??= loadIndex<Entry>('/local-study/index.json');
    let active = true;
    manifest.then(value => { if (active) setEntries(value); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    generatedManifest ??= loadIndex<unknown>('/generated/art/index.json');
    let active = true;
    generatedManifest.then(value => { if (active) setGenerated(value); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    faceManifest ??= loadIndex<unknown>('/local-study/faces/index.json');
    let active = true;
    faceManifest.then(value => { if (active) setFaces(value); });
    return () => { active = false; };
  }, []);
  const id = String(card.id);
  const entry = entries && Object.hasOwn(entries, id) ? entries[id] : undefined;
  const valid = (url: unknown, folder: string) => typeof url === 'string' && new RegExp(`^/local-study/${folder}/${card.id}\\.(jpg|jpeg|png|webp)$`).test(url) ? url : undefined;
  const scan = valid(entry?.scan, 'scans');
  const illustration = valid(entry?.illustration, 'illustrations');
  const faceValue = faces && Object.hasOwn(faces, id) ? faces[id] : undefined;
  const match = typeof faceValue === 'string' ? /^\/local-study\/faces\/([1-9][0-9]*)\.[0-9a-f]{16}\.webp$/.exec(faceValue) : null;
  const face = match && match[1] === id && match[0] === faceValue ? faceValue as string : undefined;
  const catalogArt = typeof card.art === 'string' && new RegExp(`^/generated/art/${card.id}\\.(jpg|jpeg|png|webp)$`).test(card.art) ? card.art : undefined;
  const sourceId = generated && Object.hasOwn(generated, id) ? generated[id] : undefined;
  const generatedArt = typeof sourceId === 'number' && Number.isSafeInteger(sourceId) && sourceId > 0
    ? `/generated/art/${sourceId}.jpg`
    : undefined;
  const src = entries === null ? undefined : scan && !failed.includes(scan) ? scan : faces === null ? undefined : [face, illustration, generatedArt, catalogArt].find(url => url && !failed.includes(url));
  const current = useRef<{ id: number; src: string | undefined }>({ id: card.id, src });
  current.current = { id: card.id, src };
  const isScan = !!src && src === scan;
  const isFullCard = isScan || (!!src && src === face);
  return <span className={`study-card study-card--${variant}${isFullCard ? ' study-card--full-card' : ''}${isScan ? ' study-card--scan' : ''}`}>
    <span className="study-card__face">
      {src ? <img key={`${card.id}:${src}`} className="study-card__art" src={src} alt="" loading="lazy" onError={() => {
        if (current.current.id !== card.id || current.current.src !== src) return;
        setFailure(value => ({ id: card.id, urls: [...(value.id === card.id ? value.urls : []), src] }));
      }} /> : <span className="study-card__placeholder" aria-hidden="true" />}
    </span>
    <span className="study-card__name" role={variant === 'preview' && headingLevel ? 'heading' : undefined} aria-level={variant === 'preview' ? headingLevel : undefined}>{card.name}</span>
    {variant === 'preview' && details && <span className="study-card__details">{card.text}</span>}
  </span>;
}
