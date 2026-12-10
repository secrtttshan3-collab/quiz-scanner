// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, test, vi } from 'vitest';
import { allMeetings, saveRoster } from '../../store/records';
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
});
