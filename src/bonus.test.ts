import { describe, expect, test } from 'vitest';
import { applyPlan, planBonus } from './bonus';

const cells = [{ name: 'Cruz, Ana', value: 38 }, { name: 'Reyes, Ben', value: 48 }, { name: 'Dela, Cy', value: null }];
const earned = (n: string) => ({ 'Cruz, Ana': 11, 'Reyes, Ben': 8, 'Dela, Cy': 9 })[n]!;
const where = { classId: 'a.xlsx', term: 'prelim' as const, col: 'S' as const };
const plan = (o: object = {}) => planBonus({ cells, max: 50, col: 'S', limit: null, earned, entries: [], ...o });

describe('attendance bonus', () => {
  test('gives as many points as fit under the maximum', () => {
    expect(plan().map((r) => [r.status, r.left, r.bonus, r.written])).toEqual([
      ['ok', 11, 11, 49],
      ['ok', 8, 2, 50],
      ['no-score', 9, 0, null],
    ]);
  });

  test('running it again changes nothing, and a limit of 0 gives the points back', () => {
    const first = applyPlan(plan(), where);
    const after = [{ ...cells[0], value: 49 }, { ...cells[1], value: 50 }, cells[2]];
    const again = applyPlan(plan({ cells: after, entries: first.keep }), where);
    expect(again.items).toEqual([]);
    expect(again.keep).toEqual(first.keep);
    const undo = applyPlan(plan({ cells: after, entries: first.keep, limit: 0 }), where);
    expect(undo.items).toEqual([{ name: 'Cruz, Ana', score: 38 }, { name: 'Reyes, Ben', score: 48 }]);
    expect(undo.drop.map((d) => d.student)).toEqual(['cruz, ana', 'reyes, ben']);
  });

  test('a score edited since the bonus is skipped until marked fresh', () => {
    const entries = applyPlan(plan(), where).keep;
    const edited = [{ ...cells[0], value: 45 }];
    expect(plan({ cells: edited, entries })[0].status).toBe('changed');
    expect(plan({ cells: edited, entries, fresh: new Set(['Cruz, Ana']) })[0]).toMatchObject({ base: 45, bonus: 5, written: 50 });
  });

  test('points used in another column are not available again', () => {
    const entries = [{ ...where, col: 'C' as const, student: 'cruz, ana', base: 10, bonus: 9, written: 19 }];
    expect(plan({ entries })[0]).toMatchObject({ left: 2, bonus: 2 });
  });

  test('skips fractions, formulas, over-maximum scores and shared names', () => {
    const odd = [
      { name: 'a', value: 17.5 },
      { name: 'b', value: '=1+1' },
      { name: 'c', value: 60 },
      { name: 'd', value: 1 },
      { name: 'D', value: 2 },
    ];
    expect(plan({ cells: odd, earned: () => 5 }).map((r) => r.status)).toEqual([
      'not-whole', 'no-score', 'over-max', 'duplicate', 'duplicate',
    ]);
  });
});
