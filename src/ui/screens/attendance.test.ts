// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, test, vi } from 'vitest';
import { allMeetings, deleteMeeting, saveMeeting, saveRoster } from '../../store/records';
import { attendanceScreen } from './attendance';

const el = document.createElement('section');
document.body.append(el);
const row = (n: string) => el.querySelector(`li[data-student="${n}"]`)!;
const tap = (n: string, t: string) => [...row(n).querySelectorAll('button')].find((b) => b.textContent === t)!.click();
const click = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === t)!.click();

describe('attendance screen', () => {
  test('saves every tap, counts the unmarked, and a deleted meeting takes its points with it', async () => {
    await saveRoster({ classId: 'a.xlsx', term: 'prelim', names: ['Cruz, Ana', 'Reyes, Ben'] });
    attendanceScreen(el);
    await vi.waitFor(() => expect(el.querySelectorAll('li[data-student]')).toHaveLength(2));

    tap('Cruz, Ana', 'L');
    await vi.waitFor(async () => expect((await allMeetings())[0].marks).toEqual({ 'cruz, ana': 'L' }));
    await vi.waitFor(() => expect(el.textContent).toContain('1 unmarked'));
    click('Mark the rest present'); // fills only the unmarked
    await vi.waitFor(async () => expect((await allMeetings())[0].marks).toEqual({ 'cruz, ana': 'L', 'reyes, ben': 'P' }));
    await vi.waitFor(() => expect(el.textContent).toContain('0 unmarked'));
    tap('Reyes, Ben', 'P'); // tapping the pressed button again clears it
    await vi.waitFor(() => expect(el.textContent).toContain('1 unmarked'));

    window.confirm = () => true;
    click('Delete this meeting');
    await vi.waitFor(async () => expect(await allMeetings()).toEqual([]));
    await vi.waitFor(() => expect(row('Cruz, Ana').textContent).toContain('0 pts'));
  });

  test('a meeting deleted here does not come back with the next file unless asked', async () => {
    const sent = { classId: 'a.xlsx', term: 'prelim' as const, date: '2026-11-30', marks: { 'cruz, ana': 'P' as const } };
    await saveMeeting(sent);
    await deleteMeeting(sent);
    const input = el.querySelector<HTMLInputElement>('input[name="attendance-file"]')!;
    const file = new File([JSON.stringify({ app: 'omr-attendance', version: 1, rosters: [], bonuses: [], meetings: [sent] })], 'a.txt');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(el.textContent).toContain('you deleted'));
    expect(await allMeetings()).toEqual([]);
    click('Bring them back');
    await vi.waitFor(async () => expect(await allMeetings()).toEqual([sent]));
    await deleteMeeting(sent);
  });

  test('a screen left open overnight moves to the new day', async () => {
    const date = () => el.querySelector<HTMLInputElement>('input[name="date"]')!.value;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2030, 0, 2, 7, 30));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(date()).toBe('2030-01-02'));
    vi.useRealTimers();
  });

  test('merges a phone file into the class the teacher picks, and refuses other files', async () => {
    const open = (file: File) => {
      const input = el.querySelector<HTMLInputElement>('input[name="attendance-file"]')!;
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new Event('change'));
    };
    const phone = {
      app: 'omr-attendance',
      version: 1,
      rosters: [],
      bonuses: [],
      meetings: [{ classId: 'phone.xlsx', term: 'prelim', date: '2026-12-02', marks: { 'cruz, ana': 'P', 'ghost, gil': 'L' } }],
    };

    open(new File([JSON.stringify(phone)], 'attendance.txt'));
    await vi.waitFor(() => expect(el.querySelector('select[name="into"]')).not.toBeNull());
    const into = el.querySelector<HTMLSelectElement>('select[name="into"]')!;
    expect([...into.options].map((o) => o.textContent)).toEqual(['a.xlsx', 'Add as phone.xlsx']);
    into.value = 'a.xlsx';
    click('Merge');
    await vi.waitFor(async () => expect((await allMeetings()).map((m) => m.classId)).toEqual(['a.xlsx']));
    await vi.waitFor(() => expect(el.textContent).toContain('ghost, gil'));

    const before = await allMeetings();
    open(new File(['junk'], 'x.txt'));
    await vi.waitFor(() => expect(el.textContent).toContain('not an attendance file'));
    expect(await allMeetings()).toEqual(before);
  });
});
