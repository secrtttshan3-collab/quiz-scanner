# Shared Record Bar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One bar on every screen holds the opened class records, the current record and the term. Every screen follows it, and the records are remembered across reloads.

**Architecture:** `state` gains `current`, `term` and `waiting` (remembered handles not yet reconnected). All changes go through a few actions in `src/ui/workbook.ts`. Each action changes `state`, saves it to a new IndexedDB store, and notifies listeners. `mountApp` mounts the bar once above the screen and remounts the screen when a change affects it. The per-screen `workbookPicker` / `recordChooser` / `activeName` are deleted.

**Tech Stack:** TypeScript, Vite, Vitest (jsdom + fake-indexeddb), ExcelJS/JSZip fixtures. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-17-shared-record-bar-design.md`

## Global Constraints

- TypeScript / Vite / Vitest, no new dependencies.
- Records are identified by file name (`classId` = `wb.name`). Two open records may never share a name.
- Remembered records are per teacher profile: they live in that teacher's IndexedDB (`dbName()`), never in localStorage.
- Permission is requested as `{ mode: 'readwrite' }`.
- No change to how scores, bonuses or class-list edits are written (`saveWorkbookWithBackup` stays as is).
- No screen keeps its own record picker, "Open class records" button or `activeName`.
- Before running tests in a fresh worktree, copy the ignored `test/fixtures/Class Record Template.xlsx` in from the main checkout.

## Review Focus

1. **Reconnect where only some records get permission** (the teacher denies one, or a second prompt comes too late after the click): the granted ones open, the rest stay listed with Reconnect still showing. Tested in Task 2.
2. **A remembered file that was moved or deleted:** reading it fails. It stays listed with its error shown, and Remove clears it. The app must not hang on start. Tested in Task 2 (`getFile` rejects).
3. **Opening a different file whose name is already open:** it's refused with a warning, and the open one is untouched. Tested in Task 2.
4. **Removing a record that isn't the current one, while Class list has unsaved edits:** the screen is not remounted, so the edits survive. Tested in Task 3.
5. **Remembering fails** (a DataCloneError, or storage unavailable): the bar and screens still work for this visit. Tested in Task 2 (with the store mocked to reject).

---

### Task 1: Remember the opened records

**Files:**
- Create: `src/store/openRecords.ts`
- Modify: `src/store/db.ts` (add store `'opened'` to `STORES`, open version `4`)
- Test: `src/store/openRecords.test.ts`

**Interfaces:**
- Produces:
  - `type Remembered = { handles: FileSystemFileHandle[]; current: string; term: Term }`
  - `remember(r: Remembered): Promise<void>` saves under key `'open'` in store `'opened'`
  - `recall(): Promise<Remembered | undefined>`

- [ ] **Step 1: Write the failing tests** in `src/store/openRecords.test.ts` (with `import 'fake-indexeddb/auto'`). Use plain objects for handles, since fakeFile holds functions and can't be cloned:
  - `recall()` with nothing saved → `undefined`
  - `remember({ handles: [{ name: 'a.xlsx' }] as any, current: 'a.xlsx', term: 'midterm' })`, then `recall()` → `toEqual` that object
  - a second `remember` replaces the first

- [ ] **Step 2: Run it and check it fails.** Run `npx vitest run src/store/openRecords.test.ts`. Expected: FAIL, cannot find module `./openRecords`.

- [ ] **Step 3: Implement.** Add `'opened'` to `STORES` and bump `indexedDB.open(dbName(), 4)`. The existing `onupgradeneeded` already creates missing stores. `openRecords.ts` is two one-liners over `put` / `get`.

- [ ] **Step 4: Run `npx vitest run src/store`.** Expected: PASS, including `upgrade.test.ts`.

- [ ] **Step 5: Commit** the three files by path: `feat: remember the opened class records on this device`.

---

### Task 2: One current record, changed only through shared actions

**Files:**
- Modify: `src/ui/state.ts`, `src/ui/workbook.ts` (the actions; `workbookPicker` / `recordChooser` are deleted in Task 4, so they still compile here), `src/ui/testFiles.ts`
- Test: `src/ui/records.test.ts` (new; jsdom + fake-indexeddb, with `vi.mock('../store/openRecords')` so fakeFile handles never reach IndexedDB)

**Interfaces:**
- Consumes: `remember`, `recall` (Task 1)
- Produces, in `state.ts`:
  - `state.current: string` (record name, `''` = none chosen), `state.term: Term` (default `'prelim'`), `state.waiting: FileSystemFileHandle[]`
  - `currentRecord(): Workbook | undefined`: the workbook named `state.current`, otherwise `state.workbooks[0]`
- Produces, in `workbook.ts`:
  - `onRecordsChange(fn: (currentChanged: boolean) => void): () => void` returns an unsubscribe function
  - `addRecords(): Promise<void>` opens the picker and adds the files
  - `removeRecord(name: string): Promise<void>` removes the name from `workbooks` or `waiting`
  - `pickRecord(name: string): Promise<void>`
  - `setTerm(term: Term): Promise<void>`
  - `restoreRecords(): Promise<void>`, called once at start
  - `reconnect(): Promise<void>`, called from a click
  - `recordWarnings(): string[]`: the read error or empty-sheet warning for every open record (moved from `workbookPicker`)
  - `recordNotice(): string`, the last refusal or error message for the bar to show (cleared by the next action)
- Produces, in `testFiles.ts`: `recordFile(name: string, student: string)` (moved from `workbook.test.ts`'s `record` helper), so several test files can share it

Rules the tests pin down:
- Every action runs through one helper. It notes `currentRecord()?.name + '|' + state.term`, makes the change, calls `remember({ handles: [...workbooks.map(w => w.handle), ...waiting], current: state.current, term: state.term })` with errors swallowed (`// a lost remember only costs a re-open next visit`), then calls every listener with `currentChanged = key changed`.
- `loadRosters` (existing) reads each workbook's roster for `state.term`, sets `wb.term = state.term`, and after a successful, non-empty read also calls `saveRoster({ classId: wb.name, term, names })`. That keeps the phone fallback and the transfer panel current.
- `addRecords`: if a picked handle `isSameEntry` an open one, it replaces that entry. A different handle with a name already open (or waiting) is skipped, and the notice becomes `` `${name} is already open from another folder. Rename one of the files first.` ``. If nothing was current before, the first added file becomes current. AbortError from the picker is ignored. Other errors become the notice.
- Removing the current record makes `state.current = state.workbooks[0]?.name ?? ''`.
- `restoreRecords`: `recall()`, then copy `term` and `current`. Call `queryPermission({ mode: 'readwrite' })` on each handle. If all of them are `'granted'`, they become workbooks and their rosters load. Otherwise all of them go to `waiting`. An error in `recall` leaves the state empty.
- `reconnect`: call `requestPermission({ mode: 'readwrite' })` on each waiting handle in turn. Granted ones move to `workbooks`, the rest stay in `waiting`, then the rosters load.

- [ ] **Step 1: Write the failing tests** in `src/ui/records.test.ts`. Set `window.showOpenFilePicker` per test, as `workbook.test.ts` does today:
  - `addRecords opens several records, reads each roster and makes the first current`: names `['a.xlsx','b.xlsx']`, `currentRecord()!.name === 'a.xlsx'`, both rosters non-empty, `allRosters()` contains an entry with `classId: 'a.xlsx', term: 'prelim'`
  - `adding more keeps the open ones`: add a, then add b → names `['a.xlsx','b.xlsx']`, current still `'a.xlsx'`
  - `the same file again replaces its entry`: add a, add a again → one workbook
  - `another file with an open name is refused` (Review Focus 3): add a, then add a different `recordFile('a.xlsx', …)` → still one workbook with the original handle, and `recordNotice()` contains `'already open from another folder'`
  - `pickRecord changes the current record and tells listeners it changed`: spy called with `true`
  - `removing a record that is not current tells listeners nothing current changed`: spy called with `false`
  - `removing the current record moves to the first left`
  - `setTerm rereads every roster for the new term`: `state.term` and each `wb.term` equal `'midterm'`, and the spy is called with `true`
  - `restoreRecords with permission kept opens them at once`: mocked `recall` returns two fakeFiles with `current: 'b.xlsx', term: 'prelim'` → two workbooks, `currentRecord()!.name === 'b.xlsx'`, `state.waiting` empty
  - `restoreRecords without permission waits for Reconnect`: fakeFiles with `queryPermission: async () => 'prompt'` → `state.workbooks` empty, `state.waiting.length === 2`
  - `reconnect opens the granted ones and keeps the denied one waiting` (Review Focus 1): one `requestPermission` resolves `'granted'`, the other `'denied'` → one workbook, one waiting
  - `a remembered file that cannot be read stays listed with its error` (Review Focus 2): its `getFile` rejects → the workbook stays with roster `[]`, and `recordWarnings()` has an entry containing its name
  - `actions still work when remembering fails` (Review Focus 5): mocked `remember` rejects → `addRecords` still opens the file

- [ ] **Step 2: Run it and check it fails.** Run `npx vitest run src/ui/records.test.ts`. Expected: FAIL, `addRecords` is not exported.

- [ ] **Step 3: Implement** the state fields, the test helper move and the actions as specified above. `loadRosters` stays private. `rosterErrors` stays module-level.

- [ ] **Step 4: Run `npx vitest run src/ui`.** Expected: PASS (the old `workbook.test.ts` still passes, because the picker still exists).

- [ ] **Step 5: Commit:** `feat: one current class record shared by every screen`.

---

### Task 3: The bar, mounted once above every screen

**Files:**
- Modify: `src/ui/workbook.ts` (add `recordBar`), `src/ui/app.ts`, `src/main.ts`, `src/style.css`
- Test: rewrite `src/ui/workbook.test.ts` (bar UI; keep the three `examPicker` tests), extend `src/ui/app.test.ts`

**Interfaces:**
- Consumes: everything Task 2 produces
- Produces: `recordBar(): HTMLElement`, a `<div class="record-bar">` that subscribes to `onRecordsChange` and redraws itself

What the bar shows, in this order (copy is exact):
- No file access and nothing open or waiting: `Opening class records needs Chrome or Edge on a computer.` and nothing else
- Waiting handles: `` `${n} class record${n === 1 ? '' : 's'} from last time` `` and a button `Reconnect`
- Open records: `<label>Record <select aria-label="Record">` with the names, current selected; `<label>Term <select aria-label="Term">` with `TERMS`, `state.term` selected
- Button `Open class records`
- With anything open or waiting: `<details><summary>Records (n)</summary>`, a list of every open and waiting name, each with a button `Remove`
- `recordNotice()` and `recordWarnings()` as `p.warn`

`mountApp`: `main` holds `recordBar()` and then the screen section. `main.replaceChildren(screen)` becomes replacing only the previous screen section. Subscribe once:
`onRecordsChange((currentChanged) => { if (ALL_RECORDS.has(route) || (currentChanged && USES_RECORD.has(route))) show(); })`
- `ALL_RECORDS = new Set(['write', 'review'])` (they use every open record)
- `USES_RECORD = new Set(['analysis', 'attendance', 'bonus', 'exam', 'classlist'])`

`main.ts`: `await restoreRecords().catch(() => {});` before `mountApp`.

CSS: `.record-bar { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; margin-bottom: 20px; }`, and nothing more.

- [ ] **Step 1: Write the failing tests.**
  `workbook.test.ts` (render `recordBar()` into the section; mock `../store/openRecords`):
  - `with nothing open it offers Open class records`
  - `opening records shows them in the Record dropdown with the first selected`
  - `choosing another record in the dropdown makes it current`
  - `changing the Term dropdown rereads the rosters`
  - `Remove in the Records list drops that record`
  - `waiting records show the count and Reconnect`: text contains `2 class records from last time`
  - `a refused duplicate name shows its warning`
  - `a file missing the chosen term reports only that file` (kept from today)
  - `without file access it says Chrome or Edge`: `delete window.showOpenFilePicker`

  `app.test.ts`:
  - `the record bar is shown above every screen`: for each route, `main > .record-bar` exists and comes before `[data-screen]`
  - `picking another record remounts a screen that uses it`: on `#/bonus` with two workbooks, keep a reference to `[data-screen]`, `await pickRecord(second)` → the element is no longer in the document
  - `removing another record does not remount Class list` (Review Focus 4): on `#/classlist` with two workbooks set directly and `state.current` = the second, keep a reference, `await removeRecord(first)` → the same element is still in the document
  - `record changes never remount Scan`: on `#/capture`, `await pickRecord(second)` → same element

- [ ] **Step 2: Run them and check they fail.** Run `npx vitest run src/ui/workbook.test.ts src/ui/app.test.ts`. Expected: FAIL, `recordBar` is not exported.

- [ ] **Step 3: Implement** `recordBar`, the `mountApp` change, the line in `main.ts` and the CSS rule.

- [ ] **Step 4: Run `npx vitest run src/ui`.** Expected: PASS.

- [ ] **Step 5: Commit:** `feat: show the class record bar above every screen`.

---

### Task 4: Record screens follow the bar

**Files:**
- Modify: `src/ui/screens/bonus.ts`, `exam.ts`, `classList.ts`, `write.ts`, `review.ts`, and `src/ui/workbook.ts` (delete `workbookPicker` and `recordChooser`)
- Test: `src/ui/screens/classList.test.ts`, `write.test.ts`, `bonus.test.ts`

**Interfaces:**
- Consumes: `currentRecord()` (Task 2)

Changes:
- **Bonus, Online exam, Class list:** delete `activeName` / `activeIndex` and the `workbookPicker` / `recordChooser` calls. The record is `currentRecord()`. When there's none, the screen shows its heading and `p` `Open a class record in the bar at the top.`
- **Class record (write):** delete `workbookPicker(redraw)`. With no records, show the same sentence. Everything else (routing each student to their own record, the column mapping read from `state.workbooks[0]`) stays.
- **Review:** delete `workbookPicker(redraw)`. `rosterPicker()` still shows when `state.workbooks` is empty.

- [ ] **Step 1: Update the tests first.**
  - `classList.test.ts`, the two-record test: set `state.current = 'b.xlsx'` before mounting instead of using the chooser, and assert the inputs show `['Bravo, Ben']`. Delete the "remove the other record in the picker" half (Task 3's app test covers it now).
  - `write.test.ts` `with no record open the write button stays disabled`: also assert `el.textContent` contains `Open a class record in the bar at the top.`
  - `bonus.test.ts`, new `acts on the current record`: two workbooks, `state.current` = the second → the screen shows the second record's data (for example, a student only it has).

- [ ] **Step 2: Run them and check they fail.** Run `npx vitest run src/ui/screens`. Expected: the new assertions FAIL.

- [ ] **Step 3: Implement** the screen changes and delete `workbookPicker` / `recordChooser`. `grep -rn "workbookPicker\|recordChooser\|activeName" src` must return nothing.

- [ ] **Step 4: Run `npx vitest run` and `npx tsc --noEmit`.** Expected: all PASS, no type errors.

- [ ] **Step 5: Commit:** `feat: record screens follow the shared record bar`.

---

### Task 5: Attendance and item analysis follow the record

**Files:**
- Modify: `src/ui/screens/attendance.ts`, `src/ui/screens/analysis.ts`
- Test: `src/ui/screens/attendance.test.ts`, `src/ui/screens/analysis.test.ts`

**Interfaces:**
- Consumes: `currentRecord()`, `state.term` (Task 2)

Changes:
- **Attendance:** when `currentRecord()` exists, `classId = wb.name`, `term = state.term`, and `names = wb.roster.map(r => r.name)`. The `Class` and `Term` selects are not rendered (the `Date` input still is). The import input and transfer panel stay, and the transfer panel's class getter returns the class in use. Without a current record, today's path (`chosen`, the saved rosters, the selects) is unchanged.
- **Item analysis:** `section` starts as `currentRecord()?.name.replace(/\.xlsx$/i, '') ?? ''` and stays editable.

- [ ] **Step 1: Write the failing tests.**
  - `attendance.test.ts` `with a record open it lists that record's students for the bar's term`: `state.workbooks = [{ handle: {} as FileSystemFileHandle, name: 'BSIT 1-A.xlsx', term: 'midterm', roster: [{ row: 8, name: 'Cruz, Ana' }] }]`, `state.term = 'midterm'` → `[data-student="Cruz, Ana"]` exists, and `select[name="class"]` and `select[name="term"]` are absent. Clicking `Present: Cruz, Ana` saves a meeting with `classId: 'BSIT 1-A.xlsx', term: 'midterm'`.
  - Make sure `attendance.test.ts`'s `beforeEach` sets `state.workbooks = []`, so the existing tests keep covering the imported-list path.
  - `analysis.test.ts` `the section starts as the current record's name`: workbook `'BSIT 1-A.xlsx'` → `input[name="section"]` has value `'BSIT 1-A'`.

- [ ] **Step 2: Run them and check they fail.** Run `npx vitest run src/ui/screens/attendance.test.ts src/ui/screens/analysis.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** both changes.

- [ ] **Step 4: Run `npx vitest run`, `npx tsc --noEmit` and `npm run build`.** Expected: all PASS.

- [ ] **Step 5: Commit:** `feat: attendance and item analysis follow the current record`.

- [ ] **Step 6: Check it in the browser.** Start the dev server and open two copies of the fixture record through the bar. Check that switching records changes Bonus, Online exam, Class list and Attendance; that moving between screens keeps the choice; and that after a reload the bar lists the records (or Reconnect) without opening the picker.
