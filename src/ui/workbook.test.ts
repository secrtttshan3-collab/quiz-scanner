// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { beforeEach, expect, test, vi } from 'vitest';
import { deleteKey, listKeys, saveKey } from '../store/mapping';
import { state } from './state';
import { fakeFile } from './testFiles';
import { examPicker, workbookPicker } from './workbook';

const template = () => new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx'));

/** A template copy with one student in the prelim sheet (sheet2 B8), so its roster is non-empty. */
const record = async (name: string, student: string) => {
  const zip = await JSZip.loadAsync(template());
  const xml = (await zip.file('xl/worksheets/sheet2.xml')!.async('string')).replace(
    /<c r="B8"([^>]*?)\/>/,
    `<c r="B8"$1 t="inlineStr"><is><t>${student}</t></is></c>`,
  );
  zip.file('xl/worksheets/sheet2.xml', xml);
  return fakeFile(name, await zip.generateAsync({ type: 'uint8array' }));
};

/** A template copy whose "prelim" sheet is renamed, so reading its prelim roster throws. */
const noPrelim = async (name: string) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(template().slice().buffer as ArrayBuffer);
  wb.getWorksheet('prelim')!.name = 'prelim-x';
  return fakeFile(name, new Uint8Array(await wb.xlsx.writeBuffer()));
};

let el: HTMLElement;
const render = () => el.replaceChildren(workbookPicker(render));
const click = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === text)!.click();
const removes = () => [...el.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent === 'Remove');

beforeEach(async () => {
  state.workbooks = [];
  state.quiz = null;
  state.sheets = [];
  for (const { id } of await listKeys()) await deleteKey(id); // saved keys persist in the shared fake-indexeddb otherwise
  window.showOpenFilePicker = async () => [] as unknown as FileSystemFileHandle[]; // a browser with the API; tests override per case
  el = document.createElement('section');
  document.body.replaceChildren(el);
  render();
});

test('lists saved exams with the current one selected', async () => {
  await saveKey('A', ['A']); await saveKey('B', ['C', 'D']);
  state.quiz = { id: 'B', key: ['C', 'D'] };
  el.replaceChildren(examPicker(() => {}));
  const select = el.querySelector<HTMLSelectElement>('select[aria-label="Exam"]')!;
  await vi.waitFor(() => expect(select.options.length).toBe(2));
  expect([...select.options].map((o) => o.value)).toEqual(['A', 'B']);
  expect(select.value).toBe('B');
});
test('choosing another exam switches the current one and calls onChange', async () => {
  await saveKey('A', ['A']); await saveKey('B', ['C', 'D']);
  state.quiz = { id: 'B', key: ['C', 'D'] }; state.sheets = [];
  const spy = vi.fn();
  el.replaceChildren(examPicker(spy));
  const select = el.querySelector<HTMLSelectElement>('select[aria-label="Exam"]')!;
  await vi.waitFor(() => expect(select.options.length).toBe(2));
  select.value = 'A'; select.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(state.quiz!.id).toBe('A'));
  expect(spy).toHaveBeenCalled();
});
test('renders a disabled empty state when no exams are saved', async () => {
  state.quiz = null;
  el.replaceChildren(examPicker(() => {}));
  const select = el.querySelector<HTMLSelectElement>('select[aria-label="Exam"]')!;
  await vi.waitFor(() => expect(select.options.length).toBe(1));
  expect(select.options[0].disabled).toBe(true);
});

test('opens several records and reads each roster', async () => {
  const a = await record('a.xlsx', 'Santos, Maria'), b = await record('b.xlsx', 'Cruz, Ana');
  window.showOpenFilePicker = async () => [a, b] as unknown as FileSystemFileHandle[];

  click('Open class records');
  await vi.waitFor(() => expect(state.workbooks.every((w) => w.roster.length > 0) && state.workbooks.length === 2).toBe(true), { timeout: 20_000 });
  expect(state.workbooks.map((w) => w.name)).toEqual(['a.xlsx', 'b.xlsx']);
});

test('remove drops one record from the set', async () => {
  const a = await record('a.xlsx', 'Santos, Maria'), b = await record('b.xlsx', 'Cruz, Ana');
  window.showOpenFilePicker = async () => [a, b] as unknown as FileSystemFileHandle[];

  click('Open class records');
  await vi.waitFor(() => expect(removes()).toHaveLength(2), { timeout: 20_000 });
  removes()[0].click();
  await vi.waitFor(() => expect(state.workbooks).toHaveLength(1), { timeout: 20_000 });
  expect(state.workbooks.map((w) => w.name)).toEqual(['b.xlsx']);
});

test('a file missing the chosen term reports only that file', async () => {
  const bad = await noPrelim('bad.xlsx'), good = await record('good.xlsx', 'Santos, Maria');
  window.showOpenFilePicker = async () => [bad, good] as unknown as FileSystemFileHandle[];

  click('Open class records');
  await vi.waitFor(() => expect(el.textContent).toContain('bad.xlsx'), { timeout: 20_000 });
  expect(state.workbooks.find((w) => w.name === 'good.xlsx')!.roster.length).toBeGreaterThan(0);
});
