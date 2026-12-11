// The class list: the names in column B of every sheet. Rows never move, because grades carry between terms by row.
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { FIRST_STUDENT_ROW, TARGET_COLS, TERMS, editCell, forceRecalc, normalizeName, sheetPath, textOf } from './classRecord';

export type ClassRow = { row: number; name: string; scores: string[]; free: boolean };
export type Change = { row: number; from: string; to: string }; // from '' adds, to '' removes

const OFFSET: Record<string, number> = { prelim: 0, midterm: 0, semi: 0, final: 0, gradesheets: 6 };

export const cleanName = (line: string) =>
  line
    .replace(/\p{Cc}/gu, ' ')
    .trim()
    .replace(/^\d+(?:[.)]\s*|\s+|$)/, '')
    .replace(/\s+/g, ' ')
    .trim();

/** A formula that works from other cells, not a sum typed by hand such as =40+5. */
const refers = (cell: ExcelJS.Cell) => !!cell.formula && /[A-Z]\$?\d/i.test(cell.formula);

async function load(buf: ArrayBuffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const sheets = new Map(wb.worksheets.map((s) => [s.name.toLowerCase(), s]));
  const missing = TERMS.find((t) => !sheets.has(t));
  if (missing) throw new Error(`This workbook has no "${missing}" sheet`);
  const names = Object.keys(OFFSET).filter((n) => sheets.has(n));

  // The student rows are the numbered ones.
  const lastNumbered = (ws: ExcelJS.Worksheet) => {
    for (let row = ws.rowCount; row >= FIRST_STUDENT_ROW; row--) {
      const v: any = ws.getCell(`A${row}`).value;
      if (typeof (v?.result ?? v) === 'number') return row;
    }
    return 0;
  };
  const last = Math.min(...TERMS.map((t) => lastNumbered(sheets.get(t)!)));

  // A column mostly made of formulas is computed. A lone formula elsewhere is one student's score.
  const computed = new Set(
    TERMS.flatMap((t) =>
      TARGET_COLS.filter((c) => {
        let n = 0;
        for (let row = FIRST_STUDENT_ROW; row <= last; row++) if (refers(sheets.get(t)!.getCell(`${c}${row}`))) n++;
        return n > (last - FIRST_STUDENT_ROW + 1) / 2;
      }).map((c) => `${t} ${c}`),
    ),
  );
  const scored = (term: string, col: string, row: number) => {
    const cell = sheets.get(term)!.getCell(`${col}${row}`);
    return refers(cell) ? !computed.has(`${term} ${col}`) : !!cell.formula || (cell.value != null && cell.value !== '');
  };

  const cellOf = (sheet: string, row: number) => sheets.get(sheet)!.getCell(`B${row + OFFSET[sheet]}`);
  const rows: ClassRow[] = [];
  const problems: string[] = [];
  for (let row = FIRST_STUDENT_ROW; row <= last; row++) {
    const name = textOf(cellOf('prelim', row).value).trim();
    const scores = TERMS.flatMap((t) => TARGET_COLS.filter((c) => scored(t, c, row)).map((c) => `${t} ${c}`));
    let named = false;
    for (const sheet of names) {
      const cell = cellOf(sheet, row);
      const text = textOf(cell.value).trim();
      if (!text) continue;
      named = true;
      if (sheet !== 'prelim' && !cell.formula && normalizeName(text) !== normalizeName(name))
        problems.push(`No. ${row - FIRST_STUDENT_ROW + 1}: ${sheet} has “${text}”, prelim has “${name}”`);
    }
    rows.push({ row, name, scores, free: !named && !scores.length });
  }
  return { sheets, names, cellOf, scored, rows, problems };
}

export async function readClassList(buf: ArrayBuffer): Promise<{ rows: ClassRow[]; problems: string[] }> {
  const { rows, problems } = await load(buf);
  return { rows, problems };
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function writeClassList(buf: ArrayBuffer, changes: Change[]): Promise<Uint8Array> {
  const { sheets, names, cellOf, scored, rows, problems } = await load(buf);
  if (problems.length) throw new Error(`The sheets disagree about who is on a row: ${problems.join('; ')}`);

  const after = new Map(rows.map((r) => [r.row, r.name]));
  const edits = changes.map((c) => ({ ...c, to: cleanName(c.to) }));
  for (const { row, from, to } of edits) {
    const now = rows.find((r) => r.row === row);
    if (!now) throw new Error(`Row ${row} is not a student row`);
    if (now.name !== from) throw new Error(`Row ${row} has changed since the list was read`);
    if (!from && !now.free) throw new Error(`Row ${row} is already in use`);
    after.set(row, to);
  }
  for (const { row, to } of edits)
    if (to && [...after].some(([other, name]) => other !== row && normalizeName(name) === normalizeName(to)))
      throw new Error(`Two students would have the same name: ${to}`);

  const linked = (sheet: string, row: number) =>
    sheet !== 'prelim' && cellOf(sheet, row).formula.replace(/[$'=]/g, '').toLowerCase() === `prelim!b${row}`;
  const wrong = edits.flatMap(({ row }) =>
    names.filter((s) => cellOf(s, row).formula && !linked(s, row)).map((s) => `${s}!B${row + OFFSET[s]}`),
  );
  if (wrong.length) throw new Error(`These name cells hold a formula for another row, so fix them in Excel first: ${wrong.join(', ')}`);

  // Emptying such a formula would overwrite it; leaving it would hand its score to the next student on the row.
  const formulas = edits
    .filter((e) => !e.to)
    .flatMap(({ row }) =>
      TERMS.flatMap((t) =>
        TARGET_COLS.filter((c) => scored(t, c, row) && refers(sheets.get(t)!.getCell(`${c}${row}`))).map((c) => `${t}!${c}${row}`),
      ),
    );
  if (formulas.length) throw new Error(`These scores are formulas, so clear them in Excel before removing: ${formulas.join(', ')}`);

  const zip = await JSZip.loadAsync(buf);
  let droppedFormula = false;
  for (const sheet of names) {
    const path = await sheetPath(zip, sheet);
    let xml = await zip.file(path)!.async('string');
    const term = TERMS.find((t) => t === sheet);
    for (const { row, to } of edits) {
      xml = editCell(xml, 'B', row + OFFSET[sheet], (inner) => {
        const formula = /<f(?=[ />])[^>]*?(?:\/>|>[\s\S]*?<\/f>)/.exec(inner)?.[0];
        if (formula) return to ? { t: 'str', body: `${formula}<v>${escape(to)}</v>` } : { body: `${formula}<v>0</v>` };
        return to ? { t: 'inlineStr', body: `<is><t>${escape(to)}</t></is>` } : { body: '' };
      });
      if (to || !term) continue;
      for (const col of TARGET_COLS) {
        if (!scored(term, col, row)) continue;
        xml = editCell(xml, col, row, (inner) => {
          if (/<f\s[^>]*\bref=/.test(inner)) throw new Error(`${term}!${col}${row} holds a formula other cells share`);
          droppedFormula ||= inner.includes('<f');
          return { body: '' };
        });
      }
    }
    zip.file(path, xml);
  }

  // Excel calls the file damaged if its calculation list names a cell that no longer has a formula; it rebuilds the list.
  if (droppedFormula && zip.file('xl/calcChain.xml')) {
    zip.remove('xl/calcChain.xml');
    for (const [path, entry] of [
      ['xl/_rels/workbook.xml.rels', /<Relationship\s[^>]*calcChain[^>]*\/>/],
      ['[Content_Types].xml', /<Override\s[^>]*calcChain[^>]*\/>/],
    ] as const)
      zip.file(path, (await zip.file(path)!.async('string')).replace(entry, ''));
  }

  await forceRecalc(zip);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
