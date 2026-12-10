// Runs against a copy of the real template (test/fixtures, git-ignored).
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { beforeAll, describe, expect, test } from 'vitest';
import { columnCells, columnInfo, readRoster, writeScores, type TargetCol } from './classRecord';

const NAMES = ['Dela Cruz, Juan', 'Santos, Maria', 'Reyes, Jose'];
let template: ArrayBuffer;

const toBuffer = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;

/** Types values into cells of the prelim sheet (xl/worksheets/sheet2.xml) the way a teacher would. */
async function patchPrelim(buf: ArrayBuffer, cells: Record<string, string>): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(buf);
  let xml = await zip.file('xl/worksheets/sheet2.xml')!.async('string');
  for (const [ref, body] of Object.entries(cells)) {
    const empty = new RegExp(`<c r="${ref}"([^>]*?)/>`);
    expect(xml).toMatch(empty);
    xml = xml.replace(empty, (_m, attrs) =>
      body.startsWith('=') ? `<c r="${ref}"${attrs}><f>${body.slice(1)}</f></c>` : `<c r="${ref}"${attrs} t="inlineStr"><is><t>${body}</t></is></c>`,
    );
  }
  zip.file('xl/worksheets/sheet2.xml', xml);
  return zip.generateAsync({ type: 'arraybuffer' });
}

async function open(bytes: ArrayBuffer | Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes instanceof Uint8Array ? toBuffer(bytes) : bytes);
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

const juan = { name: 'Dela Cruz, Juan', score: 45 };
const maria = { name: 'Santos, Maria', score: 38 };

beforeAll(async () => {
  const raw = new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx'));
  template = await patchPrelim(toBuffer(raw), { B8: NAMES[0], B9: NAMES[1], B10: NAMES[2] });
});

describe('readRoster', () => {
  test('reads the names in column B with their rows', async () => {
    const roster = await readRoster(template, 'prelim');
    expect(roster.slice(0, 3)).toEqual(NAMES.map((name, i) => ({ row: 8 + i, name })));
  });
});

describe('writeScores', () => {
  test('writes scores to the chosen column and sets its max', async () => {
    const { bytes, unmatched } = await writeScores(template, 'prelim', 'C', 50, [juan, maria]);
    const ws = (await open(bytes)).getWorksheet('prelim')!;
    expect(unmatched).toEqual([]);
    expect(['C7', 'C8', 'C9', 'C10'].map((a) => ws.getCell(a).value)).toEqual([50, 45, 38, null]);
  });

  test('never changes a formula anywhere in the workbook', async () => {
    const { bytes } = await writeScores(template, 'prelim', 'S', 50, [juan]);
    const before = await formulas(template);
    expect(Object.keys(before).length).toBeGreaterThan(5000);
    expect(await formulas(bytes)).toEqual(before);
  });

  test('leaves every other part of the file byte-for-byte alone', async () => {
    const { bytes } = await writeScores(template, 'prelim', 'C', 50, [juan]);
    const before = await JSZip.loadAsync(template), after = await JSZip.loadAsync(bytes);
    expect(Object.keys(after.files)).toEqual(Object.keys(before.files));
    for (const name of Object.keys(before.files)) {
      if (name === 'xl/worksheets/sheet2.xml' || name === 'xl/workbook.xml' || before.files[name].dir) continue;
      const [a, b] = await Promise.all([before.file(name)!.async('base64'), after.file(name)!.async('base64')]);
      expect(b === a, name).toBe(true);
    }
    // Excel must recalculate, or grades would show stale cached values.
    expect(await after.file('xl/workbook.xml')!.async('string')).toContain('fullCalcOnLoad="1"');
  });

  test('reports an unmatched name and writes nothing for it', async () => {
    const { bytes, unmatched } = await writeScores(template, 'prelim', 'C', 50, [juan, { name: 'Ghost, Student', score: 10 }]);
    expect(unmatched).toEqual(['Ghost, Student']);
    const ws = (await open(bytes)).getWorksheet('prelim')!;
    expect([ws.getCell('C8').value, ws.getCell('C9').value, ws.getCell('C10').value]).toEqual([45, null, null]);
  });

  test('matches names regardless of case and spacing', async () => {
    const { unmatched } = await writeScores(template, 'prelim', 'C', 50, [{ name: '  santos,   MARIA ', score: 1 }]);
    expect(unmatched).toEqual([]);
  });

  test('will not pick between two students with the same name', async () => {
    const twins = await patchPrelim(template, { B11: NAMES[0] });
    const { unmatched } = await writeScores(twins, 'prelim', 'C', 50, [juan]);
    expect(unmatched).toEqual([juan.name]);
  });

  test('a short quiz sets its own max and leaves the other columns alone', async () => {
    const first = (await writeScores(template, 'prelim', 'C', 50, [juan])).bytes;
    const { bytes } = await writeScores(toBuffer(first), 'prelim', 'D', 20, [{ ...juan, score: 18 }]);
    const ws = (await open(bytes)).getWorksheet('prelim')!;
    expect(['C7', 'C8', 'D7', 'D8', 'E7'].map((a) => ws.getCell(a).value)).toEqual([50, 45, 20, 18, null]);
  });

  test('writing again overwrites the same cells and adds no column', async () => {
    const first = (await writeScores(template, 'prelim', 'C', 50, [juan])).bytes;
    const { bytes } = await writeScores(toBuffer(first), 'prelim', 'C', 50, [{ ...juan, score: 49 }]);
    const ws = (await open(bytes)).getWorksheet('prelim')!;
    expect(ws.getCell('C8').value).toBe(49);
    expect(ws.columnCount).toBe((await open(template)).getWorksheet('prelim')!.columnCount);
    expect(await formulas(bytes)).toEqual(await formulas(template));
  });

  test('writes to midterm, semi and final sheets too', async () => {
    for (const term of ['midterm', 'semi', 'final'] as const) {
      const { bytes } = await writeScores(template, term, 'L', 25, []);
      expect((await open(bytes)).getWorksheet(term)!.getCell('L7').value).toBe(25);
    }
  });

  test('refuses a column that holds formulas', async () => {
    await expect(writeScores(template, 'prelim', 'H' as TargetCol, 50, [juan])).rejects.toThrow(/column/i);
  });

  test('refuses when a target cell holds a formula', async () => {
    const custom = await patchPrelim(template, { C8: '=1+1' });
    await expect(writeScores(custom, 'prelim', 'C', 50, [juan])).rejects.toThrow(/formula/i);
  });

  test('refuses impossible scores and two sheets for one student', async () => {
    await expect(writeScores(template, 'prelim', 'C', 20, [juan])).rejects.toThrow(/score/i);
    await expect(writeScores(template, 'prelim', 'C', 50, [juan, juan])).rejects.toThrow(/two/i);
  });
});

describe('columnCells', () => {
  test('reads a column, which can then be written without touching row 7', async () => {
    const noted = await patchPrelim(template, { C9: 'INC', C10: '=1+1' });
    const info = await columnCells(noted, 'prelim', 'C');
    expect(info.max).toBeNull();
    expect(info.cells.slice(0, 3).map((c) => c.value)).toEqual([null, 'INC', '=1+1']);
    const first = (await writeScores(template, 'prelim', 'C', 50, [juan])).bytes;
    const { bytes } = await writeScores(toBuffer(first), 'prelim', 'C', 99, [{ ...juan, score: 46 }], true);
    const ws = (await open(bytes)).getWorksheet('prelim')!;
    expect([ws.getCell('C7').value, ws.getCell('C8').value]).toEqual([50, 46]);
  });
});

describe('columnInfo', () => {
  test('tells what a column already holds, so it is not overwritten unknowingly', async () => {
    const empty = await columnInfo(template, 'prelim', 'C');
    expect(empty.max).toBeNull();
    expect(empty.entries.filter((n) => NAMES.includes(n))).toEqual([]);
    const first = (await writeScores(template, 'prelim', 'C', 50, [juan, maria])).bytes;
    const info = await columnInfo(toBuffer(first), 'prelim', 'C');
    expect(info.max).toBe(50);
    expect(info.entries.filter((n) => NAMES.includes(n))).toEqual([juan.name, maria.name]);
  });

  test('counts a note such as INC as something already there', async () => {
    const noted = await patchPrelim(template, { C9: 'INC' });
    expect((await columnInfo(noted, 'prelim', 'C')).entries).toContain(NAMES[1]);
  });
});
