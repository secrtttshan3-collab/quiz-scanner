import { describe, expect, test } from 'vitest';
import { localDate, pointsEarned, type Meeting } from './attendance';
import type { Term } from './excel/classRecord';

const m = (date: string, marks: Meeting['marks'], term: Term = 'prelim'): Meeting => ({ classId: 'a.xlsx', term, date, marks });

describe('attendance', () => {
  test('adds 2 for present, 1 for late, 0 for absent, within one class and term', () => {
    const meetings = [
      m('2026-12-01', { 'cruz, ana': 'P' }),
      m('2026-12-02', { 'cruz, ana': 'L' }),
      m('2026-12-03', { 'cruz, ana': 'A' }),
      m('2026-12-04', {}),
      m('2027-01-05', { 'cruz, ana': 'P' }, 'midterm'),
    ];
    expect(pointsEarned(meetings, 'a.xlsx', 'prelim', '  CRUZ,   Ana ')).toBe(3);
    expect(pointsEarned(meetings, 'b.xlsx', 'prelim', 'Cruz, Ana')).toBe(0);
  });

  test('the date is the local day, not the UTC day', () => {
    expect(localDate(new Date(2026, 11, 11, 0, 30))).toBe('2026-12-11');
  });
});
