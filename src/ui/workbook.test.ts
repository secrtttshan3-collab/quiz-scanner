// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { beforeEach, expect, test, vi } from 'vitest';
import { state } from './state';
import { fakeFile } from './testFiles';
import { workbookPicker } from './workbook';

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

beforeEach(() => {
  state.workbooks = [];
  window.showOpenFilePicker = async () => [] as unknown as FileSystemFileHandle[]; // a browser with the API; tests override per case
  el = document.createElement('section');
  document.body.replaceChildren(el);
  render();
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
