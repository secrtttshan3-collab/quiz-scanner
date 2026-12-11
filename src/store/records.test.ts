import 'fake-indexeddb/auto';
import { describe, expect, test, vi } from 'vitest';
import { allBonuses, allMeetings, deleteMeeting, keepStorage, renameStudents, saveBonuses, saveMeeting, type BonusEntry } from './records';

describe('records', () => {
  test('asks the browser to keep the data', async () => {
    const persist = vi.fn(async () => true);
    vi.stubGlobal('navigator', { storage: { persist } });
    await keepStorage();
    expect(persist).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  test('saving the same class, term and date replaces the meeting; delete removes it', async () => {
    const m = { classId: 'a.xlsx', term: 'prelim' as const, date: '2026-12-01', marks: { x: 'P' as const } };
    await saveMeeting(m);
    await saveMeeting({ ...m, marks: { x: 'L' } });
    expect(await allMeetings()).toEqual([{ ...m, marks: { x: 'L' } }]);
    await deleteMeeting(m);
    expect(await allMeetings()).toEqual([]);
  });
});

test('records follow renamed and removed students of one class', async () => {
  const meeting = { classId: 'c.xlsx', term: 'midterm' as const, date: '2026-12-02', marks: { a: 'P' as const, b: 'L' as const, z: 'A' as const } };
  const other = { ...meeting, classId: 'other.xlsx' };
  await saveMeeting(meeting);
  await saveMeeting(other);
  const bonus = (student: string, base: number): BonusEntry => ({ classId: 'c.xlsx', term: 'prelim', col: 'C', student, base, bonus: 1, written: base + 1 });
  await saveBonuses([bonus('a', 1), bonus('b', 2), bonus('c', 3), bonus('twin', 4)], []);
  const marks = async (classId: string) => (await allMeetings()).find((m) => m.classId === classId)!.marks;
  const owners = async () => Object.fromEntries((await allBonuses()).map((b) => [b.student, b.base]));

  await renameStudents(
    'c.xlsx',
    [
      { row: 8, from: 'A', to: 'B' },
      { row: 9, from: 'B', to: 'A' },
      { row: 10, from: 'C', to: '' },
      { row: 11, from: 'Twin', to: 'Solo' },
      { row: 12, from: '', to: 'New' },
    ],
    ['twin'],
  );
  expect(await marks('c.xlsx')).toEqual({ a: 'L', b: 'P', z: 'A' });
  expect(await marks('other.xlsx')).toEqual(other.marks);
  expect(await owners()).toEqual({ a: 2, b: 1, twin: 4 });

  // A name left over from a removed student is not inherited by whoever is renamed to it.
  await renameStudents('c.xlsx', [{ row: 9, from: 'Ghost', to: 'Z' }], []);
  expect(await marks('c.xlsx')).toEqual({ a: 'L', b: 'P' });
});
