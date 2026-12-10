import { describe, expect, test } from 'vitest';
import type { Meeting } from './attendance';
import { mergeMeetings, parseAttendanceFile } from './attendanceFile';

const m = (date: string, marks: Meeting['marks']): Meeting => ({ classId: 'a.xlsx', term: 'prelim', date, marks });
const file = (over: object) => JSON.stringify({ app: 'omr-attendance', version: 1, rosters: [], meetings: [], bonuses: [], ...over });

describe('attendance file', () => {
  test('reads a valid file', () => {
    const meetings = [m('2026-12-01', { a: 'P' })];
    expect(parseAttendanceFile(file({ meetings })).meetings).toEqual(meetings);
  });

  test('refuses anything that is not a valid attendance file', () => {
    const bad = [
      'PK\u0003\u0004',
      '{}',
      'null',
      file({ meetings: [m('2026-12-01', { x: 'Z' as 'P' })] }),
      file({ meetings: [m('Friday', { x: 'P' })] }),
      file({ bonuses: [{ classId: 'a', term: 'prelim', col: 'H', student: 'x', base: 1, bonus: 1, written: 2 }] }),
    ];
    for (const text of bad) expect(() => parseAttendanceFile(text), text).toThrow('not an attendance file');
  });

  test('merging twice changes nothing, and disagreements are reported, not overwritten', () => {
    const mine = [m('2026-12-01', { a: 'P' })];
    const theirs = [m('2026-12-01', { a: 'A', b: 'L' }), m('2026-12-02', { a: 'P' })];
    const first = mergeMeetings(mine, theirs);
    expect(first.changed).toEqual([m('2026-12-01', { a: 'P', b: 'L' }), m('2026-12-02', { a: 'P' })]);
    expect(first.conflicts).toEqual([{ classId: 'a.xlsx', term: 'prelim', date: '2026-12-01', student: 'a', mine: 'P', theirs: 'A' }]);
    expect(mergeMeetings(first.changed, theirs).changed).toEqual([]);
  });
});
