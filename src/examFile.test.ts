import ExcelJS from 'exceljs';
import { expect, test } from 'vitest';
import { readExamFile } from './examFile';

async function book(sheets: Record<string, unknown[][]>): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  for (const [name, rows] of Object.entries(sheets)) wb.addWorksheet(name).addRows(rows);
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer).slice().buffer;
}

test('reads submissions and the titles of exams that have any', async () => {
  const buf = await book({
    Exams: [['id', 'title'], ['e1', 'Formative'], ['e2', 'Nobody took this']],
    Results: [
      ['examId', 'name', 'section', 'submitted', 'score', 'total', 'locked'],
      ['e1', 'DELA CRUZ, JUAN', 'BSN 1A', '1700000000000', '15', '20', '0'],
      ['e1', 'CRUZ, ANA', 'BSN 1B', '', '', 20, 1],
    ],
  });
  expect(await readExamFile(buf)).toEqual({
    exams: [{ id: 'e1', title: 'Formative' }],
    attempts: [
      { examId: 'e1', name: 'DELA CRUZ, JUAN', section: 'BSN 1A', score: 15, total: 20, submitted: true, locked: false },
      { examId: 'e1', name: 'CRUZ, ANA', section: 'BSN 1B', score: null, total: 20, submitted: false, locked: true },
    ],
  });
});

test('refuses a file that is not the exam spreadsheet', async () => {
  await expect(readExamFile(await book({ prelim: [['x']] }))).rejects.toThrow(/Results/);
  await expect(readExamFile(await book({ Results: [['name']], Exams: [['id', 'title']] }))).rejects.toThrow(/examId/);
});
