// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { beforeEach, expect, test, vi } from 'vitest';
import { deleteKey, listKeys, saveKey } from '../store/mapping';
import { allRosters } from '../store/records';
import { restoreWorkbooks, state } from './state';
import { fakeFile } from './testFiles';
import { examPicker, workbookPicker } from './workbook';

const saved = new Map<string, unknown>();
let storageFails = false;
vi.mock('../store/files', () => ({
  rememberFiles: async (hs: { name: string }[]) => {
    if (storageFails) throw new Error('no storage');
    hs.forEach((x) => saved.set(x.name, x));
  },
  forgetFile: async (n: string) => void saved.delete(n),
  rememberedFiles: async () => [...saved.values()],
}));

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
  saved.clear();
  storageFails = false;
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

const pick = (...files: unknown[]) => {
  window.showOpenFilePicker = async () => files as FileSystemFileHandle[];
  click('Open class records');
};
const loaded = (n: number) =>
  vi.waitFor(() => expect(state.workbooks.filter((w) => w.roster.length).length).toBe(n), { timeout: 20_000 });
const names = () => state.workbooks.map((w) => w.name);

test('opening adds to the list and a reopened file replaces its entry', async () => {
  pick(await record('a.xlsx', 'Santos, Maria'), await record('b.xlsx', 'Cruz, Ana'));
  await loaded(2);
  pick(await record('a.xlsx', 'Lim, Jo'));
  await vi.waitFor(() => expect(state.workbooks[0].roster.map((r) => r.name)).toContain('Lim, Jo'), { timeout: 20_000 });
  expect(names()).toEqual(['a.xlsx', 'b.xlsx']);
});

test('opening remembers the files and saves their names for attendance', async () => {
  pick(await record('a.xlsx', 'Santos, Maria'));
  await loaded(1);
  expect(saved.has('a.xlsx')).toBe(true);
  expect((await allRosters()).some((r) => r.classId === 'a.xlsx' && r.names.includes('Santos, Maria'))).toBe(true);
});

test('remove forgets the file', async () => {
  pick(await record('a.xlsx', 'Santos, Maria'), await record('b.xlsx', 'Cruz, Ana'));
  await vi.waitFor(() => expect(removes()).toHaveLength(2), { timeout: 20_000 });
  removes()[0].click();
  await vi.waitFor(() => expect(state.workbooks).toHaveLength(1));
  expect([...saved.keys()]).toEqual(['b.xlsx']);
});

test('files still open when storage is unavailable', async () => {
  storageFails = true;
  pick(await record('a.xlsx', 'Santos, Maria'));
  await loaded(1);
});

const restored = async (name: string, permission: () => Promise<string>) => {
  const file = Object.assign(await record(name, 'Santos, Maria'), { requestPermission: permission });
  saved.set(name, file);
  return file;
};
const restore = async () => {
  await restoreWorkbooks();
  render();
  expect(el.textContent).toContain('Reconnect class records');
  expect(state.workbooks.every((w) => !w.roster.length)).toBe(true);
};

test('restored records ask to reconnect, then read', async () => {
  await restored('a.xlsx', async () => 'granted');
  await restore();
  click('Reconnect class records');
  await loaded(1);
  await vi.waitFor(() => expect(el.textContent).not.toContain('Reconnect class records'));
});

test('declining permission keeps the record and says so', async () => {
  await restored('a.xlsx', async () => 'denied');
  await restore();
  click('Reconnect class records');
  await vi.waitFor(() => expect(el.textContent).toContain('a.xlsx: permission was not given'));
  expect(state.workbooks).toHaveLength(1);
});

test('a prompt the browser will not show asks for another click and the rest still connect', async () => {
  await restored('a.xlsx', async () => { throw new DOMException('no activation', 'SecurityError'); });
  await restored('b.xlsx', async () => 'granted');
  await restore();
  click('Reconnect class records');
  await vi.waitFor(() => expect(el.textContent).toContain('a.xlsx: click the button again'), { timeout: 20_000 });
  expect(state.workbooks.find((w) => w.name === 'b.xlsx')!.roster.length).toBeGreaterThan(0);
});

test('a moved file warns after reconnect', async () => {
  const a = await restored('a.xlsx', async () => 'granted');
  a.getFile = async () => { throw new DOMException('gone', 'NotFoundError'); };
  await restore();
  click('Reconnect class records');
  await vi.waitFor(() => expect(el.textContent).toContain('a.xlsx: gone'));
});
