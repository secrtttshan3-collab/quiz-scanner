import { describe, expect, test } from 'vitest';
import { parseOrder, printedAt, toA } from './sets';

describe('Set B order', () => {
  test('reads an order typed in several ways', () => {
    expect(parseOrder('3, 1,2', 3)).toEqual([3, 1, 2]);
    expect(parseOrder('3\n1; 2,', 3)).toEqual([3, 1, 2]);
  });

  test('names what is wrong with an order', () => {
    expect(parseOrder('1, 1, 3', 3)).toBe('Set B order: missing 2; repeated 1.');
    expect(parseOrder('1, 2, 4', 3)).toBe('Set B order: missing 3; not an item number: 4.');
    expect(parseOrder('1, two, 3', 3)).toBe('Set B order: missing 2; not an item number: two.');
  });

  test('maps printed positions to Set A and back', () => {
    const order = [3, 1, 2];
    expect([0, 1, 2].map((p) => toA(p, 'B', order))).toEqual([2, 0, 1]);
    expect([0, 1, 2].map((a) => printedAt(a, 'B', order))).toEqual([1, 2, 0]);
    expect(toA(1, 'A', order)).toBe(1);
    expect(toA(1, null, order)).toBe(1);
  });
});
