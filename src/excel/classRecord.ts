// Reading uses ExcelJS. Writing edits only the target cells inside the .xlsx, because saving through
// ExcelJS rewrites the whole file and drops parts of it (printer settings, drawing detail, styles).
import ExcelJS from 'exceljs';
import JSZip from 'jszip';

export type Term = 'prelim' | 'midterm' | 'semi' | 'final';
export type TargetCol = 'C' | 'D' | 'E' | 'F' | 'G' | 'L' | 'M' | 'N' | 'S';
export type WriteItem = { name: string; score: number };

export const TERMS: Term[] = ['prelim', 'midterm', 'semi', 'final'];
export const TARGET_COLS: TargetCol[] = ['C', 'D', 'E', 'F', 'G', 'L', 'M', 'N', 'S'];

const MAX_ROW = 7;
export const FIRST_STUDENT_ROW = 8;

export const normalizeName = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

async function openSheet(buf: ArrayBuffer, term: Term) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets.find((s) => s.name.toLowerCase() === term);
  if (!ws) throw new Error(`This workbook has no "${term}" sheet`);
  return ws;
}

export function textOf(value: any): string {
  if (typeof value === 'string') return value;
  if (value?.richText) return value.richText.map((r: { text: string }) => r.text).join('');
  return typeof value?.result === 'string' ? value.result : ''; // names carried over by formula
}

function rosterOf(ws: ExcelJS.Worksheet): { row: number; name: string }[] {
  const out: { row: number; name: string }[] = [];
  for (let row = FIRST_STUDENT_ROW; row <= ws.rowCount; row++) {
    const name = textOf(ws.getCell(`B${row}`).value).trim();
    if (name) out.push({ row, name });
  }
  return out;
}

export async function readRoster(buf: ArrayBuffer, term: Term): Promise<{ row: number; name: string }[]> {
  return rosterOf(await openSheet(buf, term));
}

/** The column's maximum, and which students already have something in it (a score, or a note like "INC"). */
export async function columnInfo(buf: ArrayBuffer, term: Term, col: TargetCol): Promise<{ max: number | null; entries: string[] }> {
  const ws = await openSheet(buf, term);
  const max = ws.getCell(`${col}${MAX_ROW}`).value;
  const entries = rosterOf(ws)
    .filter(({ row }) => ![null, ''].includes(ws.getCell(`${col}${row}`).value as string | null))
    .map(({ name }) => name);
  return { max: typeof max === 'number' ? max : null, entries };
}

export type CellValue = number | string | null; // a formula cell reads as '=' + its formula

function cellValue(value: any): CellValue {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return value;
  if (value.formula || value.sharedFormula) return `=${value.formula ?? value.sharedFormula}`;
  return textOf(value) || String(value);
}

/** One score column as it is now: its maximum and every student's cell. */
export async function columnCells(
  buf: ArrayBuffer,
  term: Term,
  col: TargetCol,
): Promise<{ max: number | null; cells: { name: string; value: CellValue }[] }> {
  const ws = await openSheet(buf, term);
  const top: any = ws.getCell(`${col}${MAX_ROW}`).value;
  const max = typeof top === 'number' ? top : typeof top?.result === 'number' ? top.result : null;
  return { max, cells: rosterOf(ws).map(({ row, name }) => ({ name, value: cellValue(ws.getCell(`${col}${row}`).value) })) };
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

export async function sheetPath(zip: JSZip, term: string): Promise<string> {
  const workbook = await zip.file('xl/workbook.xml')!.async('string');
  const rels = await zip.file('xl/_rels/workbook.xml.rels')!.async('string');
  const sheet = workbook.match(/<sheet\s[^>]*>/g)?.find((t) => attr(t, 'name')?.toLowerCase() === term);
  const rel = sheet && rels.match(/<Relationship\s[^>]*>/g)?.find((t) => attr(t, 'Id') === attr(sheet, 'r:id'));
  const target = rel && attr(rel, 'Target');
  if (!target) throw new Error(`Could not find the "${term}" sheet inside the file`);
  return target.startsWith('/') ? target.slice(1) : `xl/${target}`;
}

/** Rewrites one cell, keeping its style. `edit` gets what is inside the cell now. */
export function editCell(xml: string, col: string, row: number, edit: (inner: string) => { t?: string; body: string }): string {
  const ref = `${col}${row}`;
  const splice = (at: number, length: number, text: string) => xml.slice(0, at) + text + xml.slice(at + length);
  const build = (attrs: string, inner: string) => {
    const { t, body } = edit(inner);
    return `<c r="${ref}"${attrs}${t ? ` t="${t}"` : ''}>${body}</c>`;
  };

  const cell = new RegExp(`<c r="${ref}"(?=[ />])([^>]*?)(?:/>|>([\\s\\S]*?)</c>)`).exec(xml);
  if (cell) return splice(cell.index, cell[0].length, build(cell[1].replace(/\s+t="[^"]*"/, ''), cell[2] ?? ''));

  // The cell was never formatted: insert it into its row, in column order.
  const found = new RegExp(`<row r="${row}"(?=[ />])([^>]*?)(?:/>|>([\\s\\S]*?)</row>)`).exec(xml);
  if (!found) throw new Error(`Row ${row} is missing from the sheet`);
  const body = found[2] ?? '';
  const after = [...body.matchAll(/<c r="([A-Z]+)\d+"/g)].find((m) => m[1].length > 1 || m[1] > col);
  const at = after ? after.index : body.length;
  const filled = `${body.slice(0, at)}${build('', '')}${body.slice(at)}`;
  return splice(found.index, found[0].length, `<row r="${row}"${found[1]}>${filled}</row>`);
}

/** Puts a number into one cell. Never replaces a formula. */
const setCell = (xml: string, col: TargetCol, row: number, value: number) =>
  editCell(xml, col, row, (inner) => {
    if (inner.includes('<f')) throw new Error(`${col}${row} holds a formula, so nothing was written`);
    return { body: `<v>${value}</v>` };
  });

/** Excel keeps old results cached beside each formula; make it recalculate on open. */
export async function forceRecalc(zip: JSZip): Promise<void> {
  const workbook = await zip.file('xl/workbook.xml')!.async('string');
  if (workbook.includes('fullCalcOnLoad=')) return;
  zip.file(
    'xl/workbook.xml',
    workbook.includes('<calcPr')
      ? workbook.replace('<calcPr', '<calcPr fullCalcOnLoad="1"')
      : workbook.replace(/(<\/definedNames>|<\/sheets>(?![\s\S]*<\/definedNames>))/, '$1<calcPr fullCalcOnLoad="1"/>'),
  );
}

export async function writeScores(
  buf: ArrayBuffer,
  term: Term,
  col: TargetCol,
  max: number,
  items: WriteItem[],
  keepMax = false, // true when only scores change and row 7 must stay as it is
): Promise<{ bytes: Uint8Array; unmatched: string[] }> {
  if (!TARGET_COLS.includes(col)) throw new Error(`Column ${col} is not a score column`);
  if (!Number.isInteger(max) || max < 1) throw new Error('The maximum score must be a whole number above zero');
  const bad = items.find((i) => !Number.isInteger(i.score) || i.score < 0 || i.score > max);
  if (bad) throw new Error(`Impossible score ${bad.score} for ${bad.name} (maximum ${max})`);

  const rows = new Map<string, number[]>();
  for (const { row, name } of rosterOf(await openSheet(buf, term))) {
    const key = normalizeName(name);
    rows.set(key, [...(rows.get(key) ?? []), row]);
  }

  const zip = await JSZip.loadAsync(buf);
  const path = await sheetPath(zip, term);
  let xml = await zip.file(path)!.async('string');
  if (!keepMax) xml = setCell(xml, col, MAX_ROW, max);

  const unmatched: string[] = [];
  const used = new Set<number>();
  for (const { name, score } of items) {
    const match = rows.get(normalizeName(name));
    if (match?.length !== 1) {
      unmatched.push(name); // absent, or two students share the name: never guess a row
      continue;
    }
    if (used.has(match[0])) throw new Error(`Two scores were given for ${name}`);
    used.add(match[0]);
    xml = setCell(xml, col, match[0], score);
  }
  zip.file(path, xml);

  await forceRecalc(zip);

  return { bytes: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), unmatched };
}
