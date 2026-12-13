# Multiple class records for a mixed scan — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** open several class records at once, tag a mixed scan against all their rosters, and write each student's score into their own file — same term, column and perfect score for all.

**Architecture:** Generalise the single open workbook (`state.workbook`) to a set (`state.workbooks`). The shared picker opens several files and shows them as a list; single-file screens (Class list, Attendance bonus, Online exam) pick one open record through a shared chooser; Review pools every open record's roster; Write groups the tagged sheets by which record each student belongs to and writes each record in turn, reusing `writeScores` and `saveWorkbookWithBackup` unchanged.

**Tech Stack:** TypeScript, Vite, Vitest (jsdom), ExcelJS + JSZip. Browser File System Access API. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-13-multi-record-mixed-scan-design.md`

## Global Constraints

- Writing needs desktop Chrome or Edge (`window.showOpenFilePicker`), as every other write does.
- One answer key per scanned batch (`state.quiz`) — unchanged by this plan.
- Edit only the target cells inside each `.xlsx`, via the existing `writeScores`; never re-save a whole workbook through ExcelJS.
- Each file is backed up before it is written, via `saveWorkbookWithBackup`; a mixed pile across N records means N backup save-prompts.
- Same term, same score column and same perfect score (`state.quiz.key.length`) apply to every open record in one write.
- Sections share no students, so a tagged name belongs to exactly one open record; a name on two open records is a collision to refuse, not to guess.

## Review Focus

- **Scanned name on no open record** → listed as unmatched, nothing written, no crash. Pinned in Task 3.
- **Scanned name on two open records (collision)** → that sheet is not written and is listed. Pinned in Task 3.
- **One record fails mid-write (open in Excel, permission refused, backup cancelled)** → the other records still write; the failure is named. Pinned in Task 3.
- **A term sheet missing from one opened file** → that file alone reports the error; the others still open. Pinned in Task 1.
- **No record open, then Write** → the write button is disabled with a clear prompt, no crash. Pinned in Task 3.

---

### Task 1: Open a set of records — state, file access, picker, chooser

Replaces the single open workbook with a list, opens several files at once, and gives the single-file screens a "Which record" chooser. Single-file screens act on the first open record for now; Review matches against the first open record for now (both become multi in later tasks). Everything compiles and the existing screen tests pass against a one-element set.

**Files:**
- Modify: `src/ui/state.ts` (replace `workbook` with `workbooks`)
- Modify: `src/excel/fileAccess.ts` (add `openWorkbooks`)
- Modify: `src/ui/workbook.ts` (multi-open picker + `recordChooser`)
- Modify: `src/ui/screens/review.ts`, `src/ui/screens/write.ts`, `src/ui/screens/classList.ts`, `src/ui/screens/bonus.ts`, `src/ui/screens/exam.ts` (read from `state.workbooks`)
- Test: `src/ui/workbook.test.ts` (new); update `src/ui/screens/review.test.ts`, `write.test.ts`, `classList.test.ts`, `bonus.test.ts`, `exam.test.ts`

**Interfaces:**
- Consumes: existing `Workbook` type, `readRoster(buf, term)`, `canWriteFiles()`.
- Produces:
  - `state.workbooks: Workbook[]` (was `workbook: Workbook | null`; `[]` means none open). `Workbook` is unchanged: `{ handle, name, term, roster }`.
  - `openWorkbooks(): Promise<{ handle: FileSystemFileHandle; buf: ArrayBuffer }[]>` in `fileAccess.ts`.
  - `workbookPicker(onChange: () => void): HTMLElement` — unchanged signature, now multi.
  - `recordChooser(onPick: (index: number) => void, current: number): HTMLElement | null` in `workbook.ts` — a `<select>` of `state.workbooks` names, or `null` when fewer than two are open.

- [ ] **Step 1: Write the failing picker test** in `src/ui/workbook.test.ts` (`// @vitest-environment jsdom`, `fakeFile` as in `write.test.ts`). Stub `window.showOpenFilePicker` to return two fake `.xlsx` handles (copies of `test/fixtures/Class Record Template.xlsx`). Mount `workbookPicker(() => {})`, click "Open class records".

```ts
test('opens several records and reads each roster', async () => {
  // two fake handles returned by showOpenFilePicker
  // click the open button, wait for the list
  expect(state.workbooks.map((w) => w.name)).toEqual(['a.xlsx', 'b.xlsx']);
  expect(state.workbooks.every((w) => w.roster.length > 0)).toBe(true);
});

test('remove drops one record from the set', async () => {
  // with two open, click the remove button on the first
  expect(state.workbooks.map((w) => w.name)).toEqual(['b.xlsx']);
});

test('a file missing the chosen term reports only that file', async () => {
  // one handle whose prelim sheet is renamed; expect its name in an error, the other still opens
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `npm test -- workbook`. Expected: FAIL (`openWorkbooks`/`state.workbooks` undefined).

- [ ] **Step 3: Change `state.workbook` to `state.workbooks: Workbook[]`** in `src/ui/state.ts`, initialised `[]`; keep the `Workbook` type as is.

- [ ] **Step 4: Add `openWorkbooks()`** in `src/excel/fileAccess.ts` using `window.showOpenFilePicker({ multiple: true, types: XLSX })`, returning `{ handle, buf }` for each picked handle. Keep `openWorkbook` only if another caller needs it; otherwise remove it.

- [ ] **Step 5: Rewrite the picker** in `src/ui/workbook.ts`: the open button calls `openWorkbooks`, reads each file's roster for the shared term, and sets `state.workbooks` (replacing any prior set). Render each open file with a **Remove** button that drops it from `state.workbooks`. One **Term** `<select>` applies to all — on change, re-read every record's roster for the new term, each file's read wrapped so one failure shows that file's message and leaves the rest. Warn per record whose roster is empty. Export `recordChooser(onPick, current)` returning a `<select>` of record names, or `null` when `state.workbooks.length < 2`.

- [ ] **Step 6: Migrate the consumers to compile against `state.workbooks`.** Everywhere, guard `!state.workbooks.length` where the old code guarded `!state.workbook`.
  - `review.ts`: `const names = state.workbooks[0]?.roster.map((r) => r.name) ?? []` — `shortcut: first record only, pooled in Task 2`.
  - `write.ts`: `const wb = state.workbooks[0]` — `shortcut: first record only, routed in Task 3`. No chooser (Write is inherently multi).
  - `classList.ts`, `bonus.ts`, `exam.ts` (the single-file screens): hold a local `active` index (default 0), take `const wb = state.workbooks[active]`, and render `recordChooser((i) => { active = i; /* redraw */ })` above the existing body.

- [ ] **Step 7: Update the affected screen tests** to set `state.workbooks = [ … ]` (and `state.workbooks = []` where `review.test.ts` set `state.workbook = null`). No behaviour change expected in those tests.

- [ ] **Step 8: Run all tests.** Run: `npm test`. Expected: PASS. Then `npm run build` for the type-check. Expected: no errors.

- [ ] **Step 9: Commit.**

```bash
git add src/ui/state.ts src/excel/fileAccess.ts src/ui/workbook.ts src/ui/workbook.test.ts src/ui/screens
git commit -m "feat: open several class records at once"
```

---

### Task 2: Review pools every open record's roster

The name box on Review suggests from all open records at once, so a mixed pile is tagged in one pass.

**Files:**
- Modify: `src/ui/screens/review.ts`
- Test: `src/ui/screens/review.test.ts`

**Interfaces:**
- Consumes: `state.workbooks` (Task 1), `filterRoster(names, query)` (unchanged).
- Produces: no new exports; `filterRoster` is fed the pooled names.

- [ ] **Step 1: Write the failing test** in `review.test.ts`: two records open, each with a distinct student. Mount Review with one scanned sheet, type a few letters of the student from the *second* record, assert that name appears as a suggestion.

```ts
test('name box suggests students from every open record', async () => {
  state.workbooks = [recordA, recordB]; // A has "Santos, Maria", B has "Cruz, Ana"
  // type "cruz" into the sheet's name box
  expect(el.textContent).toContain('Cruz, Ana');
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `npm test -- review`. Expected: FAIL (only record A's names offered).

- [ ] **Step 3: Pool the rosters** in `review.ts`: `const names = state.workbooks.flatMap((w) => w.roster.map((r) => r.name))`. Remove the Task 1 `shortcut` comment.

- [ ] **Step 4: Run to verify it passes.** Run: `npm test -- review`. Expected: PASS.

- [ ] **Step 5: Commit.**

```bash
git add src/ui/screens/review.ts src/ui/screens/review.test.ts
git commit -m "feat: review suggests names across all open records"
```

---

### Task 3: Write routes the mixed pile to each record

Group the tagged sheets by which open record each student belongs to, and write each record in turn — same term, column and max — backing up each, with one combined report and one overwrite tick.

**Files:**
- Modify: `src/ui/screens/write.ts`
- Test: `src/ui/screens/write.test.ts`

**Interfaces:**
- Consumes: `state.workbooks` (Task 1); `writeScores(buf, term, col, max, items)`, `columnInfo(buf, term, col)`, `saveWorkbookWithBackup(handle, makeBytes)`, `saveMapping`, `returnBonus`, `normalizeName` — all unchanged.
- Produces: no new exports.

- [ ] **Step 1: Write the failing routing test** in `write.test.ts`: two records (A with "Santos, Maria", B with "Cruz, Ana"), each its own fake handle and its own backup stub. `state.workbooks = [A, B]`; two scanned sheets, one tagged to each student; same column. Click write.

```ts
test('routes each student to their own record, backing up both', async () => {
  // after click:
  // A's prelim C8 holds Santos' score, C7 the max; B's prelim C8 holds Cruz' score
  // both backups equal their originals; message names both files and the per-file counts
});

test('a name on no open record is reported, not written', async () => {
  // a sheet tagged to a name absent from A and B -> listed, nothing written for it
});

test('a name on two open records is refused as a collision', async () => {
  // same name seeded into A and B -> that sheet listed, not written to either
});

test('one record failing does not stop the others', async () => {
  // B's saveWorkbookWithBackup throws -> A still written, B named as failed
});

test('with no record open the write button stays disabled', async () => {
  state.workbooks = []; // scanned sheets present, no record
  // mount; expect the picker shown and no enabled write button
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `npm test -- write`. Expected: FAIL (write targets one record).

- [ ] **Step 3: Rewrite the write flow** in `write.ts`:
  - Build `owner(name)`: the single open record whose roster contains exactly one match for `normalizeName(name)`; `undefined` if none, and a distinct "collision" result if more than one record matches. Group `writable` items by owner; names with no owner join `unmatched`; collisions are listed and written to none.
  - Read `columnInfo` per record for the shared `col`; aggregate the "already in use / regraded" warning across records (name the records affected); one checkbox covers the whole write.
  - On click, loop the records that have items: for each, `saveWorkbookWithBackup(wb.handle, (file) => writeScores(file, term, col, max, itemsForWb))`, then `saveMapping` and `returnBonus` for that record. Wrap each record so a throw records that record as failed (reusing the existing `SecurityError`/`AbortError`/other message mapping) and the loop continues.
  - Compose one status message: per-record written counts, then records that failed, names unmatched, collisions, and drops reported by `writeScores`. Disable the button when no record has items or the aggregated tick is required and unticked.

- [ ] **Step 4: Run to verify it passes.** Run: `npm test -- write`. Expected: PASS.

- [ ] **Step 5: Run all tests and the type-check.** Run: `npm test` then `npm run build`. Expected: PASS, no type errors.

- [ ] **Step 6: Commit.**

```bash
git add src/ui/screens/write.ts src/ui/screens/write.test.ts
git commit -m "feat: route a mixed scan to each student's class record"
```
