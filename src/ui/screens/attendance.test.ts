// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { allMeetings, deleteMeeting, saveMeeting, saveRoster } from '../../store/records';
import { mountApp } from '../app';
import { state } from '../state';
import { pickRecord } from '../workbook';
import { fakeFile } from '../testFiles';
import { attendanceScreen } from './attendance';

// fakeFile handles hold functions, which IndexedDB cannot store.
const failRedraw = vi.hoisted(() => ({ next: false }));
vi.mock('../../store/records', async (original) => {
  const real = await original<typeof import('../../store/records')>();
  return {
    ...real,
    allRosters: async () => {
      if (!failRedraw.next) return real.allRosters();
      failRedraw.next = false;
      throw new Error('boom');
    },
  };
});
vi.mock('../../store/files', () => ({ rememberFiles: async () => {}, forgetFile: async () => {}, rememberedFiles: async () => [] }));

/** A template copy, with one student in the prelim sheet (B8) unless the name is empty. */
const record = async (name: string, student: string) => {
  const zip = await JSZip.loadAsync(new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx')));
  if (student) {
    const xml = (await zip.file('xl/worksheets/sheet2.xml')!.async('string')).replace(
      /<c r="B8"([^>]*?)\/>/,
      `<c r="B8"$1 t="inlineStr"><is><t>${student}</t></is></c>`,
    );
    zip.file('xl/worksheets/sheet2.xml', xml);
  }
  return fakeFile(name, await zip.generateAsync({ type: 'uint8array' }));
};

const el = document.createElement('section');
document.body.append(el);
const row = (n: string) => el.querySelector(`li[data-student="${n}"]`)!;
const tap = (n: string, t: string) => [...row(n).querySelectorAll('button')].find((b) => b.textContent === t)!.click();
const click = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === t)!.click();

describe('attendance screen', () => {
  beforeEach(() => void (state.workbooks = []));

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

  const openOnComputer = async (file: unknown) => {
    state.workbooks = [];
    window.showOpenFilePicker = async () => [file] as FileSystemFileHandle[];
    const screen = document.createElement('section');
    attendanceScreen(screen);
    await vi.waitFor(() => expect(screen.textContent).toContain('Open class records'));
    expect(screen.querySelector('input[name="class-list"]')).toBeNull();
    [...screen.querySelectorAll('button')].find((b) => b.textContent === 'Open class records')!.click();
    return screen;
  };

  test('on a computer, opening a class record in attendance also puts it on the class record list', async () => {
    const screen = await openOnComputer(await record('c.xlsx', 'Lim, Jo'));
    await vi.waitFor(() => expect(screen.querySelector('li[data-student="Lim, Jo"]')).not.toBeNull(), { timeout: 20_000 });
    expect(screen.textContent).toContain('Class list of c.xlsx is ready.');
    expect(state.workbooks.map((w) => w.name)).toEqual(['c.xlsx']);
    delete (window as Partial<Window>).showOpenFilePicker;
  });

  test('a class record with no names says so', async () => {
    const screen = await openOnComputer(await record('empty.xlsx', ''));
    await vi.waitFor(() => expect(screen.textContent).toContain('No student names found in column B of empty.xlsx.'), { timeout: 20_000 });
    delete (window as Partial<Window>).showOpenFilePicker;
  });

  const open = (name: string, roster: { row: number; name: string }[]) => {
    state.term = 'midterm';
    state.workbooks = [{ handle: {} as FileSystemFileHandle, name, term: 'midterm', roster }];
    window.showOpenFilePicker = async () => [];
    const screen = document.createElement('section');
    attendanceScreen(screen);
    return screen;
  };

  test("with a record open it lists that record's students for the bar's term", async () => {
    const screen = open('BSIT 1-A.xlsx', [{ row: 8, name: 'Cruz, Ana' }]);
    await vi.waitFor(() => expect(screen.querySelector('[data-student="Cruz, Ana"]')).not.toBeNull());
    expect(screen.querySelector('select[name="class"], select[name="term"], input[name="class-list"]')).toBeNull();
    expect(screen.querySelector('input[name="date"]')).not.toBeNull();
    expect(screen.textContent).not.toContain('Open class records');
    screen.querySelector<HTMLButtonElement>('[aria-label="Present: Cruz, Ana"]')!.click();
    await vi.waitFor(async () =>
      expect(await allMeetings()).toContainEqual(expect.objectContaining({ classId: 'BSIT 1-A.xlsx', term: 'midterm', marks: { 'cruz, ana': 'P' } })),
    );
    delete (window as Partial<Window>).showOpenFilePicker;
  });

  test('a record with no names on the term never shows another class', async () => {
    await saveRoster({ classId: 'other.xlsx', term: 'midterm', names: ['Reyes, Ben'] });
    const screen = open('blank.xlsx', []);
    await vi.waitFor(() => expect(screen.textContent).toContain('No names on the “midterm” sheet of this class.'));
    expect(screen.querySelector('li[data-student]')).toBeNull();
    delete (window as Partial<Window>).showOpenFilePicker;
  });

  test('the ready message survives the remount that opening causes', async () => {
    state.term = 'prelim';
    const file = await record('app.xlsx', 'Lim, Jo');
    window.showOpenFilePicker = async () => [file] as unknown as FileSystemFileHandle[];
    const root = document.createElement('div');
    document.body.append(root);
    location.hash = '#/attendance';
    await new Promise((done) => setTimeout(done, 20));
    mountApp(root);
    const screen = () => root.querySelector('[data-screen]')!;
    const button = () => [...screen().querySelectorAll('button')].find((b) => b.textContent === 'Open class records');
    await vi.waitFor(() => expect(button()).toBeDefined());
    button()!.click();
    await vi.waitFor(() => expect(screen().textContent).toContain('Class list of app.xlsx is ready.'), { timeout: 20_000 });
    root.remove();
    delete (window as Partial<Window>).showOpenFilePicker;
  });

  test('a redraw that fails does not cost the next tap', async () => {
    const screen = open('slip.xlsx', [{ row: 8, name: 'Cruz, Ana' }, { row: 9, name: 'Reyes, Ben' }]);
    const press = (n: string) => screen.querySelector<HTMLButtonElement>(`[aria-label="Present: ${n}"]`)!.click();
    await vi.waitFor(() => expect(screen.querySelector('li[data-student]')).not.toBeNull());
    failRedraw.next = true;
    press('Cruz, Ana');
    await vi.waitFor(() => expect(failRedraw.next).toBe(false));
    press('Reyes, Ben');
    await vi.waitFor(async () =>
      expect((await allMeetings()).find((m) => m.classId === 'slip.xlsx')?.marks).toEqual({ 'cruz, ana': 'P', 'reyes, ben': 'P' }),
    );
    delete (window as Partial<Window>).showOpenFilePicker;
  });

  test('a picked date survives a record switch but not leaving the screen', async () => {
    const book = (name: string) => ({ handle: {} as FileSystemFileHandle, name, term: 'prelim' as const, roster: [{ row: 8, name }] });
    state.term = 'prelim';
    state.workbooks = [book('one.xlsx'), book('two.xlsx')];
    state.current = 'one.xlsx';
    const root = document.createElement('div');
    document.body.append(root);
    location.hash = '#/attendance';
    await new Promise((done) => setTimeout(done, 20));
    mountApp(root);
    const date = () => root.querySelector<HTMLInputElement>('[data-screen] input[name="date"]');
    await vi.waitFor(() => expect(date()).not.toBeNull());
    const today = date()!.value;
    date()!.value = '2026-01-05';
    date()!.dispatchEvent(new Event('change'));
    await pickRecord('two.xlsx');
    await vi.waitFor(() => expect(root.querySelector('li[data-student="two.xlsx"]')).not.toBeNull());
    expect(date()!.value).toBe('2026-01-05');

    location.hash = '#/sheet';
    await new Promise((done) => setTimeout(done, 20));
    location.hash = '#/attendance';
    await vi.waitFor(() => expect(date()?.value).toBe(today));
    root.remove();
  });

  test('without the file API, attendance keeps the plain upload', async () => {
    delete (window as Partial<Window>).showOpenFilePicker;
    const screen = document.createElement('section');
    attendanceScreen(screen);
    await vi.waitFor(() => expect(screen.querySelector('input[name="class-list"]')).not.toBeNull());
    expect(screen.textContent).not.toContain('Open class records');
  });
});
