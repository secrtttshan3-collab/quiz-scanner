# Phase 3a: Answer-Key Bank and Set A/B Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grade two shuffled sets of a test from one key, and keep saved keys in a list.

**Architecture:** A Set B sheet's answers are put back into Set A order right after reading, so scoring, item analysis and the class record stay as they are. The set is a pre-filled bubble at the bottom of the form, defined in `src/geometry.ts`.

**Tech Stack:** TypeScript, Vite, Vitest (jsdom, fake-indexeddb, resvg), OpenCV.js, IndexedDB. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-11-phase-3a-key-bank-sets-design.md`

## Global Constraints

- `orderB[i]` is the 1-based Set A question printed as item `i + 1` of Set B.
- Two sets only. A quiz without `orderB` prints and reads exactly as today.
- Keys already stored as a bare `Mark[]` must still open.
- A sheet whose set cannot be read has `set === null`: no score shown, not written, not analysed.
- Tests: `npm test`. Type check and build: `npm run build`.

## Review Focus

1. Order pasted with newlines, semicolons or a trailing comma is accepted; any other text is refused with a message (Task 1).
2. Item count changed after the order was typed: save is refused (Task 4).
3. An old sheet with no set bubble scanned for a two-set quiz gets `set === null`, never "A" (Task 2).
4. Set changed after a flag was settled: the settled answer stays with the same printed item (Task 3).
5. A saved two-set quiz reopened shows its Set B box and order, so saving again does not drop Set B (Task 4).

---

### Task 1: Set order and key storage

**Files:**
- Create: `src/sets.ts`, `src/sets.test.ts`
- Modify: `src/store/mapping.ts`, `src/store/db.ts`, `src/ui/state.ts`, `src/ui/screens/key.ts` (new `loadKey` shape)
- Test: `src/sets.test.ts`, `src/store/mapping.test.ts` (create if absent), existing tests that call `saveKey`/`loadKey`

**Interfaces (produces):**
- `type SetId = 'A' | 'B'`
- `parseOrder(text: string, count: number): number[] | string` (string = message for the teacher)
- `toA(printed: number, set: SetId | null | undefined, orderB?: number[]): number` (0-based; unchanged unless set is `'B'`)
- `printedAt(a: number, set: SetId | null | undefined, orderB?: number[]): number` (inverse of `toA`)
- `type SavedKey = { key: AnswerKey; orderB?: number[] }`
- `saveKey(id: string, key: AnswerKey, orderB?: number[]): Promise<void>`; stores a bare array when there is no `orderB`
- `loadKey(id: string): Promise<SavedKey | undefined>`
- `listKeys(): Promise<(SavedKey & { id: string })[]>`, sorted by `id`
- `deleteKey(id: string): Promise<void>`
- `getAllKeys(store): Promise<IDBValidKey[]>` in `db.ts`
- `Quiz = { id: string; key: AnswerKey; orderB?: number[] }`

- [ ] **Step 1: Write the failing tests**

```ts
// src/sets.test.ts
test('reads an order typed in several ways', () => {
  expect(parseOrder('3, 1,2', 3)).toEqual([3, 1, 2]);
  expect(parseOrder('3\n1; 2,', 3)).toEqual([3, 1, 2]);
});
test('names what is wrong with an order', () => {
  expect(parseOrder('1, 1, 3', 3)).toBe('Set B order: missing 2; repeated 1.');
  expect(parseOrder('1, 2, 4', 3)).toBe('Set B order: missing 3; not an item number: 4.');
  expect(parseOrder('1, two, 3', 3)).toBe('Set B order: missing 2; not an item number: two.');
});
test('maps printed positions to Set A and back', () => {
  const order = [3, 1, 2];
  expect([0, 1, 2].map((p) => toA(p, 'B', order))).toEqual([2, 0, 1]);
  expect([0, 1, 2].map((a) => printedAt(a, 'B', order))).toEqual([1, 2, 0]);
  expect(toA(1, 'A', order)).toBe(1);
  expect(toA(1, null, order)).toBe(1);
});
// src/store/mapping.test.ts
test('opens a key stored as a bare list', async () => {
  await put('keys', 'Old', ['A', 'B']);
  expect(await loadKey('Old')).toEqual({ key: ['A', 'B'] });
});
test('keeps the Set B order, lists and deletes', async () => {
  await saveKey('Two', ['A', 'B'], [2, 1]);
  expect(await loadKey('Two')).toEqual({ key: ['A', 'B'], orderB: [2, 1] });
  expect((await listKeys()).map((k) => k.id)).toContain('Two');
  await deleteKey('Two');
  expect(await loadKey('Two')).toBeUndefined();
});
```

- [ ] **Step 2:** `npm test -- sets mapping` fails (functions missing).
- [ ] **Step 3:** Implement the interfaces above. Order tokens split on `/[\s,;]+/`, empties dropped. `setQuiz` also drops scans when `JSON.stringify(orderB)` changes. `restoreQuiz` and the key screen's name lookup use the `SavedKey` shape.
- [ ] **Step 4:** `npm test` passes (update `key.test.ts`: the saved value is now `saved.key`).
- [ ] **Step 5:** Commit `feat: set order and saved-key storage`.

### Task 2: Print and read the set bubble

**Files:**
- Modify: `src/geometry.ts`, `src/sheet/generator.ts`, `src/omr/read.ts`, `src/omr/pipeline.ts`, `src/omr/testFixtures.ts`, `src/ui/screens/sheet.ts`, `src/style.css`
- Test: `src/omr/pipeline.test.ts`, `src/sheet/generator.test.ts`, `src/ui/screens/sheet.test.ts`

**Interfaces (consumes):** `SetId`, `toA`. **Produces:**
- `setBubbles(cfg): { set: SetId; center: Pt; r: number }[]`, authored at `place(cfg, 62, 131)` (A) and `place(cfg, 74, 131)` (B), `r = BUBBLE_R_MM`; large "SET A"/"SET B" text ends left of x = 56. This is the clear strip between the bottom corner marks.
- `renderForm(cfg, title?, set?: SetId)`, `renderSheetSvg(cfg, title?, set?: SetId)`; no `set` draws nothing extra. The matching bubble is solid black.
- `readSet(img: Gray, cfg): SetId | null`: one bubble ≥ `FILL` and the other < `FAINT`, else `null`.
- `gradeImage(src, cfg, key, orderB?)`: result gains `set?: SetId | null` (absent without `orderB`); `answers` are in Set A order.
- `renderFilledForm(cfg, fills, pxPerMm?, title?, set?: SetId)`

- [ ] **Step 1: Write the failing tests** (in `pipeline.test.ts`, reusing `cfg`, `key`, `shoot`)

```ts
const order = Array.from({ length: 50 }, (_, i) => 50 - i);
const photo = (img: Rgba) => shoot(img, 1200, 1500, [[250, 90], [1040, 190], [940, 1330], [70, 1180]]);
const graded = (img: Rgba) => gradeImage(img, cfg, key, order) as Extract<GradeResult, { image: unknown }>;

test('a Set B sheet scores the same as Set A', () => {
  const a = order.map((_, i) => ({ q: i + 1, choice: key[i] }));
  const b = order.map((q, i) => ({ q: i + 1, choice: key[q - 1] }));
  const ra = graded(photo(renderFilledForm(cfg, a, 8, '', 'A')));
  const rb = graded(photo(renderFilledForm(cfg, b, 8, '', 'B')));
  expect([ra.set, rb.set]).toEqual(['A', 'B']);
  expect(rb.answers).toEqual(ra.answers);
  expect(rb.grade.score).toBe(50);
});
test('a sheet without a set bubble is not taken as Set A', () => {
  expect(graded(renderFilledForm(cfg, [{ q: 1, choice: 'A' }])).set).toBeNull();
});
```

Generator: `renderSheetSvg(cfg, '', 'B')` has four `>SET B<` and `renderSheetSvg(cfg)` has no `data-set`. Sheet screen: with `state.quiz = { id: 'Q', key: ['A','B'], orderB: [2,1] }`, `.preview svg` has length 2; changing the count to 3 gives 1.

- [ ] **Step 2:** Tests fail.
- [ ] **Step 3:** Implement. Set circles carry `data-set`, not `data-q` (existing counts must hold). The sheet screen shows both pages only when the item count equals the two-set quiz's length, otherwise one plain page with a line saying why. In print CSS each page after the first starts on a new sheet (`.preview svg + svg { break-before: page }`).
- [ ] **Step 4:** `npm test` passes, including every existing photo test (the new marks must not disturb detection).
- [ ] **Step 5:** Commit `feat: print and read the answer set`.

### Task 3: Scan, review, write and analysis

**Files:**
- Modify: `src/ui/state.ts`, `src/ui/screens/capture.ts`, `review.ts`, `write.ts`, `analysis.ts`
- Test: `src/ui/screens/review.test.ts`, `write.test.ts`, `analysis.test.ts`

**Interfaces (consumes):** `toA`, `printedAt`, `gradeImage(..., orderB)`. **Produces:** `chooseSet(sheet: SessionSheet, set: SetId): void` and `needsSet(sheet: SessionSheet): boolean` in `state.ts`.

- [ ] **Step 1: Write the failing tests** with `state.quiz = { id: 'Q', key: ['A','B','C'], orderB: [3,1,2] }`

```ts
test('no score until the set is chosen', () => {
  const read = sheet('x.jpg', ['C', 'A', 'B']);
  state.sheets = [{ ...read, result: { ...read.result, set: null } }];
  const el = mount();
  expect(el.textContent).not.toContain('/ 3');
  [...el.querySelectorAll('button')].find((b) => b.textContent === 'Set B')!.click();
  expect(el.textContent).toContain('3 / 3');
});
```

Also: for a Set B sheet with `answers: ['A','ambiguous','C']` (Set A order) the flag reads `Item 3`; after settling it as `B` then `chooseSet(sheet, 'A')`, `answers` is `['C','A','B']` and `resolved` is `{2}`. `writePlan` with a named `set: null` sheet gives `items: []` and that name in `unresolved`. Analysis with an unnamed `set: null` sheet shows "need a set chosen" and no table.

- [ ] **Step 2:** Tests fail.
- [ ] **Step 3:** Implement. `chooseSet` re-orders `answers` and `resolved` through the printed positions, then rescores. Review shows "Set A"/"Set B" buttons (`aria-pressed`) on every sheet of a two-set quiz; flags are labelled and cropped by `printedAt` and listed in printed order. A `set === null` sheet shows no score and no flags, only the warning and the buttons. Capture passes `quiz.orderB`, reports "set not read, choose it in Review", and the camera's stable-frame check includes the set. Write's warning becomes "Check the flagged items or set in Review first".
- [ ] **Step 4:** `npm test` passes.
- [ ] **Step 5:** Commit `feat: handle sets from scan to class record`.

### Task 4: Key screen with the bank

**Files:**
- Modify: `src/ui/screens/key.ts`, `src/style.css`, `docs/superpowers/plans/validation-checklist.md`
- Test: `src/ui/screens/key.test.ts`

**Interfaces (consumes):** `listKeys`, `deleteKey`, `saveKey`, `parseOrder`.

- [ ] **Step 1: Write the failing tests.** Controls: checkbox `input[name="setb"]`, textarea `textarea[name="order"]`; the save button is found by text `Save key` (update the `save` helper), list buttons by `Open` / `Delete`.
  - Saving 3 items with order `3,1,2` stores `orderB: [3,1,2]` and shows `Set B key: 1 C, 2 A, 3 B` for key A, B, C.
  - Order `3,1,2` with the count raised to 4 saves nothing and shows `missing 4`.
  - Open on a saved two-set quiz fills name, count, radios, ticks the box and fills the order.
  - Delete with `confirm` false keeps the quiz; true removes it, and if it was the current quiz `state.quiz` is `null`.
- [ ] **Step 2:** Tests fail.
- [ ] **Step 3:** Implement. List rows read `Name (40, A/B)`. The Set B key preview updates as the order is typed. Open only fills the form and says "Press Save key to use it." The existing discard confirm also covers a changed order. Delete's confirm says scanned sheets are removed when it is the current quiz with scans.
- [ ] **Step 4:** `npm test` and `npm run build` pass. Check in the browser: save a two-set quiz, preview both pages, print preview shows two pages.
- [ ] **Step 5:** Add to the validation checklist: print both sets, shade the same knowledge, photograph, confirm set and equal scores. Commit `feat: answer-key bank and Set B entry`.
