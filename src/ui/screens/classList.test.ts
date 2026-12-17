// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { expect, test, vi } from 'vitest';
import { readRoster } from '../../excel/classRecord';
import { allMeetings, allRosters, saveMeeting, saveRoster } from '../../store/records';
import { state, type Workbook } from '../state';
import { fakeFile } from '../testFiles';
import { classListScreen } from './classList';

const buf = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;

vi.mock('../../excel/classRecord', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../excel/classRecord')>();
  return { ...real, readRoster: vi.fn(real.readRoster) };
});

test('adds, fixes and removes students, with a backup and a tick before removing', async () => {
  const zip = await JSZip.loadAsync(new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx')));
  let xml = await zip.file('xl/worksheets/sheet2.xml')!.async('string');
  const cells = { B8: 'Santos, Maria', B9: 'Reyes, Jose' };
  for (const [ref, name] of Object.entries(cells))
    xml = xml.replace(new RegExp(`<c r="${ref}"([^>]*?)/>`), `<c r="${ref}"$1 t="inlineStr"><is><t>${name}</t></is></c>`);
  xml = xml.replace(/<c r="C9"([^>]*?)\/>/, '<c r="C9"$1><v>7</v></c>');
  zip.file('xl/worksheets/sheet2.xml', xml);
  const original = await zip.generateAsync({ type: 'uint8array' });

  const record = fakeFile('record.xlsx', original), backup = fakeFile('backup.xlsx', new Uint8Array());
  window.showSaveFilePicker = async () => backup as unknown as FileSystemFileHandle;
  window.showOpenFilePicker = async () => [record as unknown as FileSystemFileHandle];
  state.workbooks = [
    {
      handle: record as unknown as FileSystemFileHandle,
      name: 'record.xlsx',
      term: 'prelim',
      roster: await readRoster(buf(original), 'prelim'),
    },
  ];
  await saveRoster({ classId: 'record.xlsx', term: 'prelim', names: ['Santos, Maria', 'Reyes, Jose'] });
  await saveMeeting({ classId: 'record.xlsx', term: 'prelim', date: '2026-12-01', marks: { 'santos, maria': 'P' } });

  const el = document.createElement('section');
  document.body.replaceChildren(el);
  classListScreen(el);
  const inputs = () => [...el.querySelectorAll<HTMLInputElement>('tbody input')];
  const save = () => el.querySelector<HTMLButtonElement>('button.primary')!;
  const click = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === text)!.click();
  await vi.waitFor(() => expect(inputs()).toHaveLength(2), { timeout: 20_000 });
  expect(save().disabled).toBe(true); // nothing changed yet

  el.querySelector('textarea')!.value = '3. Cruz,\tAna\n\n';
  click('Add to list');
  expect(inputs().map((i) => i.value)).toEqual(['Santos, Maria', 'Reyes, Jose', 'Cruz, Ana']);

  const type = (i: number, value: string) => {
    inputs()[i].value = value;
    inputs()[i].dispatchEvent(new Event('change'));
  };
  type(0, 'reyes,  jose'); // another student's name
  expect(save().disabled).toBe(true);
  expect(el.textContent).toContain('Same name twice');
  type(0, 'Santos, Mary');
  expect(save().disabled).toBe(false);

  el.querySelectorAll<HTMLButtonElement>('tbody button')[1].click(); // remove Reyes
  expect(save().disabled).toBe(true);
  expect(el.textContent).toContain('Removing Reyes, Jose empties their scores (prelim C)');
  el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
  expect(save().disabled).toBe(false);

  save().click();
  await vi.waitFor(() => expect(el.textContent).toContain('Saved the class list'), { timeout: 20_000 });
  expect(backup.content).toEqual(original);
  const names = ['Santos, Mary', 'Cruz, Ana'];
  expect((await readRoster(buf(record.content), 'midterm')).map((r) => r.name)).toEqual(names);
  expect(state.workbooks[0].roster.map((r) => r.name)).toEqual(names);
  expect((await allRosters())[0].names).toEqual(names);
  expect((await allMeetings())[0].marks).toEqual({ 'santos, mary': 'P' });
});

test('edits the current record', async () => {
  const makeRec = async (name: string, student: string) => {
    const zip = await JSZip.loadAsync(new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx')));
    const sheet = (await zip.file('xl/worksheets/sheet2.xml')!.async('string')).replace(
      /<c r="B8"([^>]*?)\/>/,
      `<c r="B8"$1 t="inlineStr"><is><t>${student}</t></is></c>`,
    );
    zip.file('xl/worksheets/sheet2.xml', sheet);
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const handle = fakeFile(name, bytes);
    return { handle: handle as unknown as FileSystemFileHandle, name, term: 'prelim' as const, roster: await readRoster(buf(bytes), 'prelim') };
  };
  state.workbooks = [await makeRec('a.xlsx', 'Alice, Ann'), await makeRec('b.xlsx', 'Bravo, Ben')];

  state.current = 'b.xlsx';

  const el = document.createElement('section');
  classListScreen(el);
  const inputs = () => [...el.querySelectorAll<HTMLInputElement>('tbody input')].map((i) => i.value);
  await vi.waitFor(() => expect(inputs()).toEqual(['Bravo, Ben']), { timeout: 20_000 });
  state.current = '';
});

test('a term switch while the saved file is reread keeps the new term names', async () => {
  const zip = await JSZip.loadAsync(new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx')));
  const sheet = (await zip.file('xl/worksheets/sheet2.xml')!.async('string')).replace(
    /<c r="B8"([^>]*?)\/>/,
    '<c r="B8"$1 t="inlineStr"><is><t>Santos, Maria</t></is></c>',
  );
  zip.file('xl/worksheets/sheet2.xml', sheet);
  const record = fakeFile('c.xlsx', await zip.generateAsync({ type: 'uint8array' }));
  window.showSaveFilePicker = async () => fakeFile('backup.xlsx', new Uint8Array()) as unknown as FileSystemFileHandle;
  const wb: Workbook = { handle: record as unknown as FileSystemFileHandle, name: 'c.xlsx', term: 'prelim', roster: [] };
  state.workbooks = [wb];

  const el = document.createElement('section');
  classListScreen(el);
  await vi.waitFor(() => expect(el.querySelector('tbody input')).not.toBeNull(), { timeout: 20_000 });
  const input = el.querySelector<HTMLInputElement>('tbody input')!;
  input.value = 'Santos, Mary';
  input.dispatchEvent(new Event('change'));

  const midterm: Workbook['roster'] = [];
  const real = vi.mocked(readRoster).getMockImplementation()!;
  vi.mocked(readRoster).mockImplementationOnce(async (b, term) => {
    const read = await real(b, term);
    Object.assign(wb, { term: 'midterm', roster: midterm }); // the term bar finishes while this read is out
    return read;
  });
  el.querySelector<HTMLButtonElement>('button.primary')!.click();
  await vi.waitFor(() => expect(el.textContent).toContain('Saved the class list'), { timeout: 20_000 });
  expect(wb.roster).toBe(midterm);
});
