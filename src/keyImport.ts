import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { MAX_QUESTIONS } from './geometry';
import type { Mark } from './scoring';

/** Lines of text from a Word file (paragraphs, table rows) or an Excel file (rows, cells joined by spaces). */
async function lines(name: string, bytes: ArrayBuffer): Promise<string[]> {
  if (/\.docx$/i.test(name)) {
    const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')?.async('string');
    if (!xml) throw new Error('This is not a Word .docx file.');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    // A table row reads as one line: its cells joined by spaces.
    const rows = new Map<Node, string[]>();
    for (const p of Array.from(doc.getElementsByTagName('w:p'))) {
      let row: Node = p;
      for (let n = p.parentNode; n; n = n.parentNode) if (n.nodeName === 'w:tr') row = n;
      rows.set(row, [...(rows.get(row) ?? []), Array.from(p.getElementsByTagName('w:t'), (t) => t.textContent).join('')]);
    }
    return Array.from(rows.values(), (cells) => cells.join(' '));
  }
  if (!/\.xlsx$/i.test(name)) throw new Error('Choose a Word (.docx) or Excel (.xlsx) file.');
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes);
  const out: string[] = [];
  book.worksheets[0]?.eachRow((row) =>
    out.push((row.values as unknown[]).filter((v) => v != null).map((v) => String((v as { text?: string }).text ?? v)).join(' ')),
  );
  return out;
}

/** Typed or pasted key: lines or comma-separated "1. A, 2. B", or a plain run of letters like ABCDDA. */
export function readKeyText(text: string): { key: Mark[] } | { error: string } {
  const letters = /^[\sA-Da-d,;]*$/.test(text) ? [...text.replace(/[\s,;]/g, '')] : null;
  return keyFromLines(letters ?? text.split(/[\n,;]+/));
}

/** The answer key in a file, or why it cannot be read. Accepts "1. A", "2) b", "3 - C", a "1 | A" table, or a bare column of letters. */
export async function readKeyFile(name: string, bytes: ArrayBuffer): Promise<{ key: Mark[] } | { error: string }> {
  try {
    return keyFromLines(await lines(name, bytes));
  } catch (e) {
    return { error: (e as Error).message };
  }
}

function keyFromLines(all: string[]): { key: Mark[] } | { error: string } {
  const key: Mark[] = [];
  let next = 1;
  for (const line of all) {
    const m = /^\s*(?:(\d+)\s*[.):\-–|]*\s*)?([A-Da-d])\s*$/.exec(line) ?? /^\s*(?:(\d+)\s*[.):\-–|]*\s*)([A-Da-d])\b/.exec(line);
    if (!m) continue;
    const q = m[1] ? Number(m[1]) : next;
    if (q < 1 || q > MAX_QUESTIONS) return { error: `Item ${q} is outside 1 to ${MAX_QUESTIONS}.` };
    key[q - 1] = m[2]!.toUpperCase() as Mark;
    next = q + 1;
  }
  if (!key.length) return { error: 'No answers found. Put one per line or row, like “1. A”.' };
  const hole = Array.from(key, (k, i) => (k ? 0 : i + 1)).find(Boolean);
  return hole ? { error: `No answer found for item ${hole}.` } : { key };
}
