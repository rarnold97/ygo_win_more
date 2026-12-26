import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseLesson } from './document';
const fixtures = '../tests/fixtures/lessons';
describe('shared lesson contract', () => {
  for (const name of readdirSync(fixtures).filter(n => n.endsWith('.ygolesson')).sort()) {
    it(name, () => {
      const bytes = readFileSync(join(fixtures, name));
      if (name.startsWith('invalid-')) expect(() => parseLesson(bytes)).toThrow();
      else {
        const doc = parseLesson(bytes);
        expect(parseLesson(new TextEncoder().encode(JSON.stringify(doc))).graph).toEqual(doc.graph);
      }
    });
  }
  it.each([new Uint8Array([0xff]), new TextEncoder().encode('['.repeat(33) + ']'.repeat(33)), new Uint8Array(1048577)])('rejects invalid wire input', bytes => {
    expect(() => parseLesson(bytes)).toThrow();
  });
});

describe('additional semantic limits', () => {
  it('rejects a missing hint prefix node', () => {
    const doc = JSON.parse(readFileSync(join(fixtures, 'draft.ygolesson'), 'utf8'));
    doc.hints = [{ node: 'first', prefix: ['missing'], answers: [] }];
    expect(() => parseLesson(new TextEncoder().encode(JSON.stringify(doc)))).toThrow();
  });
  it('accepts 8192 recording work units and rejects more', () => {
    const doc = JSON.parse(readFileSync(join(fixtures, 'synthetic-playable.ygolesson'), 'utf8'));
    const decision = doc.recording.paths[0].decisions[0];
    decision.choices = Array(63).fill({action: 'pass'});
    doc.recording.paths[0].decisions = Array.from({length: 128}, (_, i) => ({...decision, id: `decision-${i}`}));
    expect(() => parseLesson(new TextEncoder().encode(JSON.stringify(doc)))).not.toThrow();
    doc.recording.paths[0].decisions[0] = { ...decision, id: 'decision-0', choices: Array(64).fill({action: 'pass'}) };
    expect(() => parseLesson(new TextEncoder().encode(JSON.stringify(doc)))).toThrow();
  });
});

 it('rejects equivalent escaped duplicate keys', () => {
   expect(() => parseLesson(new TextEncoder().encode('{"id":1,"\\u0069d":2}'))).toThrow(/duplicate/);
 });
