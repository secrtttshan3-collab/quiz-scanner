import { describe, expect, test } from 'vitest';
import { score, type AnswerKey } from './scoring';

const key: AnswerKey = ['A', 'B', 'C'];

describe('score', () => {
  test('all correct', () => {
    expect(score(['A', 'B', 'C'], key)).toEqual({ score: 3, perItem: ['correct', 'correct', 'correct'] });
  });

  test('wrong counts zero, no penalty', () => {
    expect(score(['A', 'D', 'C'], key)).toEqual({ score: 2, perItem: ['correct', 'wrong', 'correct'] });
  });

  test('blank is flagged, not scored', () => {
    expect(score(['A', 'blank', 'C'], key)).toEqual({ score: 2, perItem: ['correct', 'flagged', 'correct'] });
  });

  test('double-marked is flagged', () => {
    expect(score(['ambiguous', 'B', 'C'], key)).toEqual({ score: 2, perItem: ['flagged', 'correct', 'correct'] });
  });

  test('an answer missing from the read is flagged, not skipped', () => {
    expect(score(['A'], key).perItem).toEqual(['correct', 'flagged', 'flagged']);
  });
});
