import { expect, it } from 'vitest';
import { parseBonus, score } from './scoring';

const key = ['A', 'B', 'C', 'D'] as const;

it('counts bonus items correct whether blank, wrong or ambiguous', () => {
  const g = score(['A', 'B', 'blank', 'ambiguous'], [...key], [3, 4]);
  expect(g.perItem).toEqual(['correct', 'correct', 'correct', 'correct']);
  expect(score(['D', 'A', 'A', 'A'], [...key], [3, 4]).score).toBe(2);
});

it('still flags a blank regular item', () => {
  expect(score(['A', 'blank', 'C', 'D'], [...key], [4]).perItem[1]).toBe('flagged');
});

it('validates bonus numbers', () => {
  expect(parseBonus('3, 4', 4)).toEqual([3, 4]);
  expect(parseBonus('', 4)).toEqual([]);
  expect(typeof parseBonus('9', 4)).toBe('string');
  expect(typeof parseBonus('1 2 3 4', 4)).toBe('string');
});
