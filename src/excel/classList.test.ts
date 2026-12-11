// Runs against a copy of the real template (test/fixtures, git-ignored).
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { beforeAll, expect, test } from 'vitest';
import { cleanName, readClassList, writeClassList } from './classList';
import { TERMS, readRoster } from './classRecord';

const SHEET = { prelim: 2, midterm: 3, semi: 4, final: 5, gradesheets: 6 };
const JUAN = 'Dela Cruz, Juan', MARIA = 'Santos, Maria';
let template: ArrayBuffer; // blank
let named: ArrayBuffer; // Juan on row 8, Maria on row 9

const buf = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;

/** Types values into empty cells of one sheet the way a teacher would. */
async function patch(source: ArrayBuffer, sheet: keyof typeof SHEET, cells: Record<string, string>): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(source);
  const path = `xl/worksheets/sheet${SHEET[sheet]}.xml`;
  let xml = await zip.file(path)!.async('string');
  for (const [ref, body] of Object.entries(cells)) {
    const empty = new RegExp(`<c r="${ref}"([^>]*?)/>`);
    expect(xml).toMatch(empty);
    xml = xml.replace(empty, (_m, attrs) =>
      body.startsWith('=') ? `<c r="${ref}"${attrs}><f>${body.slice(1)}</f></c>` : `<c r="${ref}"${attrs} t="inlineStr"><is><t>${body}</t></is></c>`,
    );
  }
  zip.file(path, xml);
  return zip.generateAsync({ type: 'arraybuffer' });
}

async function open(bytes: ArrayBuffer | Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes instanceof Uint8Array ? buf(bytes) : bytes);
  return wb;
}

async function formulas(bytes: ArrayBuffer | Uint8Array) {
  const out: Record<string, string> = {};
  for (const ws of (await open(bytes)).worksheets)
    ws.eachRow((row) =>
      row.eachCell((cell) => {
        const v: any = cell.value;
        if (v?.formula || v?.sharedFormula) out[`${ws.name}!${cell.address}`] = v.formula ?? `shared:${v.sharedFormula}`;
      }),
    );
  return out;
}

beforeAll(async () => {
  template = buf(new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx')));
  named = await patch(template, 'prelim', { B8: JUAN, B9: MARIA });
});

test('an added name reaches every sheet, and the formulas are unchanged', async () => {
  const name = 'Peña & <Co>, Ana';
  const bytes = await writeClassList(template, [{ row: 8, from: '', to: name }]);
  for (const term of TERMS) expect(await readRoster(buf(bytes), term)).toContainEqual({ row: 8, name });
  expect((await open(bytes)).getWorksheet('gradesheets')!.getCell('B14').value).toBe(name);
  expect(await formulas(bytes)).toEqual(await formulas(template));
  expect((await readClassList(buf(bytes))).rows[0]).toEqual({ row: 8, name, scores: [], free: false });
});

test('a linked name cell keeps its formula and reads the new name', async () => {
  const linked = await patch(named, 'midterm', { B8: '=prelim!$B$8' });
  const bytes = await writeClassList(linked, [{ row: 8, from: JUAN, to: 'Dela Cruz, John' }]);
  expect((await open(bytes)).getWorksheet('midterm')!.getCell('B8').formula).toBe('prelim!$B$8');
  expect(await readRoster(buf(bytes), 'midterm')).toContainEqual({ row: 8, name: 'Dela Cruz, John' });
  const gone = await writeClassList(buf(bytes), [{ row: 8, from: 'Dela Cruz, John', to: '' }]);
  expect((await readRoster(buf(gone), 'midterm')).map((r) => r.row)).not.toContain(8);
});

test('a formula pointing to another row blocks the save', async () => {
  await expect(writeClassList(template, [{ row: 64, from: '', to: 'Late, Student' }])).rejects.toThrow('semi!B64');
});

test('removing empties the name and typed scores', async () => {
  const scored = await patch(await patch(named, 'prelim', { C8: '9' }), 'midterm', { S8: '=40+5' });
  expect((await readClassList(scored)).rows[0].scores).toEqual(['prelim C', 'midterm S']);
  const bytes = await writeClassList(scored, [{ row: 8, from: JUAN, to: '' }]);
  const wb = await open(bytes);
  expect([wb.getWorksheet('prelim')!.getCell('B8').value, wb.getWorksheet('prelim')!.getCell('C8').value]).toEqual([null, null]);
  expect(wb.getWorksheet('midterm')!.getCell('S8').value).toBeNull();
  expect(wb.getWorksheet('prelim')!.getCell('H8').formula).toBe('SUM(C8:G8)');
  expect((await readClassList(buf(bytes))).rows[0].free).toBe(true);
});

test('sheets that disagree block the save', async () => {
  const bad = await patch(named, 'midterm', { B9: 'Somebody Else' });
  expect((await readClassList(bad)).problems).toEqual([`No. 2: midterm has “Somebody Else”, prelim has “${MARIA}”`]);
  await expect(writeClassList(bad, [{ row: 8, from: JUAN, to: 'X' }])).rejects.toThrow('disagree');
});

test('refuses a stale name, a used row, and a duplicate name', async () => {
  await expect(writeClassList(named, [{ row: 8, from: 'Old Name', to: 'X' }])).rejects.toThrow('changed since');
  await expect(writeClassList(named, [{ row: 9, from: '', to: 'X' }])).rejects.toThrow();
  await expect(writeClassList(named, [{ row: 10, from: '', to: ' santos,  MARIA ' }])).rejects.toThrow('same name');
  await expect(writeClassList(named, [{ row: 200, from: '', to: 'X' }])).rejects.toThrow('student row');
});

test('a row with a score is not free', async () => {
  const { rows } = await readClassList(await patch(template, 'final', { D10: '5' }));
  expect(rows.map((r) => r.row)).toEqual(Array.from({ length: 100 }, (_, i) => 8 + i));
  expect(rows[2]).toEqual({ row: 10, name: '', scores: ['final D'], free: false });
});

test('cleanName', () => {
  expect(cleanName(' 12.\tDela  Cruz,\tJuan ')).toBe('Dela Cruz, Juan');
  expect(cleanName('3) Reyes, Jose')).toBe('Reyes, Jose');
  expect(cleanName('7')).toBe('');
});

test('a one-off formula typed as a score blocks the removal instead of staying for the next student', async () => {
  const scored = await patch(named, 'midterm', { S8: '=$S$7-5' });
  expect((await readClassList(scored)).rows[0].scores).toEqual(['midterm S']);
  await expect(writeClassList(scored, [{ row: 8, from: JUAN, to: '' }])).rejects.toThrow('midterm!S8');
  await writeClassList(scored, [{ row: 8, from: JUAN, to: 'Dela Cruz, John' }]); // a rename is still fine
});

test('a column filled with formulas is not anybody\'s score', async () => {
  const cells = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`C${8 + i}`, `=D${8 + i}`]));
  const filled = await patch(named, 'final', cells);
  expect((await readClassList(filled)).rows[2]).toEqual({ row: 10, name: '', scores: [], free: true });
  await writeClassList(filled, [{ row: 8, from: JUAN, to: '' }]);
});
