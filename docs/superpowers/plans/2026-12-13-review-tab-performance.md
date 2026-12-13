# Review Tab Performance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make opening the Review tab and every click within it feel instant by not recomputing `locate()` on each redraw and not allocating per pixel when drawing.

**Architecture:** `locate()` already runs once per sheet during grading; surface its result on the grade result and have Review read it instead of recomputing. Separately, fill the grey-image canvas buffer with direct byte writes instead of a per-pixel array allocation. No algorithm or output changes.

**Tech Stack:** TypeScript, Vitest, OpenCV.js, vanilla DOM.

**Spec:** `docs/superpowers/specs/2026-12-13-review-tab-performance-design.md`

## Global Constraints

- No change to grading results, detection, or the UI's appearance/behavior — this is pure caching + a mechanical draw rewrite.
- No new dependencies, no worker threads, no surgical per-card re-render (approach B is explicitly rejected).
- `centers` are in printed/physical order (as `locate(image, cfg)` returns them), matching how Review indexes bubbles.

## Review Focus

- **not_detected result** — the error variant carries no `centers`; Review's error branch must not read `result.centers`. Covered by Task 1 (type is on the success variant only; existing `'error' in result` guards hold).
- **Grid not found during grading** (`locate` returns null) — `readForm` already falls back to printed bubble centers, so `centers` is never null on a success result. Pinned by Task 1 Step 1.
- **Two-set quiz ordering** — `result.answers` is Set-A order but `centers`/`image` are printed order; Review already maps via `printedAt`. No task changes that mapping; Task 1 only moves the already-correct `centers` value, so ordering is unchanged.

---

### Task 1: Surface bubble centers through grading (approach A)

**Files:**
- Modify: `src/omr/read.ts` (`readForm` return)
- Modify: `src/omr/pipeline.ts` (`GradeResult`, `gradeImage`)
- Modify: `src/ui/screens/review.ts` (use `result.centers`)
- Test: `src/omr/read.test.ts`, `src/omr/pipeline.test.ts`

**Interfaces:**
- Produces: `readForm(img, cfg)` returns `{ answers: Mark[]; filledRatio: number[]; centers: Pt[] }`.
- Produces: `GradeResult` success variant gains `centers: Pt[]` (printed order). Error variant unchanged.

- [ ] **Step 1: Write the failing test in `src/omr/read.test.ts`**

Import `locate` from `./read`. Using the existing `toGray(renderFilledForm(cfg, fills))` helper on a clean form (grid detectable):

```ts
it('returns the located bubble centers', () => {
  const img = toGray(renderFilledForm(cfg, []));
  expect(readForm(img, cfg).centers).toEqual(locate(img, cfg));
});
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx vitest run src/omr/read.test.ts`
Expected: FAIL (type error / `centers` undefined).

- [ ] **Step 3: Add `centers` to `readForm`'s return**

In `src/omr/read.ts`, change the return type to `{ answers: Mark[]; filledRatio: number[]; centers: Pt[] }` and include the existing local `centers` in the returned object. (`Pt` is already imported.)

- [ ] **Step 4: Run it to confirm it passes**

Run: `npx vitest run src/omr/read.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing test in `src/omr/pipeline.test.ts`**

Reuse the existing `graded(img)` helper (returns the success variant). Add:

```ts
it('carries the bubble centers on the result', () => {
  expect(graded(form).centers).toHaveLength(cfg.questions * 4);
});
```
(Use the same rendered `form` image the surrounding tests use.)

- [ ] **Step 6: Run it to confirm it fails**

Run: `npx vitest run src/omr/pipeline.test.ts`
Expected: FAIL (type error / `centers` undefined).

- [ ] **Step 7: Thread `centers` through `gradeImage`**

In `src/omr/pipeline.ts`: add `centers: Pt[]` to the success half of `GradeResult` (import `Pt` from `../geometry`). Capture `const { answers: printed, centers } = readForm(image, cfg);` and include `centers` in both success `return` objects (the no-`orderB` return and the two-set return).

- [ ] **Step 8: Run it to confirm it passes**

Run: `npx vitest run src/omr/pipeline.test.ts`
Expected: PASS.

- [ ] **Step 9: Use `result.centers` in Review**

In `src/ui/screens/review.ts` `card()`, replace the `locate(result.image, readConfig(questions))` call (the `centers` binding, ~line 84) with `result.centers`. Remove the now-unused `locate` import if nothing else in the file uses it. Keep no `locate` recompute.

- [ ] **Step 10: Typecheck and run the full suite**

Run: `npx tsc --noEmit && npm test`
Expected: PASS, no type errors.

- [ ] **Step 11: Commit**

```bash
git add src/omr/read.ts src/omr/read.test.ts src/omr/pipeline.ts src/omr/pipeline.test.ts src/ui/screens/review.ts
git commit -m "perf: reuse graded bubble centers in Review instead of recomputing"
```

---

### Task 2: Fast canvas fill in `crop()` (approach C)

**Files:**
- Modify: `src/ui/screens/review.ts` (`crop`)

**Interfaces:**
- Consumes: nothing from Task 1. `crop()`'s signature is unchanged.

This is a mechanical rewrite of pixel writes with no behavioral change, so it carries no new unit test (canvas output is unchanged by construction); the existing `review.test.ts` and the typecheck guard it.

- [ ] **Step 1: Rewrite the pixel loop in `crop()`**

In `src/ui/screens/review.ts`, replace `out.data.set([v, v, v, 255], (j * cw + i) * 4)` with direct scalar writes into a hoisted `const d = out.data;`:

```ts
const p = (j * cw + i) * 4;
d[p] = d[p + 1] = d[p + 2] = v;
d[p + 3] = 255;
```

- [ ] **Step 2: Typecheck and run the suite**

Run: `npx tsc --noEmit && npm test`
Expected: PASS.

- [ ] **Step 3: Verify in the browser**

Open the Review tab with several scanned sheets; confirm the sheet/name/flag images render identically and clicking items/sets/names is now snappy.

- [ ] **Step 4: Commit**

```bash
git add src/ui/screens/review.ts
git commit -m "perf: fill Review canvases without a per-pixel array allocation"
```
