// @vitest-environment jsdom
// A record remembered from last time is listed but not yet readable: screens must not act on it.
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { beforeEach, expect, test, vi } from 'vitest';
import { recordIndex, state, type Workbook } from '../state';
import { fakeFile } from '../testFiles';
import { bonusScreen } from './bonus';
import { classListScreen } from './classList';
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
  window.showOpenFilePicker = async () => [];
  state.workbooks = [book('a.xlsx', true)];
  state.quiz = { id: 'Q', key: ['A'] };
  state.sheets = [{ label: 'Sheet 1', result: { error: 'unreadable' } as never, resolved: new Set() }];
});

test.each([
  ['Review', reviewScreen],
  ['Class record', writeScreen],
  ['Class list', classListScreen],
  ['Attendance bonus', bonusScreen],
])('%s offers Reconnect without reading the file', async (_, screen) => {
  const el = document.createElement('section');
  screen(el);
  await vi.waitFor(() => expect(el.textContent).toContain('Reconnect class records'));
  await new Promise((done) => setTimeout(done, 50));
  expect(getFile).not.toHaveBeenCalled();
});

test('Review still offers a roster upload while the only records are unconnected', () => {
  const el = document.createElement('section');
  reviewScreen(el);
  expect(el.querySelector('input[type="file"]')).not.toBeNull();
});

test('screens act on a connected record, never an unconnected one', () => {
  state.workbooks = [book('a.xlsx', true), book('b.xlsx')];
  expect(recordIndex(undefined)).toBe(1);
  expect(recordIndex('a.xlsx')).toBe(1);
  expect(recordIndex('b.xlsx')).toBe(1);
});

test('Class list stays on its record, edits kept, when an earlier one reconnects', async () => {
  const bytes = new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx'));
  const connected = (name: string): Workbook => ({ ...book(name), handle: fakeFile(name, bytes) as unknown as FileSystemFileHandle });
  state.workbooks = [book('a.xlsx', true), connected('b.xlsx')];
  const el = document.createElement('section');
  classListScreen(el);
  await vi.waitFor(() => expect(el.querySelector('textarea')).not.toBeNull(), { timeout: 20_000 });
  el.querySelector('textarea')!.value = 'Cruz, Ana';
  const click = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === t)!.click();
  click('Add to list');
  const typed = () => [...el.querySelectorAll<HTMLInputElement>('tbody input')].map((i) => i.value);
  expect(typed()).toEqual(['Cruz, Ana']);

  state.workbooks[0] = { ...connected('a.xlsx') }; // what Reconnect leaves behind
  const term = el.querySelector('select')!;
  term.dispatchEvent(new Event('change')); // any picker action redraws the screen
  await new Promise((done) => setTimeout(done, 1000));
  expect(typed()).toEqual(['Cruz, Ana']);
});
