// @vitest-environment jsdom
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { expect, it } from 'vitest';
import { readKeyFile, readKeyText } from './keyImport';

const buf = (b: Uint8Array) => b.slice().buffer as ArrayBuffer;

it('reads a Word list and table', async () => {
  const p = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const body = p('1. a') + p('2) B') + `<w:tbl><w:tr><w:tc>${p('3')}</w:tc><w:tc>${p('C')}</w:tc></w:tr></w:tbl>`;
  const zip = new JSZip().file('word/document.xml', `<w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`);
  expect(await readKeyFile('k.docx', buf(await zip.generateAsync({ type: 'uint8array' })))).toEqual({ key: ['A', 'B', 'C'] });
});

it('reads Excel with numbers, or a bare letter column', async () => {
  const xlsx = async (rows: unknown[][]) => {
    const b = new ExcelJS.Workbook();
    const ws = b.addWorksheet('s');
    rows.forEach((r) => ws.addRow(r));
    return buf(new Uint8Array(await b.xlsx.writeBuffer()));
  };
  expect(await readKeyFile('k.xlsx', await xlsx([['No', 'Answer'], [1, 'D'], [2, 'a']]))).toEqual({ key: ['D', 'A'] });
  expect(await readKeyFile('k.xlsx', await xlsx([['B'], ['c']]))).toEqual({ key: ['B', 'C'] });
  expect(await readKeyFile('k.xlsx', await xlsx([[1, 'A'], [3, 'B']]))).toEqual({ error: 'No answer found for item 2.' });
});

it('rejects other files and empty ones', async () => {
  expect(await readKeyFile('k.pdf', new ArrayBuffer(0))).toHaveProperty('error');
});

it('reads a typed key as lines, commas or a run of letters', () => {
  expect(readKeyText('1. a, 2) B\n3 C')).toEqual({ key: ['A', 'B', 'C'] });
  expect(readKeyText('abcd')).toEqual({ key: ['A', 'B', 'C', 'D'] });
  expect(readKeyText('hello')).toHaveProperty('error');
});
