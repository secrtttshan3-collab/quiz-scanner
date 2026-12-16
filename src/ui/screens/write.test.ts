// @vitest-environment jsdom
// The whole write step against a copy of the real template, with a stand-in for the file picker.
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, test, vi } from 'vitest';
import { normalizeName, readRoster } from '../../excel/classRecord';
import { score, type Mark } from '../../scoring';
import { getMapping } from '../../store/mapping';
import { state, writePlan, type SessionSheet, type Workbook } from '../state';
import { fakeFile } from '../testFiles';
import { resultsFromState, writeScreen } from './write';

const key: Mark[] = ['A', 'B', 'C'];
const sheet = (label: string, student: string | undefined, answers: Mark[]): SessionSheet => ({
  label,
  student,
  result: { answers, grade: score(answers, key), image: { w: 1, h: 1, data: new Uint8Array(1) }, centers: [] },
  resolved: new Set(),
});

describe('write screen', () => {
  test('writes only once everything is settled, with a backup', async () => {
    const zip = await JSZip.loadAsync(new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx')));
    const xml = await zip.file('xl/worksheets/sheet2.xml')!.async('string');
    const named = xml.replace(/<c r="B8"([^>]*?)\/>/, '<c r="B8"$1 t="inlineStr"><is><t>Santos, Maria</t></is></c>');
    zip.file('xl/worksheets/sheet2.xml', named);
    const original = await zip.generateAsync({ type: 'uint8array' });

    const record = fakeFile('record.xlsx', original), backup = fakeFile('backup.xlsx', new Uint8Array());
    window.showSaveFilePicker = async () => backup as unknown as FileSystemFileHandle;
    window.showOpenFilePicker = async () => [record as unknown as FileSystemFileHandle];
    state.quiz = { id: 'Quiz 1', key };
    state.sheets = [sheet('one.jpg', 'Santos, Maria', ['A', 'B', 'blank']), sheet('two.jpg', undefined, ['A', 'B', 'C'])];
    state.workbooks = [
      {
        handle: record as unknown as FileSystemFileHandle,
        name: 'record.xlsx',
        term: 'prelim',
        roster: await readRoster(original.slice().buffer as ArrayBuffer, 'prelim'),
      },
    ];
    state.unsaved = true;

    const el = document.createElement('section');
    document.body.replaceChildren(el);
    const button = () => el.querySelector<HTMLButtonElement>('button.primary')!;
    const mount = async () => {
      el.replaceChildren();
      writeScreen(el);
      await vi.waitFor(() => expect(button()).not.toBeNull(), { timeout: 20_000 });
    };

    await mount();
    expect(button().disabled).toBe(true); // an unchecked blank item
    expect(el.textContent).toContain('two.jpg'); // unnamed sheet is called out

    state.sheets[0].resolved.add(2);
    await mount();
    expect(button().disabled).toBe(false);
    button().click();
    await vi.waitFor(() => expect(el.textContent).toContain('Wrote 1 score'), { timeout: 20_000 });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(record.content.slice().buffer as ArrayBuffer);
    const ws = wb.getWorksheet('prelim')!;
    expect([ws.getCell('C7').value, ws.getCell('C8').value]).toEqual([3, 2]);
    expect(Buffer.from(backup.content).equals(Buffer.from(original))).toBe(true);
    expect((await getMapping('record.xlsx', 'Quiz 1'))?.col).toBe('C');
    expect(state.unsaved).toBe(true); // one sheet is still unnamed

    // The column now has a score: writing again needs an explicit tick.
    await mount();
    expect(button().disabled).toBe(true);
    el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    expect(button().disabled).toBe(false);
  });
});

test('a sheet whose set is unknown is not written', () => {
  const s = sheet('one.jpg', 'Santos, Maria', ['A', 'B', 'C']);
  if ('answers' in s.result) s.result.set = null;
  expect(writePlan([s])).toMatchObject({ items: [], unresolved: ['Santos, Maria'] });
});

describe('write screen across several records', () => {
  const asBuf = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;
  const makeRecord = async (name: string, students: string[]) => {
    const zip = await JSZip.loadAsync(new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx')));
    let xml = await zip.file('xl/worksheets/sheet2.xml')!.async('string');
    students.forEach((s, i) => (xml = xml.replace(new RegExp(`<c r="B${8 + i}"([^>]*?)/>`), `<c r="B${8 + i}"$1 t="inlineStr"><is><t>${s}</t></is></c>`)));
    zip.file('xl/worksheets/sheet2.xml', xml);
    const original = await zip.generateAsync({ type: 'uint8array' });
    const handle = fakeFile(name, original);
    return { handle, original, wb: { handle: handle as unknown as FileSystemFileHandle, name, term: 'prelim' as const, roster: await readRoster(asBuf(original), 'prelim') } };
  };
  const cellOf = async (bytes: Uint8Array, ref: string) => {
    const w = new ExcelJS.Workbook();
    await w.xlsx.load(asBuf(bytes));
    return w.getWorksheet('prelim')!.getCell(ref).value;
  };
  const el = () => document.querySelector('section')!;
  const button = () => el().querySelector<HTMLButtonElement>('button.primary');
  const mount = async (expectButton = true) => {
    const section = document.createElement('section');
    document.body.replaceChildren(section);
    writeScreen(section);
    if (expectButton) await vi.waitFor(() => expect(button()).not.toBeNull(), { timeout: 20_000 });
    else await vi.waitFor(() => expect(section.querySelector('button')).not.toBeNull(), { timeout: 20_000 });
  };

  test('routes each student to their own record, backing up both', async () => {
    const a = await makeRecord('a.xlsx', ['Santos, Maria']);
    const b = await makeRecord('b.xlsx', ['Cruz, Ana']);
    const bkA = fakeFile('bkA.xlsx', new Uint8Array()), bkB = fakeFile('bkB.xlsx', new Uint8Array());
    const queue = [bkA, bkB];
    let i = 0;
    window.showSaveFilePicker = async () => queue[i++] as unknown as FileSystemFileHandle;
    state.quiz = { id: 'Quiz 1', key };
    state.sheets = [sheet('one.jpg', 'Santos, Maria', ['A', 'B', 'C']), sheet('two.jpg', 'Cruz, Ana', ['A', 'B', 'A'])];
    state.workbooks = [a.wb, b.wb];
    state.unsaved = true;

    await mount();
    expect(button()!.disabled).toBe(false);
    button()!.click();
    await vi.waitFor(() => expect(el().textContent).toContain('Wrote 1 score to a.xlsx'), { timeout: 20_000 });

    expect([await cellOf(a.handle.content, 'C7'), await cellOf(a.handle.content, 'C8')]).toEqual([3, 3]);
    expect([await cellOf(b.handle.content, 'C7'), await cellOf(b.handle.content, 'C8')]).toEqual([3, 2]);
    expect(Buffer.from(bkA.content).equals(Buffer.from(a.original))).toBe(true);
    expect(Buffer.from(bkB.content).equals(Buffer.from(b.original))).toBe(true);
    expect(el().textContent).toContain('b.xlsx');
  });

  test('a name on no open record is reported, not written', async () => {
    const a = await makeRecord('a.xlsx', ['Santos, Maria']);
    window.showSaveFilePicker = async () => fakeFile('bk.xlsx', new Uint8Array()) as unknown as FileSystemFileHandle;
    state.quiz = { id: 'Quiz 1', key };
    state.sheets = [sheet('one.jpg', 'Santos, Maria', ['A', 'B', 'C']), sheet('two.jpg', 'Reyes, Jose', ['A', 'B', 'C'])];
    state.workbooks = [a.wb];
    state.unsaved = true;

    await mount();
    button()!.click();
    await vi.waitFor(() => expect(el().textContent).toContain('Wrote 1 score to a.xlsx'), { timeout: 20_000 });
    expect(el().textContent).toContain('Reyes, Jose');
    expect(await cellOf(a.handle.content, 'C8')).toBe(3);
  });

  test('a name on two open records is refused as a collision', async () => {
    const a = await makeRecord('a.xlsx', ['Santos, Maria', 'Cruz, Ana']);
    const b = await makeRecord('b.xlsx', ['Santos, Maria']);
    window.showSaveFilePicker = async () => fakeFile('bk.xlsx', new Uint8Array()) as unknown as FileSystemFileHandle;
    state.quiz = { id: 'Quiz 1', key };
    state.sheets = [sheet('one.jpg', 'Santos, Maria', ['A', 'B', 'C']), sheet('two.jpg', 'Cruz, Ana', ['A', 'B', 'A'])];
    state.workbooks = [a.wb, b.wb];
    state.unsaved = true;

    await mount();
    button()!.click();
    await vi.waitFor(() => expect(el().textContent).toContain('Wrote 1 score to a.xlsx'), { timeout: 20_000 });
    expect(el().textContent).toContain('two open records');
    expect(el().textContent).toContain('Santos, Maria');
    expect(await cellOf(a.handle.content, 'C8')).toBeNull(); // Santos (row 8 in A) not written
    expect(await cellOf(a.handle.content, 'C9')).toBe(2); // Cruz (row 9 in A) written
    expect(await cellOf(b.handle.content, 'C8')).toBeNull();
  });

  test('one record failing does not stop the others', async () => {
    const a = await makeRecord('a.xlsx', ['Santos, Maria']);
    const b = await makeRecord('b.xlsx', ['Cruz, Ana']);
    let i = 0;
    window.showSaveFilePicker = async () => {
      if (i++ === 0) return fakeFile('bkA.xlsx', new Uint8Array()) as unknown as FileSystemFileHandle;
      throw new DOMException('', 'AbortError');
    };
    state.quiz = { id: 'Quiz 1', key };
    state.sheets = [sheet('one.jpg', 'Santos, Maria', ['A', 'B', 'C']), sheet('two.jpg', 'Cruz, Ana', ['A', 'B', 'A'])];
    state.workbooks = [a.wb, b.wb];
    state.unsaved = true;

    await mount();
    button()!.click();
    await vi.waitFor(() => expect(el().textContent).toContain('Wrote 1 score to a.xlsx'), { timeout: 20_000 });
    expect(await cellOf(a.handle.content, 'C8')).toBe(3);
    expect(el().textContent).toContain('b.xlsx');
    expect(await cellOf(b.handle.content, 'C8')).toBeNull();
  });

  test('marks written sheets and remembers their names, skipping the unmatched', async () => {
    const a = await makeRecord('a.xlsx', ['Santos, Maria']);
    window.showSaveFilePicker = async () => fakeFile('bk.xlsx', new Uint8Array()) as unknown as FileSystemFileHandle;
    state.quiz = { id: 'Quiz 1', key };
    state.scored = new Set();
    state.sheets = [sheet('one.jpg', 'Santos, Maria', ['A', 'B', 'C']), sheet('two.jpg', 'Reyes, Jose', ['A', 'B', 'C'])];
    state.workbooks = [a.wb];
    state.unsaved = true;

    await mount();
    button()!.click();
    await vi.waitFor(() => expect(el().textContent).toContain('Wrote 1 score to a.xlsx'), { timeout: 20_000 });

    expect(state.sheets[0].written).toBe(true);           // matched + written
    expect(state.sheets[1].written).not.toBe(true);       // Reyes is on no roster
    expect(state.scored.has(normalizeName('Santos, Maria'))).toBe(true);
    expect(state.scored.has(normalizeName('Reyes, Jose'))).toBe(false);
  });

  test('Done with this batch clears written sheets and keeps the rest', async () => {
    const a = await makeRecord('a.xlsx', ['Santos, Maria']);
    window.showSaveFilePicker = async () => fakeFile('bk.xlsx', new Uint8Array()) as unknown as FileSystemFileHandle;
    state.quiz = { id: 'Quiz 1', key };
    state.scored = new Set();
    state.sheets = [sheet('one.jpg', 'Santos, Maria', ['A', 'B', 'C']), sheet('two.jpg', 'Reyes, Jose', ['A', 'B', 'C'])];
    state.workbooks = [a.wb];
    state.unsaved = true;

    const done = () => [...el().querySelectorAll('button')].find((b) => b.textContent === 'Done with this batch');
    await mount();
    expect(done()).toBeUndefined();                       // nothing written yet
    button()!.click();
    await vi.waitFor(() => expect(el().textContent).toContain('Wrote 1 score to a.xlsx'), { timeout: 20_000 });
    await vi.waitFor(() => expect(done()).toBeTruthy());
    done()!.click();
    expect(state.sheets.map((s) => s.label)).toEqual(['two.jpg']); // only the unwritten sheet remains
  });

  test('with no record open the write button stays disabled', async () => {
    state.quiz = { id: 'Quiz 1', key };
    state.sheets = [sheet('one.jpg', 'Santos, Maria', ['A', 'B', 'C'])];
    state.workbooks = [];

    await mount(false);
    expect(button()).toBeNull(); // the picker is shown, not a write button
  });
});

test('resultsFromState: one record per open workbook, scores keyed by normalized name', () => {
  const a = { handle: {} as any, name: 'A.xlsx', term: 'prelim', roster: [{ row: 8, name: 'Juan' }] } as Workbook;
  const b = { handle: {} as any, name: 'B.xlsx', term: 'prelim', roster: [{ row: 8, name: 'Maria' }] } as Workbook;
  const byRecord = new Map([[a, [{ name: 'Juan', score: 7 }]]]);
  const recs = resultsFromState([a, b], byRecord, 10);
  expect(recs.map((r) => r.fileName)).toEqual(['A.xlsx', 'B.xlsx']);
  expect(recs[0].scores.get(normalizeName('Juan'))).toBe(7);
  expect(recs[0].max).toBe(10);
  expect(recs[1].scores.size).toBe(0); // no matched items -> every row blank
});

test('download button still renders when the record file cannot be read', async () => {
  state.quiz = { id: 'Quiz 1', key };
  state.sheets = [sheet('one.jpg', 'Santos, Maria', ['A', 'B', 'C'])];
  state.workbooks = [{
    handle: { getFile: async () => { throw new Error('locked'); } } as unknown as FileSystemFileHandle,
    name: 'record.xlsx',
    term: 'prelim',
    roster: [{ row: 8, name: 'Santos, Maria' }],
  }];

  const el = document.createElement('section');
  document.body.replaceChildren(el);
  writeScreen(el);
  await vi.waitFor(() => expect(el.textContent).toContain('Could not read the file'), { timeout: 20_000 });
  const labels = [...el.querySelectorAll('button')].map((b) => b.textContent);
  expect(labels).toContain('Download results (Excel)'); // the export never needed the record file
});

test('a failed results download shows a message instead of failing silently', async () => {
  state.quiz = { id: 'Quiz 1', key };
  state.sheets = [sheet('one.jpg', 'Santos, Maria', ['A', 'B', 'C'])];
  state.workbooks = [{
    handle: { getFile: async () => { throw new Error('locked'); } } as unknown as FileSystemFileHandle,
    name: 'record.xlsx',
    term: 'prelim',
    roster: [{ row: 8, name: 'Santos, Maria' }],
  }];
  const realCreate = URL.createObjectURL;
  URL.createObjectURL = () => { throw new Error('boom'); };
  try {
    const el = document.createElement('section');
    document.body.replaceChildren(el);
    writeScreen(el);
    const dl = () => [...el.querySelectorAll('button')].find((b) => b.textContent === 'Download results (Excel)');
    await vi.waitFor(() => expect(dl()).toBeTruthy(), { timeout: 20_000 });
    dl()!.click();
    await vi.waitFor(() => expect(el.textContent).toContain('Could not build the results file'), { timeout: 20_000 });
  } finally {
    URL.createObjectURL = realCreate;
  }
});
