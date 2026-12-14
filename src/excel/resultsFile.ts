// Builds a fresh .xlsx of scanned scores for download. It never touches the class record file —
// it only takes the rosters already in memory and the scores matched to them.
import ExcelJS from 'exceljs';
import { normalizeName } from './classRecord';

export type ResultsRecord = {
  fileName: string;
  roster: { row: number; name: string }[];
  scores: Map<string, number>; // keyed by normalizeName(name)
  max: number;
};

const HEADER = ['No.', 'Name', 'Score', 'Out of'];

/** A worksheet name Excel accepts: ≤31 chars, none of []:*?/\, and unique within the file. */
function sheetName(fileName: string, used: Set<string>): string {
  const base = fileName.replace(/\.xlsx$/i, '').replace(/[[\]:*?/\\]/g, '').slice(0, 31) || 'Sheet';
  let name = base;
  for (let n = 2; used.has(name); n++) {
    const suffix = ` (${n})`;
    name = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(name);
  return name;
}

export async function buildResultsFile(records: ResultsRecord[]): Promise<Uint8Array<ArrayBuffer>> {
  const wb = new ExcelJS.Workbook();
  const used = new Set<string>();
  for (const { fileName, roster, scores, max } of records) {
    const ws = wb.addWorksheet(sheetName(fileName, used));
    ws.addRow(HEADER);
    for (const { row, name } of roster) ws.addRow([row - 7, name, scores.get(normalizeName(name)) ?? null, max]);
  }
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

export const resultsFileName = (quizId: string): string => `${quizId.replace(/[\\/:*?"<>|]/g, '')} results.xlsx`;
