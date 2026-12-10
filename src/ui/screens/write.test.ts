// @vitest-environment jsdom
// The whole write step against a copy of the real template, with a stand-in for the file picker.
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, test, vi } from 'vitest';
import { readRoster } from '../../excel/classRecord';
import { score, type Mark } from '../../scoring';
import { getMapping } from '../../store/mapping';
import { state, type SessionSheet } from '../state';
import { writeScreen } from './write';

const key: Mark[] = ['A', 'B', 'C'];
const sheet = (label: string, student: string | undefined, answers: Mark[]): SessionSheet => ({
  label,
  student,
  result: { answers, grade: score(answers, key), image: { w: 1, h: 1, data: new Uint8Array(1) } },
  resolved: new Set(),
});

function fakeFile(name: string, bytes: Uint8Array) {
  const file = {
    name,
    content: bytes,
    queryPermission: async () => 'granted',
    getFile: async () => ({ size: file.content.length, arrayBuffer: async () => file.content.slice().buffer }),
    createWritable: async () => {
      let pending = new Uint8Array();
      return {
        write: async (data: ArrayBuffer | Uint8Array) => void (pending = new Uint8Array(data as ArrayBuffer).slice()),
        close: async () => void (file.content = pending),
      };
    },
    isSameEntry: async (other: unknown) => other === file,
  };
  return file;
}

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
    state.workbook = {
      handle: record as unknown as FileSystemFileHandle,
      name: 'record.xlsx',
      term: 'prelim',
      roster: await readRoster(original.slice().buffer as ArrayBuffer, 'prelim'),
    };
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
