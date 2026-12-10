import 'fake-indexeddb/auto';
import { describe, expect, test } from 'vitest';
import { allMeetings, deleteMeeting, saveMeeting } from './records';

describe('records', () => {
  test('saving the same class, term and date replaces the meeting; delete removes it', async () => {
    const m = { classId: 'a.xlsx', term: 'prelim' as const, date: '2026-12-01', marks: { x: 'P' as const } };
    await saveMeeting(m);
    await saveMeeting({ ...m, marks: { x: 'L' } });
    expect(await allMeetings()).toEqual([{ ...m, marks: { x: 'L' } }]);
    await deleteMeeting(m);
    expect(await allMeetings()).toEqual([]);
  });
});
