// @vitest-environment jsdom
// A record remembered from last time is listed but not yet readable: screens must not act on it.
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { beforeEach, expect, test, vi } from 'vitest';
import { mountApp } from '../app';
import { state, type Workbook } from '../state';
import { fakeFile } from '../testFiles';
import { reconnect } from '../workbook';
import { bonusScreen } from './bonus';
import { classListScreen } from './classList';
import { examScreen } from './exam';
import { reviewScreen } from './review';
import { writeScreen } from './write';

const getFile = vi.fn(async (): Promise<File> => {
  throw new DOMException('no permission', 'NotAllowedError');
});
const book = (name: string, restored?: boolean): Workbook => ({
  handle: { name, getFile } as unknown as FileSystemFileHandle,
  name,
  term: 'prelim',
  roster: [],
  restored,
});

beforeEach(() => {
  getFile.mockClear();
  state.workbooks = [book('a.xlsx', true)];
  state.current = 'a.xlsx';
  state.quiz = { id: 'Q', key: ['A'] };
  state.sheets = [{ label: 'Sheet 1', result: { error: 'unreadable' } as never, resolved: new Set() }];
});

test.each([
  ['Class record', writeScreen],
  ['Class list', classListScreen],
  ['Attendance bonus', bonusScreen],
  ['Online exam', examScreen],
])('%s points to the bar without reading the file', async (heading, screen) => {
  const el = document.createElement('section');
  screen(el);
  await vi.waitFor(() => expect(el.textContent).toContain('Open a class record in the bar at the top.'));
  expect(el.querySelector('h1')!.textContent).toBe(heading);
  expect(el.querySelector('input, select, button')).toBeNull();
  expect(getFile).not.toHaveBeenCalled();
});

test('Review still offers a roster upload while the only records are unconnected', async () => {
  const el = document.createElement('section');
  reviewScreen(el);
  expect(el.querySelector('input[name="class-list"]')).not.toBeNull();
  await new Promise((done) => setTimeout(done, 50));
  expect(getFile).not.toHaveBeenCalled();
});

test('Class list stays on its record, edits kept, when an earlier one reconnects', async () => {
  const bytes = new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx'));
  const connected = (name: string): Workbook => {
    const handle = Object.assign(fakeFile(name, bytes), { requestPermission: async () => 'granted' });
    return { ...book(name), handle: handle as unknown as FileSystemFileHandle };
  };
  state.workbooks = [{ ...connected('a.xlsx'), restored: true }, connected('b.xlsx')];
  state.current = 'b.xlsx';
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  location.hash = '#/classlist';
  await new Promise((done) => setTimeout(done, 20));
  mountApp(root);
  const el = () => root.querySelector('[data-screen]')!;
  await vi.waitFor(() => expect(el().querySelector('textarea')).not.toBeNull(), { timeout: 20_000 });
  el().querySelector('textarea')!.value = 'Cruz, Ana';
  [...el().querySelectorAll('button')].find((b) => b.textContent === 'Add to list')!.click();
  const typed = () => [...el().querySelectorAll<HTMLInputElement>('tbody input')].map((i) => i.value);
  expect(typed()).toEqual(['Cruz, Ana']);

  await reconnect();
  expect(state.workbooks[0].restored).toBeUndefined();
  expect(typed()).toEqual(['Cruz, Ana']);
});
