import { describe, expect, test } from 'vitest';
import type { SheetConfig } from '../geometry';
import { readForm } from './read';
import { renderFilledForm, toGray, type Fill } from './testFixtures';

const cfg: SheetConfig = { questions: 50, choices: 5, paper: 'short', perPage: 4 };
const read = (fills: Fill[], c = cfg) => readForm(toGray(renderFilledForm(c, fills)), c).answers;

describe('readForm', () => {
  const chosen = Array.from({ length: 50 }, (_, i) => 'ABCDE'[(i * 3) % 5]);

  test.each(['short', 'long'] as const)('reads a fully-filled sheet (%s)', (paper) => {
    expect(read(chosen.map((choice, i) => ({ q: i + 1, choice })), { ...cfg, paper })).toEqual(chosen);
  });

  test('empty question is blank', () => {
    const answers = read([{ q: 1, choice: 'C' }]);
    expect(answers[0]).toBe('C');
    expect(answers.slice(1).every((a) => a === 'blank')).toBe(true);
  });

  test('two filled bubbles is ambiguous', () => {
    expect(read([{ q: 2, choice: 'A' }, { q: 2, choice: 'D' }])[1]).toBe('ambiguous');
  });

  test('faint stray mark below threshold stays blank', () => {
    const answers = read([
      { q: 1, choice: 'B', darkness: 0.1 },
      { q: 2, choice: 'B', darkness: 1, radiusMm: 0.4 },
    ]);
    expect(answers.slice(0, 2)).toEqual(['blank', 'blank']);
  });

  test('a half-hearted shade is flagged, not guessed', () => {
    expect(read([{ q: 1, choice: 'B', darkness: 0.35 }])[0]).toBe('ambiguous');
  });

  test('an erased smudge does not override a firm answer', () => {
    expect(read([{ q: 1, choice: 'A', darkness: 0.15 }, { q: 1, choice: 'E' }])[0]).toBe('E');
  });

  test('a pencil-grey shade counts', () => {
    expect(read([{ q: 1, choice: 'D', darkness: 0.6 }])[0]).toBe('D');
  });

  test('a washed-out image is flagged, never read', () => {
    const img = toGray(renderFilledForm(cfg, [{ q: 1, choice: 'A' }]));
    img.data = img.data.map((v) => 230 + v / 20);
    expect(readForm(img, cfg).answers.every((a) => a === 'ambiguous')).toBe(true);
  });
});
