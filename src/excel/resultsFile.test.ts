import ExcelJS from 'exceljs';
import { expect, test } from 'vitest';
import { normalizeName } from './classRecord';
import { buildResultsFile, resultsFileName } from './resultsFile';

const open = async (bytes: Uint8Array) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.slice().buffer as ArrayBuffer);
  return wb;
};

test('one sheet per record: header, roster order, No. = row - 7, Out of = max', async () => {
  const ws = (await open(await buildResultsFile([{
    fileName: 'Grade 7 - Rizal.xlsx',
    roster: [{ row: 8, name: 'Dela Cruz, Juan' }, { row: 9, name: 'Santos, Maria' }],
    scores: new Map([[normalizeName('Dela Cruz, Juan'), 18]]),
    max: 20,
  }]))).getWorksheet('Grade 7 - Rizal')!;
  expect((ws.getRow(1).values as unknown[]).slice(1)).toEqual(['No.', 'Name', 'Score', 'Out of']);
  expect((ws.getRow(2).values as unknown[]).slice(1)).toEqual([1, 'Dela Cruz, Juan', 18, 20]);
  expect(ws.getRow(3).getCell(3).value).toBeNull();   // no scanned sheet -> blank score
  expect(ws.getRow(3).getCell(4).value).toBe(20);     // still listed, Out of present
});

test('matches names differing only by case and spacing', async () => {
  const ws = (await open(await buildResultsFile([{
    fileName: 'c.xlsx',
    roster: [{ row: 8, name: 'Dela Cruz,  JUAN' }],
    scores: new Map([[normalizeName('Dela Cruz, Juan'), 10]]),
    max: 10,
  }]))).getWorksheet('c')!;
  expect(ws.getRow(2).getCell(3).value).toBe(10);
});

test('sheet names: strip .xlsx, remove [ ] : * ? / \\, truncate to 31, make unique', async () => {
  const names = (await open(await buildResultsFile([
    { fileName: 'A*very:long[name]that/goes\\well beyond the excel limit.xlsx', roster: [], scores: new Map(), max: 5 },
    { fileName: 'dup.xlsx', roster: [], scores: new Map(), max: 5 },
    { fileName: 'dup.xlsx', roster: [], scores: new Map(), max: 5 },
  ]))).worksheets.map((w) => w.name);
  expect(names[0].length).toBeLessThanOrEqual(31);
  expect(names[0]).not.toMatch(/[[\]:*?/\\]/);
  expect(names[1]).toBe('dup');
  expect(names[2]).not.toBe('dup');
});

test('resultsFileName strips characters a file name cannot hold', () => {
  expect(resultsFileName('Unit 1/2: Quiz')).toBe('Unit 12 Quiz results.xlsx');
});
