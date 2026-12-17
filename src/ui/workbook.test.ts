// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { beforeEach, expect, test, vi } from 'vitest';
import { deleteKey, listKeys, saveKey } from '../store/mapping';
import { allRosters } from '../store/records';
import { state } from './state';
import { fakeFile, recordFile as record } from './testFiles';
import { examPicker, onRecordsChange, recordBar, restoreRecords } from './workbook';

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
vi.mock('../store/openRecords', () => ({ remember: async () => {}, recall: async () => undefined }));

const template = () => new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx'));

/** A template copy whose "prelim" sheet is renamed, so reading its prelim roster throws. */
const noPrelim = async (name: string) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(template().slice().buffer as ArrayBuffer);
  wb.getWorksheet('prelim')!.name = 'prelim-x';
  return fakeFile(name, new Uint8Array(await wb.xlsx.writeBuffer()));
};

let el: HTMLElement;
const render = () => el.replaceChildren(recordBar()); // the bar redraws itself from then on
const click = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === text)!.click();
const removes = () => [...el.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent === 'Remove');
const dropdown = (label: string) => el.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
const choose = (label: string, value: string) => {
  dropdown(label).value = value;
  dropdown(label).dispatchEvent(new Event('change'));
};

beforeEach(async () => {
  state.workbooks = [];
  state.current = '';
  state.term = 'prelim';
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

const pick = (...files: unknown[]) => {
  window.showOpenFilePicker = async () => files as FileSystemFileHandle[];
  click('Open class records');
};
const loaded = (n: number) =>
  vi.waitFor(() => expect(state.workbooks.filter((w) => w.roster.length).length).toBe(n), { timeout: 20_000 });
const shows = (text: string) => vi.waitFor(() => expect(el.textContent).toContain(text), { timeout: 20_000 });
const options = () => [...dropdown('Record').options].map((o) => o.value);
const two = async () => {
  pick(await record('a.xlsx', 'Santos, Maria'), await record('b.xlsx', 'Cruz, Ana'));
  await vi.waitFor(() => expect(removes()).toHaveLength(2), { timeout: 20_000 });
};

test('with nothing open it offers Open class records', () => {
  expect([...el.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Open class records']);
  expect(el.querySelector('select, details')).toBeNull();
});

test('opening records shows them in the Record dropdown with the first selected', async () => {
  await two();
  expect(options()).toEqual(['a.xlsx', 'b.xlsx']);
  expect(dropdown('Record').value).toBe('a.xlsx');
  expect(dropdown('Term').value).toBe('prelim');
  expect(el.querySelector('summary')!.textContent).toBe('Records (2)');
});

test('choosing another record in the dropdown makes it current', async () => {
  await two();
  dropdown('Record').focus();
  choose('Record', 'b.xlsx');
  await vi.waitFor(() => expect(state.current).toBe('b.xlsx'));
  await vi.waitFor(() => expect(document.activeElement).toBe(dropdown('Record'))); // the redraw keeps a keyboard user's place
  expect(dropdown('Record').value).toBe('b.xlsx');
});

test('changing the Term dropdown rereads the rosters', async () => {
  await two();
  choose('Term', 'midterm');
  await shows('a.xlsx: no student names in the “midterm” sheet yet.');
  expect(state.workbooks.every((w) => w.term === 'midterm' && !w.roster.length)).toBe(true);
});

test('Remove in the Records list drops that record', async () => {
  await two();
  el.querySelector('details')!.open = true;
  removes()[0].click();
  await vi.waitFor(() => expect(options()).toEqual(['b.xlsx']));
  expect([...saved.keys()]).toEqual(['b.xlsx']);
  expect(el.querySelector('details')!.open).toBe(true); // ready for the next Remove
});

test('a refused duplicate name shows its warning', async () => {
  pick(await record('a.xlsx', 'Santos, Maria'));
  await loaded(1);
  pick(await record('a.xlsx', 'Lim, Jo'));
  await shows('a.xlsx is already in Records. If it is the same class, Remove it there first, then open this file. If it is another class, rename one of the files.');
  expect(el.querySelector('[role="alert"]')!.textContent).toBe('a.xlsx is already in Records. If it is the same class, Remove it there first, then open this file. If it is another class, rename one of the files.');
  expect(el.querySelectorAll('[role="alert"]')).toHaveLength(1);
});

test('a file missing the chosen term reports only that file', async () => {
  pick(await noPrelim('bad.xlsx'), await record('good.xlsx', 'Santos, Maria'));
  await shows('bad.xlsx:');
  expect(el.querySelectorAll('p.warn')).toHaveLength(1);
  expect(el.querySelector('[role="alert"]')).toBeNull(); // warnings stay quiet
  expect(state.workbooks.find((w) => w.name === 'good.xlsx')!.roster.length).toBeGreaterThan(0);
});

test('without file access it says Chrome or Edge', () => {
  delete (window as Partial<Window>).showOpenFilePicker;
  render();
  expect(el.textContent).toBe('Opening class records needs Chrome or Edge on a computer.');
});

const restored = async (name: string, permission: () => Promise<string>) => {
  const file = Object.assign(await record(name, 'Santos, Maria'), { queryPermission: async () => 'prompt', requestPermission: permission });
  saved.set(name, file);
  return file;
};
const restore = async () => {
  await restoreRecords();
  expect(el.textContent).toContain('from last time');
  expect(state.workbooks.every((w) => !w.roster.length)).toBe(true);
};

test('waiting records show the count and Reconnect', async () => {
  await restored('a.xlsx', async () => 'granted');
  await restored('b.xlsx', async () => 'granted');
  await restore();
  expect(el.textContent).toContain('2 class records from last time');
  expect(dropdown('Record')).toBeNull();
  expect(removes()).toHaveLength(2);
  expect(el.textContent).toContain('a.xlsx: click “Reconnect” to use it.');
  click('Reconnect');
  await loaded(2);
  await vi.waitFor(() => expect(el.textContent).not.toContain('from last time'));
  expect(options()).toEqual(['a.xlsx', 'b.xlsx']);
});

test('declining permission keeps the record and says so', async () => {
  await restored('a.xlsx', async () => 'denied');
  await restore();
  click('Reconnect');
  await shows('a.xlsx: permission was not given');
  expect(el.textContent).toContain('1 class record from last time');
});

test('a prompt the browser will not show asks for another click and the rest still connect', async () => {
  await restored('a.xlsx', async () => { throw new DOMException('no activation', 'SecurityError'); });
  await restored('b.xlsx', async () => 'granted');
  await restore();
  click('Reconnect');
  await shows('a.xlsx: click the button again');
  expect(state.workbooks.find((w) => w.name === 'b.xlsx')!.roster.length).toBeGreaterThan(0);
});

test('a moved file warns after reconnect', async () => {
  const a = await restored('a.xlsx', async () => 'granted');
  a.getFile = async () => { throw new DOMException('gone', 'NotFoundError'); };
  await restore();
  click('Reconnect');
  await shows('a.xlsx: gone');
});

test('picking the current file again counts as a change, so screens reread it', async () => {
  const a = await record('a.xlsx', 'Santos, Maria');
  pick(a);
  await loaded(1);
  const heard = vi.fn();
  const off = onRecordsChange(heard);
  pick(a);
  await vi.waitFor(() => expect(heard).toHaveBeenCalledWith(true), { timeout: 20_000 });
  off();
});
