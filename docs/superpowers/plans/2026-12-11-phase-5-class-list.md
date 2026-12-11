# Class List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Class list" screen that adds, fixes and removes students in the open class record without moving rows.

**Architecture:** `src/excel/classList.ts` reads and edits name cells inside the .xlsx the way `writeScores` does. `src/store/records.ts` moves attendance and bonus records to a new name. `src/ui/screens/classList.ts` holds pending changes and saves them with `saveWorkbookWithBackup`.

**Tech Stack:** TypeScript, ExcelJS (read), JSZip (write), IndexedDB, Vitest, jsdom. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-11-phase-5-class-list-design.md`

## Global Constraints

- No row is ever moved, inserted or sorted.
- A formula that refers to another cell is never replaced.
- Edit only the target cells inside the .xlsx; every write goes through `saveWorkbookWithBackup`.
- Name cells: column B of `prelim`, `midterm`, `semi`, `final`, and of `gradesheets` six rows lower. A workbook without `gradesheets` is allowed.
- Score cells: `TARGET_COLS` on the four term sheets. First student row is 8.
- Student rows end at the lowest, over the four term sheets, of the last row whose column A is a number (template: 107).

## Review Focus

1. The record was edited in Excel after the list was read: nothing is written.
2. Pasted lines with numbering, tabs, extra spaces, `&`, `<`, `ñ`: the name is stored clean and intact.
3. Two renames in one save that swap or chain names: each student keeps their own attendance.
4. A typed `=40+5` in a score cell of a removed student: cleared, so the next student cannot inherit it.
5. Two students already share a name and one is fixed: shared attendance is not moved.

---

### Task 1: Read and write the class list

**Files:**
- Create: `src/excel/classList.ts`
- Modify: `src/excel/classRecord.ts` (export `textOf`, `sheetPath`, `FIRST_STUDENT_ROW`; move the `fullCalcOnLoad` block of `writeScores` into exported `forceRecalc(zip: JSZip): Promise<void>`)
- Test: `src/excel/classList.test.ts` (copy the `patchPrelim` approach from `classRecord.test.ts`, generalised to a sheet number: prelim 2, midterm 3, semi 4, final 5, gradesheets 6)

**Interfaces:**
- Produces:
  - `type ClassRow = { row: number; name: string; scores: string[]; free: boolean }`. `name` is from `prelim`; `scores` are like `'midterm C'`; `free` means no name on any sheet and no scores.
  - `type Change = { row: number; from: string; to: string }`. `from: ''` adds, `to: ''` removes.
  - `cleanName(line: string): string`: turns control characters into spaces, drops a leading `12.` / `12)` / `12` number, collapses whitespace, trims.
  - `readClassList(buf: ArrayBuffer): Promise<{ rows: ClassRow[]; problems: string[] }>`: one entry per student row; `problems` lists sheets that disagree, as `No. 2: midterm has “X”, prelim has “Y”`.
  - `writeClassList(buf: ArrayBuffer, changes: Change[]): Promise<Uint8Array>`

**Rules:**
- A name formula is "linked" when `ws.getCell(ref).formula`, without `$`, quotes or `=` and lower-cased, is `prelim!b{row}`, where `row` is the student's prelim row. A formula in a `prelim` name cell is never linked.
- A formula in a name cell with a cached result of `0` or nothing is not a name.
- Disagreement: on any row, a non-formula, non-empty name on another sheet whose `normalizeName` differs from `prelim`'s.
- A "typed" score is a non-empty value, or a formula containing no cell reference (`!/[A-Z]\$?\d/i`).
- `writeClassList` throws, writing nothing, when: `problems` is not empty; a changed row is outside the student rows; a row's current name differs from `from` (message includes `changed since`); an added row is not `free`; a new `to` equals another row's name after the changes (`normalizeName`); a changed row has an unlinked name formula (message lists every such cell, e.g. `semi!B64`).
- Plain name cell: write an inline string, XML-escaped, keeping the style; empty it for a removal. Linked cell: keep the `<f>` element unchanged and set the cached `<v>` (`t="str"` and the name; `0` without `t` for a removal).
- Removal also empties that row's typed score cells on the four term sheets, keeping styles. Other formulas stay.
- Finish with `forceRecalc`.

- [ ] **Step 1: Write the failing tests**

```ts
test('an added name reaches every sheet, and the formulas are unchanged', async () => {
  const bytes = await writeClassList(template, [{ row: 8, from: '', to: 'Peña & <Co>, Ana' }]);
  for (const term of TERMS) expect(await readRoster(buf(bytes), term)).toContainEqual({ row: 8, name: 'Peña & <Co>, Ana' });
  expect((await open(bytes)).getWorksheet('gradesheets')!.getCell('B14').value).toBeTruthy();
  expect(await formulas(bytes)).toEqual(await formulas(template));
});
// midterm B8 holds =prelim!B8; after a rename the formula is the same and readRoster(midterm) gives the new name
test('a linked name cell keeps its formula and reads the new name', ...);
// adding on row 64 rejects.toThrow('semi!B64'), because the template's formula points to prelim!B69
test('a formula pointing to another row blocks the save', ...);
// prelim C8 = 9, midterm S8 = '=40+5': both empty after removal, the prelim H8 formula is kept
test('removing empties the name and typed scores', ...);
// midterm B8 differs from prelim B8: problems has one entry and writing rejects
test('sheets that disagree block the save', ...);
// wrong `from` rejects 'changed since'; adding on a used row rejects; a second "Santos, Maria" rejects
test('refuses a stale name, a used row, and a duplicate name', ...);
test('a row with a score is not free', ...);
test('cleanName', () => expect(cleanName(' 12.\tDela  Cruz,\tJuan ')).toBe('Dela Cruz, Juan'));
```

- [ ] **Step 2:** Run `npx vitest run src/excel/classList.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement per the interfaces and rules above.
- [ ] **Step 4:** Run `npx vitest run src/excel`. Expected: PASS, old `classRecord` tests included.
- [ ] **Step 5:** Commit `feat: read and write the class list`.

### Task 2: Records follow a renamed student

**Files:**
- Modify: `src/store/records.ts`
- Test: `src/store/records.test.ts`

**Interfaces:**
- Consumes: `Change` from Task 1.
- Produces: `renameStudents(classId: string, changes: Change[], keep: string[]): Promise<void>`. `keep` is the `normalizeName` of every name that two students shared before the save.

**Rules:** Only entries with this `classId`, all terms. Apply all changes at once from one old-to-new map, never one after another. A rename moves meeting marks and bonus entries (new key, old one deleted). A removal deletes bonus entries and leaves meetings alone. A `from` in `keep` is skipped. Additions do nothing. Save meetings through `saveMeeting` so the backup reminder shows.

- [ ] **Step 1: Write the failing test.** Seed one meeting with marks `{ a: 'P', b: 'L' }`, one bonus each, and a meeting of another class. Assert: swapping A and B gives `{ a: 'L', b: 'P' }` and swapped bonus owners; removing deletes only that bonus; the other class is untouched; a name in `keep` is not moved.
- [ ] **Step 2:** Run `npx vitest run src/store/records.test.ts`. Expected: FAIL, `renameStudents` is not a function.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat: attendance and bonus records follow a renamed student`.

### Task 3: Class list screen

**Files:**
- Create: `src/ui/screens/classList.ts` (`classListScreen: Screen`)
- Modify: `src/ui/nav.ts` (add `['classlist', 'Class list']` after `exam`), `src/ui/app.ts` (add to `SCREENS`), `docs/superpowers/plans/validation-checklist.md`
- Test: `src/ui/screens/classList.test.ts`

**Interfaces:**
- Consumes: `readClassList`, `writeClassList`, `cleanName`, `Change`, `renameStudents`, `allRosters`, `saveRoster`, `readRoster`, `workbookPicker`, `saveWorkbookWithBackup`.

**Behaviour (follow `exam.ts` for redraw, messages and save errors):**
- A table of named rows: No. (`row - 7`), a name input, a Remove / Undo button. `problems` are listed above it.
- A "New students" textarea ("one per line") with an "Add to list" button; each line goes through `cleanName` into the next free row with no pending change. Too few free rows: add none and say how many are free.
- Nothing is written until "Back up and save to class record". Disabled with no changes, with `problems`, or with two equal names (list them).
- With removals, a checkbox must be ticked first. Its label names each student and their `scores`: "Removing X empties their scores (prelim C, midterm S). Continue."
- Pending changes are cleared when the workbook changes.
- After the save: `renameStudents`; then, for each term that already has a saved roster for `wb.name`, `saveRoster` with the new names; then refresh `wb.roster` for `wb.term`. If the records step fails, say the class record was saved but attendance records were not updated.

- [ ] **Step 1: Write the failing test** (jsdom, `fakeFile`, as in `exam.test.ts`): record with two names and a score on row 9. Add one line, fix row 8, remove row 9; assert the save button is disabled until the checkbox is ticked; click; assert the backup equals the original, `readRoster(record, 'midterm')` gives the fixed and added names, and `state.workbook.roster` matches.
- [ ] **Step 2:** Run `npx vitest run src/ui/screens/classList.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the screen and register it.
- [ ] **Step 4:** Run `npm test` then `npm run build`. Expected: all pass, build succeeds.
- [ ] **Step 5:** Add a "Phase 5 validation" section: on a **copy** of the real record, add, fix and remove a student, open it in Excel, and check names and grades on all five sheets.
- [ ] **Step 6:** Check the screen in the browser preview, then commit `feat: class list screen`. Do not push or publish; ask first.
