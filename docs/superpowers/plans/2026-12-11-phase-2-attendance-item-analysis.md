# Phase 2: Attendance Bonus and Item Analysis Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record attendance on phone or laptop, add its points as a bonus on quiz and exam scores in the class record, and show item analysis for a scanned quiz.

**Architecture:** Same client-only PWA. Rules live in three pure modules (`attendance`, `bonus`, `analysis`) tested without a browser; data lives in new IndexedDB stores; three new screens follow the existing `Screen` pattern; the class record is still changed only through `writeScores` and `saveWorkbookWithBackup`.

**Tech Stack:** TypeScript, Vite, vitest (jsdom, fake-indexeddb), ExcelJS, JSZip. **No new dependencies.**

**Spec:** `docs/superpowers/specs/2026-12-11-phase-2-attendance-item-analysis-design.md`

## Global Constraints

- Points: present 2, late 1, absent 0. Unmarked earns 0.
- Bonus columns: C, D, E, F, G, S only. Points are used only in the term they were earned.
- Never above the column maximum; never change a formula, row 7, or the sheet's structure.
- The bonus record is saved only after the class record file is saved.
- A class is identified by the class record's file name. Students are matched with `normalizeName`.
- Build elements with `h()` so names and file names are never parsed as HTML.
- Existing `keys` and `mappings` data must survive the database upgrade.
- Works offline. No server, no running cost.
- `npm test` needs `test/fixtures/Class Record Template.xlsx` (present, git-ignored). Type-check: `npx tsc --noEmit`.
- Commit only the files of the task. Leave `dist.zip` untracked.

## Review Focus

1. Roll call before 8 a.m. in UTC+8: the date must be the local day (Task 1 test).
2. A meeting taken on the wrong date: it can be deleted and its points disappear (Task 2 test).
3. A name typed with different case or spacing in the class record later: points still follow the student (Task 1 test).
4. The wrong file opened as attendance (the `.xlsx`, random JSON): clear message, nothing changed (Task 3 test).
5. The backup dialog cancelled during a bonus run: no score written, no points marked used (Task 5 test).

---

### Task 1: Attendance rules and storage

**Files:**
- Create: `src/attendance.ts`, `src/attendance.test.ts`, `src/store/records.ts`, `src/store/records.test.ts`, `src/store/upgrade.test.ts`
- Modify: `src/store/db.ts`

**Interfaces:**
- Consumes: `Term`, `TargetCol`, `normalizeName` from `src/excel/classRecord`.
- Produces:

```ts
// src/attendance.ts
export type Status = 'P' | 'L' | 'A';
export const POINTS: Record<Status, number>; // { P: 2, L: 1, A: 0 }
export type Meeting = { classId: string; term: Term; date: string; marks: Record<string, Status> }; // marks keyed by normalizeName(student)
export type Roster = { classId: string; term: Term; names: string[] };
export function localDate(at?: Date): string; // YYYY-MM-DD in local time
export function pointsEarned(meetings: Meeting[], classId: string, term: Term, name: string): number;

// src/store/records.ts
export type BonusEntry = { classId: string; term: Term; col: TargetCol; student: string; base: number; bonus: number; written: number }; // student is normalized
export function saveRoster(r: Roster): Promise<void>;
export function allRosters(): Promise<Roster[]>;
export function saveMeeting(m: Meeting): Promise<void>;
export function deleteMeeting(m: Pick<Meeting, 'classId' | 'term' | 'date'>): Promise<void>;
export function allMeetings(): Promise<Meeting[]>;
export function saveBonuses(keep: BonusEntry[], drop: Pick<BonusEntry, 'classId' | 'term' | 'col' | 'student'>[]): Promise<void>;
export function allBonuses(): Promise<BonusEntry[]>;
export function markBackedUp(): void;
export function backupStatus(): { last: string | null; stale: boolean }; // stale: changed since last backup
```

- [ ] **Step 1: Write the failing tests**

```ts
// src/attendance.test.ts
const m = (date: string, marks: Meeting['marks'], term: Term = 'prelim'): Meeting => ({ classId: 'a.xlsx', term, date, marks });

test('adds 2 for present, 1 for late, 0 for absent, within one class and term', () => {
  const meetings = [m('2026-12-01', { 'cruz, ana': 'P' }), m('2026-12-02', { 'cruz, ana': 'L' }),
    m('2026-12-03', { 'cruz, ana': 'A' }), m('2026-12-04', {}), m('2027-01-05', { 'cruz, ana': 'P' }, 'midterm')];
  expect(pointsEarned(meetings, 'a.xlsx', 'prelim', '  CRUZ,   Ana ')).toBe(3);
  expect(pointsEarned(meetings, 'b.xlsx', 'prelim', 'Cruz, Ana')).toBe(0);
});

test('the date is the local day, not the UTC day', () => {
  expect(localDate(new Date(2026, 11, 11, 0, 30))).toBe('2026-12-11');
});
```

```ts
// src/store/records.test.ts  (import 'fake-indexeddb/auto' first)
test('saving the same class, term and date replaces the meeting; delete removes it', async () => {
  const m = { classId: 'a.xlsx', term: 'prelim' as const, date: '2026-12-01', marks: { x: 'P' as const } };
  await saveMeeting(m);
  await saveMeeting({ ...m, marks: { x: 'L' } });
  expect(await allMeetings()).toEqual([{ ...m, marks: { x: 'L' } }]);
  await deleteMeeting(m);
  expect(await allMeetings()).toEqual([]);
});
```

```ts
// src/store/upgrade.test.ts: its own file, so nothing has opened the database yet
import 'fake-indexeddb/auto';

test('upgrading from the Phase 1 database keeps answer keys', async () => {
  await new Promise<void>((done) => {
    const req = indexedDB.open('omr-grader', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('keys');
      req.result.createObjectStore('mappings');
    };
    req.onsuccess = () => {
      const tx = req.result.transaction('keys', 'readwrite');
      tx.objectStore('keys').put(['A'], 'Old');
      tx.oncomplete = () => (req.result.close(), done());
    };
  });
  const { loadKey } = await import('./mapping');
  const { allMeetings } = await import('./records');
  expect(await loadKey('Old')).toEqual(['A']);
  expect(await allMeetings()).toEqual([]);
});
```

- [ ] **Step 2:** Run `npx vitest run src/attendance.test.ts src/store`. Expected: FAIL (modules missing).
- [ ] **Step 3:** Implement. In `db.ts`: version 2; `Store` adds `'rosters' | 'meetings' | 'bonuses' | 'analyses'`; `onupgradeneeded` creates only the stores not in `objectStoreNames`; `onblocked` rejects with "Close the app's other tabs and reload"; add `del(store, key)` and `getAll<T>(store)`. Record keys are `JSON.stringify` of `[classId, term]`, `[classId, term, date]`, `[classId, term, col, student]`. `saveMeeting`, `deleteMeeting` and `saveBonuses` stamp a "changed" time through `globalThis.localStorage?.` (node tests have none).
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat: attendance rules and local records`.

---

### Task 2: Attendance screen

**Files:**
- Create: `src/ui/screens/attendance.ts`, `src/ui/screens/attendance.test.ts`
- Modify: `src/ui/nav.ts`, `src/ui/app.ts`, `src/ui/app.test.ts`, `src/style.css`

**Interfaces:**
- Consumes: Task 1; `readRoster`, `TERMS`.
- Produces: `export const attendanceScreen: Screen`; route `['attendance', 'Attendance']` after `write`.

- [ ] **Step 1: Write the failing test** (jsdom + fake-indexeddb). Seed `saveRoster({ classId: 'a.xlsx', term: 'prelim', names: ['Cruz, Ana', 'Reyes, Ben'] })`, mount, wait for the rows, then:

```ts
const row = (n: string) => el.querySelector(`li[data-student="${n}"]`)!;
const tap = (n: string, t: string) => [...row(n).querySelectorAll('button')].find((b) => b.textContent === t)!.click();
const click = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === t)!.click();

tap('Cruz, Ana', 'L');
await vi.waitFor(async () => expect((await allMeetings())[0].marks).toEqual({ 'cruz, ana': 'L' }));
click('Mark the rest present'); // fills only the unmarked
await vi.waitFor(async () => expect((await allMeetings())[0].marks).toEqual({ 'cruz, ana': 'L', 'reyes, ben': 'P' }));
await vi.waitFor(() => expect(el.textContent).toContain('0 unmarked'));
tap('Reyes, Ben', 'P'); // tapping the pressed button again clears it
await vi.waitFor(() => expect(el.textContent).toContain('1 unmarked'));
window.confirm = () => true;
click('Delete this meeting');
await vi.waitFor(async () => expect(await allMeetings()).toEqual([]));
await vi.waitFor(() => expect(row('Cruz, Ana').textContent).toContain('0 pts'));
```

Update `app.test.ts` expected hrefs and `test.each` list with `attendance`.

- [ ] **Step 2:** Run `npx vitest run src/ui`. Expected: FAIL.
- [ ] **Step 3:** Implement. Controls: `<input type="file" accept=".xlsx">` labelled "Add or refresh a class list" (reads every term with `readRoster`, skips terms whose sheet is missing, saves non-empty rosters, `classId = file.name`); `select[name=class]`, `select[name=term]`, `input[name=date][type=date]` defaulting to `localDate()`. Each `li` shows the name, buttons `P` `L` `A` with `aria-pressed` and `aria-label` ("Present: Cruz, Ana"), and "`N` pts" for the term. Show "`N` unmarked". A meeting with no marks left is deleted rather than saved empty. A failed save shows a `.warn`, never a silent tap. Roll buttons at least 44px square (`.roll button` in `style.css`).
- [ ] **Step 4:** Run `npx vitest run src/ui` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: attendance roll call screen`.

---

### Task 3: Send, open and back up attendance

**Files:**
- Create: `src/attendanceFile.ts`, `src/attendanceFile.test.ts`
- Modify: `src/ui/screens/attendance.ts`, `src/ui/screens/attendance.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:

```ts
export type AttendanceFile = { app: 'omr-attendance'; version: 1; rosters: Roster[]; meetings: Meeting[]; bonuses: BonusEntry[] };
export type Conflict = { classId: string; term: Term; date: string; student: string; mine: Status; theirs: Status };
export function parseAttendanceFile(text: string): AttendanceFile; // throws Error('This is not an attendance file from this app') on anything invalid
export function mergeMeetings(mine: Meeting[], theirs: Meeting[]): { changed: Meeting[]; conflicts: Conflict[] }; // changed keeps mine on conflicts
```

- [ ] **Step 1: Write the failing tests**

```ts
const m = (date: string, marks: Meeting['marks']): Meeting => ({ classId: 'a.xlsx', term: 'prelim', date, marks });

test('refuses anything that is not a valid attendance file', () => {
  const bad = ['PK\u0003\u0004', '{}', 'null', JSON.stringify({ app: 'omr-attendance', version: 1, rosters: [], bonuses: [],
    meetings: [{ classId: 'a', term: 'prelim', date: '2026-12-01', marks: { x: 'Z' } }] })];
  for (const text of bad) expect(() => parseAttendanceFile(text)).toThrow('not an attendance file');
});

test('merging twice changes nothing, and disagreements are reported, not overwritten', () => {
  const mine = [m('2026-12-01', { a: 'P' })];
  const theirs = [m('2026-12-01', { a: 'A', b: 'L' }), m('2026-12-02', { a: 'P' })];
  const first = mergeMeetings(mine, theirs);
  expect(first.changed).toEqual([m('2026-12-01', { a: 'P', b: 'L' }), m('2026-12-02', { a: 'P' })]);
  expect(first.conflicts).toEqual([{ classId: 'a.xlsx', term: 'prelim', date: '2026-12-01', student: 'a', mine: 'P', theirs: 'A' }]);
  expect(mergeMeetings(first.changed, theirs).changed).toEqual([]);
});
```

- [ ] **Step 2:** Run `npx vitest run src/attendanceFile.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the two functions. Validate every field's type (term in `TERMS`, date `^\d{4}-\d{2}-\d{2}$`, status one of `P L A`, bonus numbers integers of 0 or more, `col` in C–G or S); reject text over 5 MB; rebuild objects field by field (`Object.fromEntries` for `marks`).
- [ ] **Step 4:** Run it again. Expected: PASS.
- [ ] **Step 5: Write the failing screen test:** with only `a.xlsx` known, feed `input[name=attendance-file]` a `File` whose class is `phone.xlsx`; expect `select[name=into]` offering `a.xlsx` and "Add as phone.xlsx"; choose `a.xlsx`, click "Merge", expect the meeting saved under `a.xlsx` and a marked name that is not on that roster shown on screen. Then feed `new File(['junk'], 'x.txt')`; expect "not an attendance file" and `allMeetings()` unchanged.
- [ ] **Step 6:** Implement three controls:
  - **Send attendance:** the selected class's rosters and meetings as `attendance <class> <localDate()>.txt` (`text/plain`, because phones refuse to share `.json`). Use `navigator.share({ files })` when `navigator.canShare?.({ files })`, otherwise a download link.
  - **Open attendance file** (`input[name=attendance-file]`, accept `.txt,.json`): ask which class only when the file's class is unknown here; merge meetings; add rosters and bonus entries only where this device has none; list names not on the roster; for each conflict show a `select` (keep mine / use file) and an "Apply choices" button.
  - **Save backup:** same format with every class, downloaded as `attendance backup <localDate()>.txt`, then `markBackedUp()`. Show "Last backup: …" and, when `backupStatus().stale`, a `.warn` "Attendance has changed since the last backup."
- [ ] **Step 7:** Run `npx vitest run src/ui src/attendanceFile.test.ts` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 8:** Commit `feat: send, merge and back up attendance`.

---

### Task 4: Bonus rules and column reading

**Files:**
- Create: `src/bonus.ts`, `src/bonus.test.ts`
- Modify: `src/excel/classRecord.ts`, `src/excel/classRecord.test.ts`

**Interfaces:**
- Consumes: `BonusEntry` (Task 1), `WriteItem`.
- Produces:

```ts
// classRecord.ts
export type CellValue = number | string | null; // a formula cell is the string '=' + formula
export function columnCells(buf: ArrayBuffer, term: Term, col: TargetCol): Promise<{ max: number | null; cells: { name: string; value: CellValue }[] }>;
// writeScores gains a sixth parameter: keepMax = false. When true, row 7 is left untouched.

// bonus.ts
export const BONUS_COLS: TargetCol[]; // ['C','D','E','F','G','S']
export type BonusRow = { name: string; current: CellValue; left: number; bonus: number; written: number | null;
  base: number | null; status: 'ok' | 'no-score' | 'not-whole' | 'over-max' | 'changed' | 'duplicate' };
export function planBonus(input: { cells: { name: string; value: CellValue }[]; max: number; col: TargetCol;
  limit: number | null; earned: (name: string) => number; entries: BonusEntry[]; // this class and term, every column
  fresh?: Set<string> }): BonusRow[];
export function applyPlan(rows: BonusRow[], where: { classId: string; term: Term; col: TargetCol }):
  { items: WriteItem[]; keep: BonusEntry[]; drop: Pick<BonusEntry, 'classId' | 'term' | 'col' | 'student'>[] };
```

Rules for `planBonus`:
- `left` = earned − bonuses recorded for this student in the **other** columns (may be negative).
- If an entry exists for this column: when `current === entry.written`, `base = entry.base`; otherwise status `changed`, unless the name is in `fresh`, which makes `base = current`.
- With no entry, `base = current`.
- Empty or text: `no-score`. Non-integer: `not-whole`. Base below 0 or above max: `over-max`. Two rows with the same normalized name: `duplicate`.
- `bonus = max(0, min(left, max − base, limit ?? Infinity))`, `written = base + bonus`. Skipped rows have `bonus` 0 and `written` null.

`applyPlan`, over `ok` rows only: `items` where `written !== current`; `keep` where `bonus > 0`; `drop` where `bonus === 0`.

- [ ] **Step 1: Write the failing tests**

```ts
const cells = [{ name: 'Cruz, Ana', value: 38 }, { name: 'Reyes, Ben', value: 48 }, { name: 'Dela, Cy', value: null }];
const earned = (n: string) => ({ 'Cruz, Ana': 11, 'Reyes, Ben': 8, 'Dela, Cy': 9 })[n]!;
const where = { classId: 'a.xlsx', term: 'prelim' as const, col: 'S' as const };
const plan = (o = {}) => planBonus({ cells, max: 50, col: 'S', limit: null, earned, entries: [], ...o });

test('gives as many points as fit under the maximum', () => {
  expect(plan().map((r) => [r.status, r.left, r.bonus, r.written])).toEqual([
    ['ok', 11, 11, 49], ['ok', 8, 2, 50], ['no-score', 9, 0, null]]);
});

test('running it again changes nothing, and a limit of 0 gives the points back', () => {
  const first = applyPlan(plan(), where);
  const after = [{ ...cells[0], value: 49 }, { ...cells[1], value: 50 }, cells[2]];
  const again = applyPlan(plan({ cells: after, entries: first.keep }), where);
  expect(again.items).toEqual([]);
  expect(again.keep).toEqual(first.keep);
  const undo = applyPlan(plan({ cells: after, entries: first.keep, limit: 0 }), where);
  expect(undo.items).toEqual([{ name: 'Cruz, Ana', score: 38 }, { name: 'Reyes, Ben', score: 48 }]);
  expect(undo.drop.map((d) => d.student)).toEqual(['cruz, ana', 'reyes, ben']);
});

test('a score edited since the bonus is skipped until marked fresh', () => {
  const entries = applyPlan(plan(), where).keep;
  const edited = [{ ...cells[0], value: 45 }];
  expect(plan({ cells: edited, entries })[0].status).toBe('changed');
  expect(plan({ cells: edited, entries, fresh: new Set(['Cruz, Ana']) })[0]).toMatchObject({ base: 45, bonus: 5, written: 50 });
});

test('points used in another column are not available again', () => {
  const entries = [{ ...where, col: 'C' as const, student: 'cruz, ana', base: 10, bonus: 9, written: 19 }];
  expect(plan({ entries })[0]).toMatchObject({ left: 2, bonus: 2 });
});

test('skips fractions, formulas, over-maximum scores and shared names', () => {
  const odd = [{ name: 'a', value: 17.5 }, { name: 'b', value: '=1+1' }, { name: 'c', value: 60 }, { name: 'd', value: 1 }, { name: 'D', value: 2 }];
  expect(plan({ cells: odd, earned: () => 5 }).map((r) => r.status)).toEqual(['not-whole', 'no-score', 'over-max', 'duplicate', 'duplicate']);
});
```

In `classRecord.test.ts`:

```ts
test('reads a column and can write it without touching row 7', async () => {
  const noted = await patchPrelim(template, { C9: 'INC', C10: '=1+1' });
  const info = await columnCells(noted, 'prelim', 'C');
  expect(info.max).toBeNull();
  expect(info.cells.slice(0, 3).map((c) => c.value)).toEqual([null, 'INC', '=1+1']);
  const first = (await writeScores(template, 'prelim', 'C', 50, [juan])).bytes;
  const { bytes } = await writeScores(toBuffer(first), 'prelim', 'C', 99, [{ ...juan, score: 46 }], true);
  const ws = (await open(bytes)).getWorksheet('prelim')!;
  expect([ws.getCell('C7').value, ws.getCell('C8').value]).toEqual([50, 46]);
});
```

- [ ] **Step 2:** Run `npx vitest run src/bonus.test.ts src/excel`. Expected: FAIL.
- [ ] **Step 3:** Implement. `columnCells.max` is the number in row 7, or a formula's cached numeric result, else `null`.
- [ ] **Step 4:** Run it again and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: attendance bonus rules`.

---

### Task 5: Bonus screen

**Files:**
- Create: `src/ui/screens/bonus.ts`, `src/ui/screens/bonus.test.ts`, `src/ui/testFiles.ts`
- Modify: `src/ui/screens/write.ts`, `src/ui/screens/write.test.ts`, `src/ui/nav.ts`, `src/ui/app.ts`, `src/ui/app.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 4; `workbookPicker`, `saveWorkbookWithBackup`, `state.workbook`.
- Produces: `export const bonusScreen: Screen`; route `['bonus', 'Bonus']` after `attendance`.

- [ ] **Step 1:** Move `fakeFile(name, bytes)` from `write.test.ts` to `src/ui/testFiles.ts` and import it in both tests.
- [ ] **Step 2: Write the failing test.** As in `write.test.ts`: a template copy with "Santos, Maria" in `prelim!B8`, then `writeScores(…, 'prelim', 'S', 50, [{ name: 'Santos, Maria', score: 38 }])`. Save three prelim meetings marking `santos, maria` present for class `record.xlsx`. Mount, set `select[name=column]` to `S` and dispatch `change`, then:
  - the preview row shows `38`, `6`, `+6`, `44`;
  - with `showSaveFilePicker` throwing `new DOMException('', 'AbortError')`: click `button.primary`, expect "Cancelled", `S8` still 38, `allBonuses()` empty;
  - with the picker working: click, expect `S8` 44, `S7` 50, one entry matching `{ base: 38, bonus: 6, written: 44 }`, backup bytes equal to the file before;
  - remount: `button.primary` is disabled and the text contains "Nothing to add";
  - then run the Phase 1 write screen over column S for that student and expect `allBonuses()` empty.
- [ ] **Step 3:** Run `npx vitest run src/ui`. Expected: FAIL.
- [ ] **Step 4:** Implement the screen: `workbookPicker`, `select[name=column]` over `BONUS_COLS`, `input[name=limit][type=number][min=0]` labelled "At most … points per student", a table (Name, Score, Points left, Bonus, Written), a reason on each skipped row, and a checkbox "Use current number as the score" on `changed` rows. Button "Back up and add bonus". Block with a `.warn` when `max` is `null`. Inside `saveWorkbookWithBackup`'s callback, rebuild the plan from `columnCells` of the file passed in, so an Excel edit made after the preview is not overwritten; call `writeScores(…, true)`. Only after the save resolves, call `saveBonuses`, leaving out names in `unmatched`. If `saveBonuses` fails, say "Scores were written but the points could not be recorded. Do not run this again; restore the backup file." Show the Task 3 stale-backup warning here too.
- [ ] **Step 5:** In `write.ts`, after a successful write, call `saveBonuses([], …)` to drop the entries for (`wb.name`, term, col, each written student).
- [ ] **Step 6:** Run `npx vitest run src/ui` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 7:** Commit `feat: add attendance bonus to scores`.

---

### Task 6: Item analysis

**Files:**
- Create: `src/analysis.ts`, `src/analysis.test.ts`, `src/ui/screens/analysis.ts`, `src/ui/screens/analysis.test.ts`
- Modify: `src/store/records.ts`, `src/ui/nav.ts`, `src/ui/app.ts`, `src/ui/app.test.ts`, `src/style.css`

**Interfaces:**
- Consumes: `state`, `openFlags`, `Mark`.
- Produces:

```ts
// analysis.ts
export type ItemStat = { item: number; key: Mark; correct: number; // 0..1
  counts: { A: number; B: number; C: number; D: number; E: number; blank: number }; discrimination: number | null };
export function analyze(sheets: Mark[][], key: Mark[]): ItemStat[];
export function verdict(d: number): 'very good' | 'good' | 'marginal' | 'poor' | 'check the key';
export function toCsv(stats: ItemStat[]): string; // header: Item,Key,Correct %,A,B,C,D,E,Blank,Discrimination,Verdict,Reteach
// records.ts
export type Analysis = { title: string; section: string; date: string; key: Mark[]; answers: Mark[][] };
export function saveAnalysis(a: Analysis): Promise<void>; // replaces the same title + section
export function allAnalyses(): Promise<Analysis[]>;
export function deleteAnalysis(a: Pick<Analysis, 'title' | 'section'>): Promise<void>;
```

`discrimination`: `null` under 10 sheets. Otherwise group size `Math.round(0.27 * n)`; sort sheets by total score descending, ties by `answers.join()`, so scan order does not matter; D = (correct in top group − correct in bottom group) / group size, rounded to 2 decimals.

- [ ] **Step 1: Write the failing tests**

```ts
const sheets: Mark[][] = [...Array(3).fill(['A', 'B']), ...Array(4).fill(['A', 'C']), ...Array(3).fill(['D', 'blank'])];

test('matches the hand-computed example', () => {
  const [one, two] = analyze(sheets, ['A', 'B']);
  expect(one).toMatchObject({ item: 1, correct: 0.7, discrimination: 1, counts: { A: 7, B: 0, C: 0, D: 3, E: 0, blank: 0 } });
  expect(two).toMatchObject({ correct: 0.3, discrimination: 1, counts: { B: 3, C: 4, blank: 3 } });
  expect(analyze([...sheets].reverse(), ['A', 'B'])).toEqual([one, two]);
});

test('needs 10 sheets for a discrimination index', () => {
  expect(analyze(sheets.slice(0, 9), ['A', 'B'])[0].discrimination).toBeNull();
});

test('labels the index', () => {
  expect([0.4, 0.39, 0.3, 0.2, 0.19, 0, -0.01].map(verdict)).toEqual(
    ['very good', 'good', 'good', 'marginal', 'poor', 'poor', 'check the key']);
});

test('csv marks items under 50% correct for reteaching', () => {
  const rows = toCsv(analyze(sheets, ['A', 'B'])).trim().split('\n');
  expect(rows[2]).toBe('2,B,30,0,3,4,0,0,3,1.00,very good,reteach');
});
```

Screen test: set `state.quiz` and ten `state.sheets` with one unsettled flag: the text mentions "Review" and there is no table. After `resolved.add`: a table with one row per item. Enter `input[name=section]`, click "Save results": `allAnalyses()` holds it, with no student names in it. Empty `state.sheets`: the saved entry can be opened from the list and deleted. Add `analysis` to `app.test.ts`.

- [ ] **Step 2:** Run `npx vitest run src/analysis.test.ts src/ui`. Expected: FAIL.
- [ ] **Step 3:** Implement. Route `['analysis', '6. Item analysis']` after `write`. Sheets with an `error` result are left out. "Save results" needs a section and asks `confirm` before replacing; until saved, show a `.warn` "Not saved yet: scans are lost when the app is closed." Items under 50% get "reteach"; a button toggles "Hardest first". "Print" calls `window.print()` (controls carry `.no-print`); "Save as spreadsheet (CSV)" downloads `<title> <section> item analysis.csv`. The table scrolls sideways on narrow screens.
- [ ] **Step 4:** Run `npx vitest run src/analysis.test.ts src/ui` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: item analysis screen`.

---

### Task 7: Whole-app check

**Files:**
- Modify: `docs/superpowers/plans/validation-checklist.md`, `vite.config.ts` (manifest `description` mentions attendance)

- [ ] **Step 1:** `npm test` and `npm run build`. Expected: all pass, `dist/` built.
- [ ] **Step 2:** In the built app, phone-sized viewport then desktop: add a class list from a copy of the fixture with names, take roll, save a backup, open that file again (nothing changes), add a bonus on a scratch copy, view an analysis. The console is clean and the new screens reload offline.
- [ ] **Step 3:** Add a "Phase 2" section to the checklist with the steps only the teacher can do: send attendance from the real phone to the laptop; run a bonus on a **copy** of the real class record and check grades in Excel; compare one item's analysis against the paper sheets. Record what was checked by machine.
- [ ] **Step 4:** Commit `docs: phase 2 validation steps`. Do not push or publish; ask first.
