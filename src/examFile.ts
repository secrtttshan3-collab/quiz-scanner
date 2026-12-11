// Reads the downloaded spreadsheet of the teacher's online exam (a Google Apps Script app).
import ExcelJS from 'exceljs';

export type Attempt = {
  examId: string;
  name: string;
  section: string;
  score: number | null;
  total: number;
  submitted: boolean;
  locked: boolean;
};

/** Rows of one tab as text, looked up by header name so added or moved columns do not matter. */
function table(wb: ExcelJS.Workbook, tab: string, columns: string[]): Record<string, string>[] {
  const ws = wb.getWorksheet(tab);
  if (!ws) throw new Error(`This is not the exam spreadsheet: it has no "${tab}" tab`);
  const header = new Map<string, number>();
  ws.getRow(1).eachCell((cell, i) => void header.set(cell.text.trim(), i));
  const missing = columns.find((c) => !header.has(c));
  if (missing) throw new Error(`The "${tab}" tab has no "${missing}" column`);
  const rows: Record<string, string>[] = [];
  ws.eachRow((row, n) => {
    if (n > 1) rows.push(Object.fromEntries(columns.map((c) => [c, row.getCell(header.get(c)!).text.trim()])));
  });
  return rows;
}

export async function readExamFile(buf: ArrayBuffer): Promise<{ exams: { id: string; title: string }[]; attempts: Attempt[] }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const attempts = table(wb, 'Results', ['examId', 'name', 'section', 'submitted', 'score', 'total', 'locked'])
    .filter((r) => r.examId && r.name)
    .map((r) => ({
      examId: r.examId,
      name: r.name,
      section: r.section,
      score: r.score === '' || Number.isNaN(Number(r.score)) ? null : Number(r.score),
      total: Number(r.total),
      submitted: Number(r.submitted) > 0,
      locked: Number(r.locked) > 0,
    }));
  const taken = new Set(attempts.map((a) => a.examId));
  const exams = table(wb, 'Exams', ['id', 'title'])
    .filter((e) => taken.has(e.id))
    .map(({ id, title }) => ({ id, title }));
  return { exams, attempts };
}
