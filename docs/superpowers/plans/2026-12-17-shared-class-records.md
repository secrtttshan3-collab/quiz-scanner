# Shared Class Records Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Class records opened in Attendance or in the class-record picker go on one list that is remembered on the device, so a file is picked once.

**Architecture:** A new `files` IndexedDB store keeps file links (`FileSystemFileHandle`, which IndexedDB can store) keyed by file name. One shared `openRecords()` in `src/ui/workbook.ts` adds picked files to `state.workbooks`, saves their links and saves their names for Attendance. At startup, `restoreWorkbooks()` puts saved links back on `state.workbooks` marked `restored`; the picker shows a **Reconnect** button that asks permission and reads them.

**Tech Stack:** TypeScript, Vite, Vitest + jsdom + fake-indexeddb, ExcelJS, File System Access API.

**Spec:** `docs/superpowers/specs/2026-12-17-shared-class-records-design.md`

## Global Constraints

- Storage is per teacher: use `src/store/db.ts` (its database name is already teacher-scoped); no new scoping.
- Phones / browsers without `showOpenFilePicker` keep Attendance's current file upload, unchanged.
- Removing a file from the list never deletes rosters, meetings or bonuses.
- No change to how scores are written or backed up (`saveWorkbookWithBackup` untouched).
- Storage can be unavailable (private windows): failing to remember a file must not stop it opening this session (matches `main.ts`).
- Test helper `fakeFile` handles hold functions and cannot be stored in IndexedDB; UI tests mock `src/store/files.ts`.

## Review Focus

1. Opening a file that is already on the list → its entry is replaced, not doubled (Task 2 test).
2. The teacher declines the permission prompt on Reconnect → file stays listed, a warning names it, nothing crashes (Task 2 test).
3. Storage unavailable when opening → the files still open and read this session (Task 2 test).
4. A remembered file was moved or deleted since last visit → after Reconnect, only that file shows a warning (Task 2 test).
5. Browser without the file API (phone) → Attendance still shows the plain upload input (Task 3 test).

---

### Task 1: Remembered file links in the device database

**Files:**
- Create: `src/store/files.ts`
- Modify: `src/store/db.ts` (add `'files'` to `STORES`, open version 3 → 4)
- Modify: `src/store/records.ts` (`importRoster` parameter type)
- Modify: `src/ui/testFiles.ts` (`getFile()` result also carries `name`)
- Test: `src/store/files.test.ts`, `src/store/upgrade.test.ts`

**Interfaces:**
- Produces:
  - `rememberFiles(handles: FileSystemFileHandle[]): Promise<void>` — `put('files', handle.name, handle)` each.
  - `forgetFile(name: string): Promise<void>`
  - `rememberedFiles(): Promise<FileSystemFileHandle[]>` — `getAll('files')`.
  - `importRoster(file: Pick<File, 'name' | 'arrayBuffer'>)` — same behaviour, wider type, so `await handle.getFile()` from a fake handle fits.

- [ ] **Step 1: Write the failing tests**

`src/store/files.test.ts` (plain cloneable objects stand in for handles):
```ts
import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { forgetFile, rememberFiles, rememberedFiles } from './files';

const h = (name: string) => ({ name, kind: 'file' }) as unknown as FileSystemFileHandle;

test('remembers files by name, a reopened file replaces its entry, forget removes one', async () => {
  await rememberFiles([h('a.xlsx'), h('b.xlsx')]);
  await rememberFiles([h('a.xlsx')]);
  expect((await rememberedFiles()).map((f) => f.name).sort()).toEqual(['a.xlsx', 'b.xlsx']);
  await forgetFile('a.xlsx');
  expect((await rememberedFiles()).map((f) => f.name)).toEqual(['b.xlsx']);
});
```
In `upgrade.test.ts`, after the existing asserts: `expect(await (await import('./files')).rememberedFiles()).toEqual([]);`

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/store/files.test.ts src/store/upgrade.test.ts`
Expected: FAIL (cannot resolve `./files`).

- [ ] **Step 3: Implement** `src/store/files.ts`, the `db.ts` store + version bump, the `importRoster` type, and `name` on `fakeFile().getFile()`.

- [ ] **Step 4: Run the whole suite**

Run: `npx vitest run && npx tsc --noEmit`
Expected: all PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/store/files.ts src/store/files.test.ts src/store/db.ts src/store/records.ts src/store/upgrade.test.ts src/ui/testFiles.ts
git commit -m "feat: remember class record file links on the device"
```

---

### Task 2: One shared open, remembered across reloads, with Reconnect

**Files:**
- Modify: `src/ui/state.ts` (`Workbook` gains `restored?: boolean`; add `restoreWorkbooks`)
- Modify: `src/ui/workbook.ts` (`openRecords`, Remove forgets, Reconnect)
- Modify: `src/main.ts` (`await restoreWorkbooks().catch(() => {})` right after `restoreQuiz`)
- Test: `src/ui/workbook.test.ts`

**Interfaces:**
- Consumes: Task 1's `rememberFiles`, `forgetFile`, `rememberedFiles`, `importRoster`.
- Produces:
  - `restoreWorkbooks(): Promise<void>` in `state.ts` — appends each remembered handle not already on the list as `{ handle, name: handle.name, term: 'prelim', roster: [], restored: true }`.
  - `openRecords(): Promise<string[]>` in `workbook.ts` — returns the names opened (empty if cancelled). Steps: `openWorkbooks()`; for each handle, replace the entry with the same `name` in `state.workbooks` or append; `rememberFiles(handles)` inside its own try/catch (storage may be unavailable — keep going); `importRoster(await handle.getFile())` for each; `loadRosters(term)` where term is `state.workbooks[0]?.term ?? 'prelim'`.
  - `workbookPicker` behaviour: the open button calls `openRecords`; **Remove** calls `forgetFile(name)` then splices; when any workbook has `restored`, show a button **Reconnect class records**. Its click: for each restored workbook, `handle.requestPermission({ mode: 'readwrite' })`; granted ones lose `restored` and get `importRoster(await handle.getFile())`; then `loadRosters(term)`. A declined one keeps `restored` and its name goes in `rosterErrors` as `permission was not given`.
  - Restored workbooks are skipped by `loadRosters` (their reads would fail without permission) and get the warning `${name}: click “Reconnect class records” to use it.` instead of the empty-roster warning.

- [ ] **Step 1: Write the failing tests** in `src/ui/workbook.test.ts`

Mock the store at the top of the file:
```ts
const saved = new Map<string, unknown>();
let storageFails = false;
vi.mock('../store/files', () => ({
  rememberFiles: async (hs: { name: string }[]) => { if (storageFails) throw new Error('no storage'); hs.forEach((x) => saved.set(x.name, x)); },
  forgetFile: async (n: string) => void saved.delete(n),
  rememberedFiles: async () => [...saved.values()],
}));
```
Clear `saved` and reset `storageFails = false` in `beforeEach`. Tests:
- `opening adds to the list and a reopened file replaces its entry` — open `[a, b]`, then open `[a2]` where `a2 = await record('a.xlsx', 'Lim, Jo')`; expect names `['a.xlsx', 'b.xlsx']` and the a.xlsx roster contains `Lim, Jo`.
- `opening remembers the files and saves their names for attendance` — open `[a]`; expect `saved.has('a.xlsx')`; `(await allRosters()).some((r) => r.classId === 'a.xlsx' && r.names.includes('Santos, Maria'))` is true.
- `remove forgets the file` — after open `[a, b]` and Remove on the first, `saved.has('a.xlsx')` is false.
- `files still open when storage is unavailable` — `storageFails = true`; open `[a]`; roster loads.
- `restored records ask to reconnect, then read` — `saved.set('a.xlsx', a)`; `await restoreWorkbooks(); render();` expect text `Reconnect class records` and roster empty; give `a` a `requestPermission = async () => 'granted'`; click it; wait for roster length > 0 and the button gone.
- `declining permission keeps the record and says so` — as above with `requestPermission = async () => 'denied'`; expect `state.workbooks` length 1 and text containing `a.xlsx` and `permission was not given`.
- `a moved file warns after reconnect` — restored `a` with `requestPermission` granted and `getFile = async () => { throw new DOMException('gone', 'NotFoundError'); }`; after click, text contains `a.xlsx: gone`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/ui/workbook.test.ts`
Expected: the new tests FAIL; the existing ones still PASS.

- [ ] **Step 3: Implement** `restoreWorkbooks`, `openRecords`, Remove/Reconnect in the picker, and the `main.ts` call.

- [ ] **Step 4: Run the whole suite**

Run: `npx vitest run && npx tsc --noEmit`
Expected: all PASS (Review, Class record, Class list, Bonus and Online exam tests use the picker and must still pass).

- [ ] **Step 5: Commit**

```bash
git add src/ui/state.ts src/ui/workbook.ts src/ui/workbook.test.ts src/main.ts
git commit -m "feat: class records open once and are remembered, with Reconnect"
```

---

### Task 3: Attendance opens class records through the shared list

**Files:**
- Modify: `src/ui/screens/attendance.ts`
- Test: `src/ui/screens/attendance.test.ts`

**Interfaces:**
- Consumes: Task 2's `openRecords(): Promise<string[]>` and `canWriteFiles()` from `src/excel/fileAccess.ts`.

When `canWriteFiles()`, the "Add or refresh a class list" line holds a button **Open class records** instead of the file input. Its click runs (through the screen's `run` queue) `openRecords()`; if names came back, `chosen.classId` = the first and `message` = `Class list of ${name} is ready.` (one file) or `${n} class lists are ready.` (several). Errors with name `AbortError` are ignored. Without the API, the current input and `addClass` stay exactly as they are. The intro line `Start by choosing your class record file…` is unchanged.

- [ ] **Step 1: Write the failing tests** (mock `../../store/files` as in Task 2 so `fakeFile` handles are not stored)

- `on a computer, opening a class record in attendance also puts it on the class record list` — `window.showOpenFilePicker = async () => [await record('a.xlsx', 'Cruz, Ana')]` (copy the `record` helper from `workbook.test.ts`); mount; click `Open class records`; wait for `li[data-student="Cruz, Ana"]`; expect `state.workbooks.map((w) => w.name)` toEqual `['a.xlsx']`. Delete `window.showOpenFilePicker` afterwards.
- `without the file API, attendance keeps the plain upload` — `delete window.showOpenFilePicker`; mount; `el.querySelector('input[name="class-list"]')` is not null and no `Open class records` button.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/ui/screens/attendance.test.ts`
Expected: the first new test FAILS (no button); existing tests PASS.

- [ ] **Step 3: Implement** the button branch in `attendance.ts`.

- [ ] **Step 4: Run the whole suite and the build**

Run: `npx vitest run && npm run build`
Expected: all PASS, build succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/ui/screens/attendance.ts src/ui/screens/attendance.test.ts
git commit -m "feat: attendance opens class records onto the shared list"
```
