import { expect, test } from 'vitest';
import { parseDates, parseTopics, progress, schedule, toCsv } from './schedule';

const plan = { id: 'BSIT', start: '2026-12-14', days: [1, 3], skip: ['2026-12-16'], topics: parseTopics('Intro | 2\n\nLoops\nArrays | 0\nFiles | 2') };

test('parses topics with meetings, defaulting to 1', () => {
  expect(plan.topics.map((t) => [t.title, t.meetings])).toEqual([['Intro', 2], ['Loops', 1], ['Arrays', 1], ['Files', 2]]);
  expect(parseDates('2026-12-16, 2027-01-01 x')).toEqual(['2026-12-16', '2027-01-01']);
});

test('lays topics on Mon/Wed, skipping a holiday', () => {
  // slots: 12-14, 12-21, 12-23, 12-28, 12-30, 01-04, 01-06 (12-16 skipped)
  expect(schedule(plan).map((r) => [r.from, r.to])).toEqual([
    ['2026-12-14', '2026-12-21'],
    ['2026-12-23', '2026-12-23'],
    ['2026-12-28', '2026-12-28'],
    ['2026-12-30', '2027-01-04'],
  ]);
  expect(schedule({ ...plan, days: [] }).every((r) => !r.from)).toBe(true);
});

test('counts behind and ahead against today', () => {
  const rows = schedule(plan);
  rows[0].done = true;
  rows[3].done = true;
  expect(progress(rows, '2026-12-29')).toEqual({ done: 2, behind: 2, ahead: 1 }); // Loops and Arrays are overdue, Files taught early
  expect(toCsv(rows).split('\n')[1]).toBe('"Intro",2,2026-12-14,2026-12-21,yes');
});
