import { describe, expect, test } from 'vitest';
import { analyze, toCsv, verdict } from './analysis';
import type { Mark } from './scoring';

// 10 sheets: 3 get both right, 4 get only item 1, 3 get neither. Top and bottom groups are 3 each.
const sheets: Mark[][] = [...Array(3).fill(['A', 'B']), ...Array(4).fill(['A', 'C']), ...Array(3).fill(['D', 'blank'])];

describe('item analysis', () => {
  test('matches the hand-computed example, in any scan order', () => {
    const [one, two] = analyze(sheets, ['A', 'B']);
    expect(one).toMatchObject({ item: 1, correct: 0.7, discrimination: 1, counts: { A: 7, B: 0, C: 0, D: 3, E: 0, blank: 0 } });
    expect(two).toMatchObject({ correct: 0.3, discrimination: 1, counts: { B: 3, C: 4, blank: 3 } });
    expect(analyze([...sheets].reverse(), ['A', 'B'])).toEqual([one, two]);
  });

  test('needs 10 sheets for a discrimination index', () => {
    expect(analyze(sheets.slice(0, 9), ['A', 'B'])[0].discrimination).toBeNull();
  });

  test('labels the index', () => {
    expect([0.4, 0.39, 0.3, 0.2, 0.19, 0, -0.01].map(verdict)).toEqual([
      'very good', 'good', 'good', 'marginal', 'poor', 'poor', 'check the key',
    ]);
  });

  test('csv marks items under 50% correct for reteaching', () => {
    const rows = toCsv(analyze(sheets, ['A', 'B'])).trim().split('\n');
    expect(rows[2]).toBe('2,B,30,0,3,4,0,0,3,1.00,very good,reteach');
  });
});
