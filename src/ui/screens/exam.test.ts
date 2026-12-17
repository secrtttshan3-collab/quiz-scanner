// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { expect, test, vi } from 'vitest';
import { readRoster } from '../../excel/classRecord';
import { state } from '../state';
import { fakeFile } from '../testFiles';
import { examScreen } from './exam';

const NAMES = ['Santos, Maria', 'Reyes, Jose', 'Cruz, Ana'];

test('previews online scores, leaves doubtful ones unticked, writes the rest with a backup', async () => {
  const zip = await JSZip.loadAsync(new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx')));
  let xml = await zip.file('xl/worksheets/sheet2.xml')!.async('string');
  NAMES.forEach((n, i) => (xml = xml.replace(new RegExp(`<c r="B${8 + i}"([^>]*?)/>`), `<c r="B${8 + i}"$1 t="inlineStr"><is><t>${n}</t></is></c>`)));
  zip.file('xl/worksheets/sheet2.xml', xml);
  const original = await zip.generateAsync({ type: 'uint8array' });

  const results = new ExcelJS.Workbook();
  results.addWorksheet('Exams').addRows([['id', 'title'], ['e1', 'Formative']]);
  const row = (name: string, score: number, locked = 0, section = 'BSN 1A') => ['e1', name, section, 1, score, 20, locked];
  results.addWorksheet('Results').addRows([
    ['examId', 'name', 'section', 'submitted', 'score', 'total', 'locked'],
    row('SANTOS, MARIA', 13),
    row('REYES, JOSE', 9, 1), // locked
    row('CRUZ, ANA', 10),
    row('CRUZ, ANA', 12), // second submission
    row('NOBODY, KNOWN', 5),
    row('SANTOS, MARIA', 13, 0, 'BSN 1B'), // other section
  ]);
  const exported = new Uint8Array((await results.xlsx.writeBuffer()) as ArrayBuffer);

  const record = fakeFile('record.xlsx', original), backup = fakeFile('backup.xlsx', new Uint8Array());
  window.showSaveFilePicker = async () => backup as unknown as FileSystemFileHandle;
  window.showOpenFilePicker = async () => [record as unknown as FileSystemFileHandle];
  state.workbooks = [
    {
      handle: record as unknown as FileSystemFileHandle,
      name: 'record.xlsx',
      term: 'prelim',
      roster: await readRoster(original.slice().buffer as ArrayBuffer, 'prelim'),
    },
  ];

  const el = document.createElement('section');
  document.body.replaceChildren(el);
  examScreen(el);
  const file = el.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(file, 'files', { value: [{ arrayBuffer: async () => exported.slice().buffer }] });
  file.dispatchEvent(new Event('change'));

  const button = () => el.querySelector<HTMLButtonElement>('button.primary')!;
  const ticks = () => [...el.querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]')];
  await vi.waitFor(() => expect(button()).not.toBeNull(), { timeout: 20_000 });
  expect(ticks().map((t) => t.checked)).toEqual([false, false, false, false, true]); // rows are sorted by name
  expect(ticks()[2].disabled).toBe(true); // no student chosen

  // Ticking both of one student's submissions blocks writing.
  ticks()[0].click();
  await vi.waitFor(() => expect(ticks()[0].checked).toBe(true), { timeout: 20_000 });
  ticks()[1].click();
  await vi.waitFor(() => expect(el.textContent).toContain('Two ticked scores for'), { timeout: 20_000 });
  expect(button().disabled).toBe(true);
  ticks()[0].click();
  await vi.waitFor(() => expect(button().disabled).toBe(false), { timeout: 20_000 });

  state.workbooks[0].term = 'midterm'; // the bar is switching terms: the screen still shows prelim figures
  button().click();
  await vi.waitFor(() => expect(el.textContent).toContain('Wrote 2 scores'), { timeout: 20_000 });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(record.content.slice().buffer as ArrayBuffer);
  const ws = wb.getWorksheet('prelim')!;
  expect(['C7', 'C8', 'C9', 'C10'].map((a) => ws.getCell(a).value)).toEqual([20, 13, null, 12]);
  expect(Buffer.from(backup.content).equals(Buffer.from(original))).toBe(true);
}, 60_000);
