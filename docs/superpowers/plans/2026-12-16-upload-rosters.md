# Upload rosters for grading — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the Review screen assign student names from a roster the teacher uploaded earlier, persisted on-device, when no live class record is open.

**Architecture:** The Attendance screen already uploads an `.xlsx`, parses it with `readRoster`, and saves names per class+term into the on-device `rosters` store. Lift that upload step into a shared helper, then have Review fall back to those saved rosters (chosen with a class + term dropdown, defaulting to the most-recently picked, remembered in `localStorage`) and offer the same upload control. When a class record is open, it still wins.

**Tech Stack:** TypeScript, vanilla DOM via `h()`, IndexedDB via `src/store/db.ts`, ExcelJS/JSZip parsing (unchanged), Vitest + jsdom + `fake-indexeddb`.

**Spec:** `docs/superpowers/specs/2026-12-16-upload-rosters-design.md`

## Global Constraints

- No new dependencies, no new roster format, no cross-device sync.
- Writing scores back is unchanged and out of scope.
- Saved rosters use the existing `rosters` store and `Roster` type (`{ classId; term; names }` — `src/attendance.ts`); do not add fields to it.
- Per-teacher `localStorage` keys go through `scoped()` (`src/store/profile.ts`).
- Follow the existing `h()` DOM style and the `workbook.ts` / `attendance.ts` picker patterns.

## Review Focus

- **A class record is open:** its roster must take precedence; saved rosters are ignored. → Task 2, step 1.
- **Nothing uploaded and no record open:** the name box is disabled with guidance, not blank or broken. → Task 2, step 1.
- **Remembered selection names a class/term no longer in the store** (roster since removed): fall back to the first available, don't render an empty box. → Task 2, step 6.
- **Uploaded file has no names in any term:** report "none found" and leave the current selection unchanged (`found === 0`). → Task 1, step 1.
- **Selected class+term has an empty names list** (that term's sheet blank): box disabled for that term, no crash. → Task 2, step 6.

---

### Task 1: Shared `importRoster` helper

Lift Attendance's upload/parse/save into one reusable function so Review and Attendance share exactly one path.

**Files:**
- Modify: `src/store/records.ts`
- Modify: `src/ui/screens/attendance.ts`
- Test: `src/store/records.test.ts`

**Interfaces:**
- Consumes: `readRoster(buf, term)` and `TERMS` from `src/excel/classRecord.ts`; existing `saveRoster(r: Roster)` / `allRosters()` in this file.
- Produces: `importRoster(file: File): Promise<{ classId: string; found: number }>` — reads the file once, saves the names of every term that has any (keyed by `file.name` + term), and returns `classId = file.name` and `found` = count of terms saved.

- [ ] **Step 1: Write the failing test** in `src/store/records.test.ts`

Reuse the real template fixture the way `src/excel/classRecord.test.ts` does (`readFileSync('test/fixtures/Class Record Template.xlsx')`, patched so `prelim` B8/B9 hold two names). Build a `File` from those bytes (`new File([bytes], 'Grade 7.xlsx')`).

```ts
test('importRoster saves the names of each named term and reports the class', async () => {
  const file = new File([namedTemplateBytes], 'Grade 7.xlsx');
  const { classId, found } = await importRoster(file);
  expect(classId).toBe('Grade 7.xlsx');
  expect(found).toBeGreaterThan(0);
  const saved = (await allRosters()).filter((r) => r.classId === 'Grade 7.xlsx');
  expect(saved.find((r) => r.term === 'prelim')!.names).toEqual(['Dela Cruz, Juan', 'Santos, Maria']);
});

test('importRoster reports found 0 and saves nothing when no term has names', async () => {
  const { found } = await importRoster(new File([blankTemplateBytes], 'Empty.xlsx'));
  expect(found).toBe(0);
  expect((await allRosters()).some((r) => r.classId === 'Empty.xlsx')).toBe(false);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- records.test`
Expected: FAIL — `importRoster` is not exported.

- [ ] **Step 3: Implement `importRoster(file: File): Promise<{ classId: string; found: number }>` in `src/store/records.ts`**

Body is the logic currently inside Attendance's `addClass` (`src/ui/screens/attendance.ts:32`), minus the UI: `const buf = await file.arrayBuffer()`, loop `TERMS`, `readRoster(buf, term).then(r => r.map(s => s.name)).catch(() => [])`, skip empty, `saveRoster({ classId: file.name, term, names })`, count. Add `TERMS, readRoster` to the existing `../excel/classRecord` import.

- [ ] **Step 4: Replace the body of `addClass` in `src/ui/screens/attendance.ts` with a call to `importRoster`**

```ts
const addClass = async (file: File) => {
  const { classId, found } = await importRoster(file);
  if (found) chosen.classId = classId;
  message = found ? `Class list of ${classId} is ready.` : `No student names found in column B of ${classId}.`;
};
```
Add `importRoster` to the existing `../../store/records` import; drop the now-unused `readRoster`/`TERMS` imports only if nothing else in the file uses them.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npm test -- records.test attendance`
Expected: PASS (Attendance behavior unchanged).

- [ ] **Step 6: Commit**

```bash
git add src/store/records.ts src/ui/screens/attendance.ts src/store/records.test.ts
git commit -m "refactor: shared importRoster helper for roster uploads"
```

---

### Task 2: Review falls back to saved rosters

Make Review usable with no class record open: pick names from a saved roster, choose which with a class + term dropdown defaulting to the most recent, and upload one in place.

**Files:**
- Modify: `src/ui/screens/review.ts`
- Test: `src/ui/screens/review.test.ts`

**Interfaces:**
- Consumes: `allRosters()`, `importRoster(file)` from `src/store/records.ts`; `scoped()` from `src/store/profile.ts`; `TERMS`, `type Term` from `src/excel/classRecord.ts`; `type Roster` from `src/attendance.ts`.
- Produces: no new exports. Persists the chosen roster under `scoped('grade-roster')` as JSON `[classId, term]`.

**Behavior (fills the choices the tests pin):**
- Name source in `assign` (`review.ts:216`): `const open = state.workbooks.flatMap((w) => w.roster.map((r) => r.name)); const names = open.length ? open : selectedNames();` where `selectedNames()` returns the `names` of the saved roster matching the current selection, else `[]`.
- Saved rosters are loaded once on mount (`allRosters()`), held in a closure variable, then `redraw()` runs again. Keep `redraw()` synchronous; only the initial load is async (mirror `attendance.ts`).
- Selection `{ classId, term }`: initialised from `scoped('grade-roster')`; if that pair is absent from the loaded rosters, fall back to the first roster's `classId` and the first `term` of `TERMS` that has names for it. Written back to `localStorage` on every upload and dropdown change.
- A roster picker renders only when `!state.workbooks.length`: a `<input type="file" accept=".xlsx">` (on change → `importRoster`, then set selection to that class + its first named term, redraw), a class `<select name="roster-class">` of the distinct `classId`s, and a term `<select name="roster-term">` of `TERMS`.
- Empty-state placeholder when `!names.length`: `'Open or upload a class record first'` (was `'Open the class record first'`).

- [ ] **Step 1: Write the failing tests** in `src/ui/screens/review.test.ts`

New block "review screen without an open record" — `beforeEach` as the existing suite but `state.workbooks = []`, and seed the store: `await saveRoster({ classId: 'Grade 7.xlsx', term: 'prelim', names: ['Santos, Maria', 'Santos, Mario'] })`.

```ts
test('suggests names from a saved roster when no record is open', async () => {
  const el = mount();
  const one = () => cards(el)[0];
  await vi.waitFor(() => expect(one().querySelector('input[type="search"]')!.disabled).toBe(false));
  type(one(), 'santos');
  expect(suggestions(one()).map((b) => b.textContent)).toEqual(['Santos, Maria', 'Santos, Mario']);
});

test('an open record takes precedence over saved rosters', async () => {
  state.workbooks = [{ handle: {} as FileSystemFileHandle, name: 'record.xlsx', term: 'prelim',
    roster: [{ row: 8, name: 'Cruz, Ana' }] }];
  const [one] = cards(mount());
  type(one, 'a'); // matches Ana, not the saved Santos names
  expect(suggestions(one).map((b) => b.textContent)).toEqual(['Cruz, Ana']);
});

test('the name box is disabled with guidance when nothing is uploaded and no record is open', async () => {
  for (const r of await allRosters()) await del('rosters', JSON.stringify([r.classId, r.term]));
  const [one] = cards(mount());
  const box = one.querySelector<HTMLInputElement>('input[type="search"]')!;
  expect(box.disabled).toBe(true);
  expect(box.placeholder).toContain('upload');
});
```
(Import `saveRoster`, `allRosters` from `../../store/records`, `del` from `../../store/db`.)

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- review.test`
Expected: FAIL — Review ignores saved rosters; box stays disabled / placeholder lacks "upload".

- [ ] **Step 3: Implement the saved-roster name source and async load in `src/ui/screens/review.ts`**

Add the imports from the Interfaces block. Add closure `let saved: Roster[] = []` and a `selection` object seeded from `scoped('grade-roster')`. Change the mount tail to load `allRosters()` into `saved` then `redraw()` (keep the immediate `redraw()` too). Change `assign`'s `names` to the `open.length ? open : selectedNames()` form and update the placeholder string.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- review.test`
Expected: PASS for the three Step 1 tests.

- [ ] **Step 5: Write the failing tests for the picker and most-recent default**

```ts
test('the class and term dropdowns pick which saved roster feeds names', async () => {
  await saveRoster({ classId: 'Grade 8.xlsx', term: 'midterm', names: ['Reyes, Ben'] });
  const el = mount();
  await vi.waitFor(() => expect(el.querySelector('select[name="roster-class"]')).toBeTruthy());
  const cls = el.querySelector<HTMLSelectElement>('select[name="roster-class"]')!;
  const term = el.querySelector<HTMLSelectElement>('select[name="roster-term"]')!;
  cls.value = 'Grade 8.xlsx'; cls.dispatchEvent(new Event('change'));
  term.value = 'midterm'; term.dispatchEvent(new Event('change'));
  type(cards(el)[0], 'reyes');
  expect(suggestions(cards(el)[0]).map((b) => b.textContent)).toEqual(['Reyes, Ben']);
});

test('the remembered selection is preselected, and falls back when it is gone', async () => {
  localStorage.setItem(scoped('grade-roster'), JSON.stringify(['Gone.xlsx', 'final']));
  const el = mount();
  await vi.waitFor(() => expect(cards(el)[0].querySelector('input[type="search"]')!.disabled).toBe(false));
  type(cards(el)[0], 'santos'); // falls back to the only saved roster, Grade 7 prelim
  expect(suggestions(cards(el)[0]).length).toBe(2);
});
```
(Import `scoped` from `../../store/profile`.)

- [ ] **Step 6: Implement the roster picker and selection memory in `src/ui/screens/review.ts`**

Render the picker (file input + `select[name="roster-class"]` + `select[name="roster-term"]`) when `!state.workbooks.length`, after `workbookPicker`. On class/term change, update `selection`, persist to `scoped('grade-roster')`, `redraw()`. On file change, `await importRoster(file)`, set `selection` to that class + its first `TERMS` entry with names, reload `saved`, persist, `redraw()`. `selectedNames()` resolves `selection` against `saved`, falling back to the first roster + its first named term when the remembered pair is absent.

- [ ] **Step 7: Run the whole review suite**

Run: `npm test -- review.test`
Expected: PASS (all old and new tests).

- [ ] **Step 8: Commit**

```bash
git add src/ui/screens/review.ts src/ui/screens/review.test.ts
git commit -m "feat: Review assigns names from an uploaded roster when no record is open"
```

---

### Final verification

- [ ] Run `npm test` and `npm run build` (or the repo's typecheck+build script); expect all green.
