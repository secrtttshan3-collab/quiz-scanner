# Cohesive Current Exam Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the four grading screens share one current exam so that opening or selecting an exam on any of them sets it everywhere at once.

**Architecture:** `state.quiz` is already the single current exam read by Scan, Review and Write. Add one shared activate path (`switchQuiz`) that loads a saved key and calls `setQuiz` after the unsaved-scans confirm, and one reusable `examPicker` dropdown (beside `workbookPicker`). Wire the picker into Answer sheet, Scan and Review, make the Answer key's **Open** use the same activate path, and bind the Answer sheet's inputs to the current exam.

**Tech Stack:** TypeScript, Vite, Vitest (jsdom, fake-indexeddb). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-15-cohesive-current-exam-design.md`

## Global Constraints

- No new dependencies.
- `state.quiz` stays the single source of the current exam; do not replace it.
- Reuse `listKeys` / `loadKey` / `saveKey` from `src/store/mapping.ts`, `setQuiz` from `src/ui/state.ts`, and the component pattern in `src/ui/workbook.ts`.
- Switching to a different exam while scanned sheets exist asks first, wording: `This removes the <n> scanned sheets of the previous quiz. Continue?`. Cancel changes nothing.
- When no exam is open, every screen keeps its current empty state; the Answer sheet still prints by a manually typed item count.
- `npm test` and `npm run build` pass at each task's end.

## Review Focus

1. Selecting the already-current exam makes no change and loses no scanned sheets (Task 1).
2. Switching with scanned sheets present and cancelling the confirm keeps the exam and its sheets (Task 1, Task 3).
3. Empty answer-key bank: the picker renders a sensible empty state, not a crash (Task 2).
4. Answer sheet with no current exam still prints by a manually typed item count (Task 4).
5. An exam switch during a running scan batch stops the batch cleanly via the existing `state.quiz !== quiz` guard (Task 5).

---

### Task 1: `switchQuiz` activate path

**Files:**
- Modify: `src/ui/state.ts`
- Test: `src/ui/state.test.ts` (create)

**Interfaces:**
- Consumes: `loadKey(id): Promise<SavedKey | undefined>`, `setQuiz(quiz: Quiz): void` (both already present).
- Produces: `switchQuiz(id: string): Promise<boolean>` — returns `true` only when the current exam actually changed.

Behavior: return `false` if `id` is empty or equals `state.quiz?.id`; `false` if `loadKey(id)` is undefined; if `state.sheets.length` and `window.confirm(...)` (constraint wording) is declined, return `false` leaving everything unchanged; otherwise `setQuiz({ id, ...saved })` and return `true`. (`setQuiz` already clears the previous exam's sheets and rescores.)

- [ ] **Step 1: Write the failing tests** in `src/ui/state.test.ts`

```ts
// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, expect, test, vi } from 'vitest';
import { saveKey } from '../store/mapping';
import { state, switchQuiz, type SessionSheet } from './state';

const aSheet = () => ({ label: 's', result: { error: 'x' }, resolved: new Set<number>() } as SessionSheet);
beforeEach(() => { state.quiz = null; state.sheets = []; localStorage.clear(); });

test('activates a saved exam', async () => {
  await saveKey('A', ['A', 'B']);
  expect(await switchQuiz('A')).toBe(true);
  expect(state.quiz).toMatchObject({ id: 'A' });
  expect(state.quiz!.key).toHaveLength(2);
});
test('no change for the current exam or an unknown one', async () => {
  state.quiz = { id: 'A', key: ['A', 'B'] };
  expect(await switchQuiz('A')).toBe(false);
  expect(await switchQuiz('missing')).toBe(false);
});
test('cancel keeps the exam and its sheets; confirm switches and clears them', async () => {
  await saveKey('A', ['A', 'B']); await saveKey('B', ['C', 'D']);
  state.quiz = { id: 'A', key: ['A', 'B'] }; state.sheets = [aSheet()];
  vi.stubGlobal('confirm', () => false);
  expect(await switchQuiz('B')).toBe(false);
  expect(state.quiz!.id).toBe('A'); expect(state.sheets).toHaveLength(1);
  vi.stubGlobal('confirm', () => true);
  expect(await switchQuiz('B')).toBe(true);
  expect(state.quiz!.id).toBe('B'); expect(state.sheets).toHaveLength(0);
  vi.unstubAllGlobals();
});
```

- [ ] **Step 2:** `npm test -- state` fails (`switchQuiz` not exported).
- [ ] **Step 3:** Implement `switchQuiz` in `src/ui/state.ts` per the behavior above.
- [ ] **Step 4:** `npm test -- state` passes.
- [ ] **Step 5:** Commit `feat: switchQuiz shared activate path`.

### Task 2: `examPicker` component

**Files:**
- Modify: `src/ui/workbook.ts`
- Test: `src/ui/workbook.test.ts`

**Interfaces:**
- Consumes: `switchQuiz` (Task 1), `listKeys(): Promise<(SavedKey & { id: string })[]>`, `state`.
- Produces: `examPicker(onChange: () => void): HTMLElement`.

Behavior: returns `h('label', {}, 'Exam', select)` with `select` carrying `aria-label="Exam"`. Fill the `select` after `listKeys()` resolves: one `<option>` per saved key, text `` `${id} (${key.length})` ``, the option whose `value === state.quiz?.id` selected; if the bank is empty, a single disabled option `No saved exams`. On `change`: `if (await switchQuiz(select.value)) onChange(); else select.value = state.quiz?.id ?? ''`.

- [ ] **Step 1: Write the failing tests** in `src/ui/workbook.test.ts` (add `import 'fake-indexeddb/auto';` and import `saveKey`, `examPicker`)

```ts
test('lists saved exams with the current one selected', async () => {
  await saveKey('A', ['A']); await saveKey('B', ['C', 'D']);
  state.quiz = { id: 'B', key: ['C', 'D'] };
  el.replaceChildren(examPicker(() => {}));
  const select = el.querySelector<HTMLSelectElement>('select[aria-label="Exam"]')!;
  await vi.waitFor(() => expect(select.options.length).toBe(2));
  expect([...select.options].map((o) => o.value)).toEqual(['A', 'B']);
  expect(select.value).toBe('B');
});
test('choosing another exam switches the current one and calls onChange', async () => {
  await saveKey('A', ['A']); await saveKey('B', ['C', 'D']);
  state.quiz = { id: 'B', key: ['C', 'D'] }; state.sheets = [];
  const spy = vi.fn();
  el.replaceChildren(examPicker(spy));
  const select = el.querySelector<HTMLSelectElement>('select[aria-label="Exam"]')!;
  await vi.waitFor(() => expect(select.options.length).toBe(2));
  select.value = 'A'; select.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(state.quiz!.id).toBe('A'));
  expect(spy).toHaveBeenCalled();
});
test('renders a disabled empty state when no exams are saved', async () => {
  state.quiz = null;
  el.replaceChildren(examPicker(() => {}));
  const select = el.querySelector<HTMLSelectElement>('select[aria-label="Exam"]')!;
  await vi.waitFor(() => expect(select.options.length).toBe(1));
  expect(select.options[0].disabled).toBe(true);
});
```

Note: `src/ui/workbook.test.ts`'s `beforeEach` sets `state.workbooks = []`; also set `state.quiz = null; state.sheets = [];` there so these tests start clean.

- [ ] **Step 2:** `npm test -- workbook` fails (`examPicker` not exported).
- [ ] **Step 3:** Implement `examPicker` in `src/ui/workbook.ts`.
- [ ] **Step 4:** `npm test -- workbook` passes.
- [ ] **Step 5:** Commit `feat: shared exam picker component`.

### Task 3: Answer key — Open activates

**Files:**
- Modify: `src/ui/screens/key.ts`
- Test: `src/ui/screens/key.test.ts`

**Interfaces:**
- Consumes: `switchQuiz` (Task 1).

Change: in the saved-list row, the **Open** button's handler calls `await switchQuiz(id)` to make the exam current; on success (or when it is already current) it still fills the form (`name.value = id; fill(quiz)`) and sets status `` `Now using “${id}”.` ``. On a declined confirm it changes nothing. **Save key** is unchanged.

- [ ] **Step 1: Write the failing tests** in `src/ui/screens/key.test.ts`'s `describe('key screen: sets and the saved list')` block (it already lists saved keys)

```ts
test('Open makes the exam current without pressing Save', async () => {
  await saveKey('Quiz A', ['A', 'B']);
  state.quiz = null;
  const { el } = mount();
  await vi.waitFor(() => expect([...el.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === 'Open Quiz A')).toBe(true));
  [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Open Quiz A')!.click();
  await vi.waitFor(() => expect(state.quiz?.id).toBe('Quiz A'));
});
test('Open keeps the current exam and its sheets when the discard is declined', async () => {
  await saveKey('Quiz A', ['A', 'B']);
  state.quiz = { id: 'Quiz B', key: ['C'] };
  state.sheets = [{ label: 's', result: { error: 'x' }, resolved: new Set() } as SessionSheet];
  const { el } = mount();
  vi.stubGlobal('confirm', () => false);
  await vi.waitFor(() => expect([...el.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === 'Open Quiz A')).toBe(true));
  [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Open Quiz A')!.click();
  await Promise.resolve();
  expect(state.quiz!.id).toBe('Quiz B'); expect(state.sheets).toHaveLength(1);
  vi.unstubAllGlobals();
});
```

Import `switchQuiz` / `SessionSheet` as needed; reuse the file's existing `mount` and `saveKey`.

- [ ] **Step 2:** Tests fail (Open does not activate today).
- [ ] **Step 3:** Change the Open handler in `src/ui/screens/key.ts`.
- [ ] **Step 4:** `npm test -- key` passes.
- [ ] **Step 5:** Commit `feat: answer-key Open activates the exam`.

### Task 4: Answer sheet — picker and binding

**Files:**
- Modify: `src/ui/screens/sheet.ts`
- Test: `src/ui/screens/sheet.test.ts`

**Interfaces:**
- Consumes: `examPicker` (Task 2), `state`.

Change: add `examPicker(onSwitch)` as the first control in the `no-print panel`, where `onSwitch = () => { title.value = state.quiz?.id ?? ''; count.value = String(state.quiz?.key.length ?? Number(count.value)); render(); }`. Title and count keep their current defaults from `state.quiz` at build and stay editable. The Set A/B preview already keys off `state.quiz?.orderB`.

- [ ] **Step 1: Write the failing tests** in `src/ui/screens/sheet.test.ts` (match the file's existing mount/preview helpers)

```ts
test('shows the exam picker and reflects the current exam', () => {
  state.quiz = { id: 'Prelim', key: Array(10).fill('A') };
  const el = mount();
  expect(el.querySelector('select[aria-label="Exam"]')).not.toBeNull();
  expect(el.querySelector<HTMLInputElement>('input[name="title"]')!.value).toBe('Prelim');
});
test('prints a manually typed count when no exam is open', () => {
  state.quiz = null;
  const el = mount();
  // set the count input to 5 via the file's existing input helper, re-render, then:
  expect(el.querySelectorAll('.preview svg').length).toBe(1);
});
```

Follow `sheet.test.ts`'s existing way of setting the count input and counting `.preview svg`; keep the manual-count assertion consistent with how that file already drives `render`.

- [ ] **Step 2:** Tests fail (no picker; title not bound when `mount` has a current exam set).
- [ ] **Step 3:** Add the picker and `onSwitch` wiring in `src/ui/screens/sheet.ts`.
- [ ] **Step 4:** `npm test -- sheet` passes.
- [ ] **Step 5:** Commit `feat: answer sheet follows the current exam`.

### Task 5: Scan and Review — pickers

**Files:**
- Modify: `src/ui/screens/review.ts`, `src/ui/screens/capture.ts`
- Test: `src/ui/screens/review.test.ts`, `src/ui/screens/capture.test.ts` (create)

**Interfaces:**
- Consumes: `examPicker` (Task 2).

Change — Review: add `examPicker(redraw)` to the populated branch of `redraw` (near the `Quiz: …` line), so choosing an exam switches the current one and re-renders. Change — Scan: append `examPicker(() => window.dispatchEvent(new Event('hashchange')))` to the screen's controls; the app router remounts the screen (running its camera cleanup) so later scans grade against the new exam. The existing `if (state.quiz !== quiz) break;` guard already stops an in-flight batch.

- [ ] **Step 1: Write the failing tests**

```ts
// review.test.ts — in the first describe (state.quiz = { id: 'Quiz 1', key })
test('the exam picker switches the current exam', async () => {
  const { saveKey } = await import('../../store/mapping');
  await saveKey('Quiz 2', ['A', 'B', 'C']);
  const el = mount();
  const select = el.querySelector<HTMLSelectElement>('select[aria-label="Exam"]')!;
  await vi.waitFor(() => expect([...select.options].some((o) => o.value === 'Quiz 2')).toBe(true));
  select.value = 'Quiz 2'; select.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(state.quiz!.id).toBe('Quiz 2'));
});
```

```ts
// capture.test.ts (create) — // @vitest-environment jsdom + import 'fake-indexeddb/auto'
test('the exam picker switches the current exam', async () => {
  state.quiz = { id: 'Quiz 1', key: ['A', 'B'] }; state.sheets = [];
  await saveKey('Quiz 2', ['A', 'B', 'C']);
  const el = document.createElement('section'); document.body.replaceChildren(el);
  captureScreen(el);
  const select = el.querySelector<HTMLSelectElement>('select[aria-label="Exam"]')!;
  await vi.waitFor(() => expect([...select.options].some((o) => o.value === 'Quiz 2')).toBe(true));
  select.value = 'Quiz 2'; select.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(state.quiz!.id).toBe('Quiz 2'));
});
```

Add `import 'fake-indexeddb/auto';` to `review.test.ts` if absent, and a `localStorage.clear()` in its `beforeEach`. The capture test mounts the screen without the camera (no button click), so no `getUserMedia` is needed.

- [ ] **Step 2:** Tests fail (no picker on either screen).
- [ ] **Step 3:** Add the pickers in `review.ts` and `capture.ts` as described.
- [ ] **Step 4:** `npm test -- review capture` passes.
- [ ] **Step 5:** Commit `feat: exam picker on Scan and Review`.

### Task 6: Full check

- [ ] **Step 1:** `npm test` passes (whole suite, no regressions in existing screen tests).
- [ ] **Step 2:** `npm run build` passes (type check + build).
- [ ] **Step 3:** Browser check: with two saved exams, switch from the picker on Answer sheet, Scan and Review and from the Answer key's Open; confirm every screen shows the same current exam, and that switching with scanned sheets asks before dropping them.
- [ ] **Step 4:** Commit any fixes `fix: cohesive current exam follow-ups` (skip if none).
