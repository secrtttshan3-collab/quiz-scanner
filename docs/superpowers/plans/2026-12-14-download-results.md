# Download Results as Excel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "Download results (Excel)" button to the Class record screen that exports scanned scores to a new `.xlsx`, without reading or writing the class record file.

**Architecture:** A pure builder in `src/excel/resultsFile.ts` turns per-record roster + score data into `.xlsx` bytes with ExcelJS, the same way `src/examFile.ts` builds a fresh workbook. The Class record screen (`src/ui/screens/write.ts`) assembles that data from the per-record matches it already computes and the in-memory rosters, then hands the bytes to the widened `download()` helper. The write path and `state.unsaved` are left untouched.

**Tech Stack:** TypeScript, Vitest, ExcelJS, JSZip.

**Spec:** `docs/superpowers/specs/2026-12-14-download-results-design.md`

## Global Constraints

- Never read, write, back up, or modify the class record file, and never touch `state.unsaved`.
- No new dependencies — reuse ExcelJS (already a dependency).
- Score is always 0…key length; "Out of" = `quiz.key.length`.
- Name matching uses `normalizeName` from `src/excel/classRecord.ts` (case- and whitespace-insensitive; it does not fold accents).
- Sheet names obey Excel's rules: at most 31 characters, none of `[ ] : * ? / \`, each name unique.

## Review Focus

- Quiz id containing `/` or `:` → the download file name must stay a plain name, not a path. → Task 1, `resultsFileName` test.
- Two open records whose file names clean to the same sheet name → the second is made unique, not dropped or overwritten. → Task 1, sheet-name test.
- A record file name longer than 31 characters → the sheet name is truncated to 31. → Task 1, sheet-name test.
- A scanned student whose name is not among a record's matched items (e.g. on two open records) → that row stays blank; no score is invented. → Task 2, `resultsFromState` test.
- Roster name and scanned name differing only by letter case or extra spacing → still matched. → Task 1, `buildResultsFile` test.

---

### Task 1: Results-file builder

**Files:**
- Create: `src/excel/resultsFile.ts`
- Test: `src/excel/resultsFile.test.ts`

**Interfaces:**
- Consumes: `normalizeName` from `./classRecord`.
- Produces:
  - `type ResultsRecord = { fileName: string; roster: { row: number; name: string }[]; scores: Map<string, number>; max: number }` — `scores` is keyed by `normalizeName(name)`.
  - `buildResultsFile(records: ResultsRecord[]): Promise<Uint8Array>` — one worksheet per record, in order.
  - `resultsFileName(quizId: string): string` — the download file name.

- [ ] **Step 1: Write the failing tests** in `src/excel/resultsFile.test.ts`

```ts
import ExcelJS from 'exceljs';
import { describe, expect, test } from 'vitest';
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
  expect(ws.getRow(1).values.slice(1)).toEqual(['No.', 'Name', 'Score', 'Out of']);
  expect(ws.getRow(2).values.slice(1)).toEqual([1, 'Dela Cruz, Juan', 18, 20]);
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/excel/resultsFile.test.ts`
Expected: FAIL (`resultsFile` module / exports not found).

- [ ] **Step 3: Implement `src/excel/resultsFile.ts`**

- `buildResultsFile`: `new ExcelJS.Workbook()`; for each record, add a worksheet named by the cleaned, de-duplicated file name, then `addRow(['No.', 'Name', 'Score', 'Out of'])` and one row per roster entry `[row - 7, name, scores.get(normalizeName(name)) ?? null, max]`; return `new Uint8Array(await wb.xlsx.writeBuffer() as ArrayBuffer)`.
- Sheet-name cleaner: drop a trailing `.xlsx` (case-insensitive), remove `/[[\]:*?/\\]/g`, slice to 31; de-duplicate across the set by appending ` (2)`, ` (3)`, … (keep the result ≤ 31). ExcelJS rejects duplicate, over-long, or illegal names, so the cleaning must happen before `addWorksheet`.
- `resultsFileName`: `` `${quizId.replace(/[\\/:*?"<>|]/g, '')} results.xlsx` ``.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/excel/resultsFile.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/excel/resultsFile.ts src/excel/resultsFile.test.ts
git commit -m "feat: build a results .xlsx from roster and scores"
```

---

### Task 2: Download button on the Class record screen

**Files:**
- Modify: `src/ui/dom.ts` (widen `download` to accept bytes)
- Modify: `src/ui/screens/write.ts` (add `resultsFromState` and the button)
- Test: `src/ui/screens/write.test.ts` (test `resultsFromState`)

**Interfaces:**
- Consumes: `buildResultsFile`, `resultsFileName`, `ResultsRecord` from `../../excel/resultsFile`; `download` from `../dom`; `Workbook` from `../state`; `WriteItem`, `normalizeName` from `../../excel/classRecord`.
- Produces: `resultsFromState(workbooks: Workbook[], byRecord: Map<Workbook, WriteItem[]>, max: number): ResultsRecord[]` — one entry per open workbook (even one with no matched items), `scores` keyed by `normalizeName`.

- [ ] **Step 1: Write the failing test** in `src/ui/screens/write.test.ts`

```ts
// add to the existing imports: resultsFromState from './write', normalizeName from '../../excel/classRecord'
test('resultsFromState: one record per open workbook, scores keyed by normalized name', () => {
  const a = { handle: {} as any, name: 'A.xlsx', term: 'prelim', roster: [{ row: 8, name: 'Juan' }] } as Workbook;
  const b = { handle: {} as any, name: 'B.xlsx', term: 'prelim', roster: [{ row: 8, name: 'Maria' }] } as Workbook;
  const byRecord = new Map([[a, [{ name: 'Juan', score: 7 }]]]);
  const recs = resultsFromState([a, b], byRecord, 10);
  expect(recs.map((r) => r.fileName)).toEqual(['A.xlsx', 'B.xlsx']);
  expect(recs[0].scores.get(normalizeName('Juan'))).toBe(7);
  expect(recs[0].max).toBe(10);
  expect(recs[1].scores.size).toBe(0); // no matched items -> every row blank
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/ui/screens/write.test.ts`
Expected: FAIL (`resultsFromState` not exported).

- [ ] **Step 3: Implement and export `resultsFromState` in `src/ui/screens/write.ts`**

```ts
export function resultsFromState(workbooks: Workbook[], byRecord: Map<Workbook, WriteItem[]>, max: number): ResultsRecord[] {
  return workbooks.map((wb) => ({
    fileName: wb.name,
    roster: wb.roster,
    scores: new Map((byRecord.get(wb) ?? []).map((i) => [normalizeName(i.name), i.score])),
    max,
  }));
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/ui/screens/write.test.ts`
Expected: PASS.

- [ ] **Step 5: Widen `download` and add the button (no separate test — DOM save)**

- In `src/ui/dom.ts`, change the signature to `download(name: string, data: BlobPart, type: string)`; the body is unchanged (`new Blob([data], { type })` already accepts bytes).
- In `write.ts` `redraw()`, build a `button` ("Download results (Excel)", always enabled) and append it beside the existing write button in the final `el.replaceChildren(...)`. On click: `download(resultsFileName(quiz.id), await buildResultsFile(resultsFromState(state.workbooks, byRecord, max)), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')`.
- Do not read any record file, and do not touch `state.unsaved`.

- [ ] **Step 6: Run the file's tests to verify nothing regressed**

Run: `npx vitest run src/ui/screens/write.test.ts`
Expected: PASS (existing write tests still green; `state.unsaved` untouched by the new path).

- [ ] **Step 7: Commit**

```bash
git add src/ui/dom.ts src/ui/screens/write.ts src/ui/screens/write.test.ts
git commit -m "feat: download scanned results as Excel without writing the class record"
```
