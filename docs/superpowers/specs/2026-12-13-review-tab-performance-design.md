# Review tab performance — design

**Date:** 2026-12-13
**Size:** small change

## Intent / why

The Review tab lags after scanning and on every interaction in it. The
goal is for opening Review and clicking within it (resolve an item,
choose a set, assign a name) to feel instant. Nothing else about the app
changes.

## Root cause

Any interaction in Review calls `redraw()`, which rebuilds **every**
sheet card from scratch (`el.replaceChildren`, `review.ts:38`). Each card
rebuild pays two avoidable costs:

1. **`locate()` recomputed per sheet, per redraw** (`review.ts:84`). For
   each question it scans a 13×13 offset grid, ~250 pixel lookups per
   probe — ~1.7M lookups per sheet, ×N sheets, on every click. The result
   is constant for a given warped image, and is **already computed and
   discarded during grading** (`read.ts:106`).
2. **Canvas drawing allocates a 4-element array per pixel**
   (`review.ts:28`, `out.data.set([v,v,v,255], …)`), e.g. ~70k pixels for
   the name strip alone, per card, per redraw.

## Goals

- Opening Review and every click in it feel instant for a normal batch
  (files are already capped at 20).
- No change to grading results, detection, or the UI's appearance/behavior.

## Non-goals / anti-goals

- No worker threads, no change to the scan/grade pipeline's algorithm.
- Do **not** add surgical per-card re-rendering (approach B). With the two
  costs below removed, a full `redraw()` is cheap enough; B is extra state
  and code for no felt benefit at N ≤ 20.

## Approaches considered

- **A — reuse the bubble centers already computed at grade time**
  (chosen). `locate()` runs once per sheet during scanning; surface its
  result instead of throwing it away, store it on the grade result, and
  have Review read it. Eliminates every recompute, including on first
  open. Additive type change; no caller breaks.
- **C — fill the canvas buffer directly** (chosen). Write the three grey
  bytes + alpha per pixel instead of allocating an array per pixel.
- **B — re-render only the changed card** (rejected). More code and more
  state; unnecessary once A and C land.

## The change (what gets built)

**A — surface and store the centers (no recompute):**
- `read.ts`: `readForm` already has `centers` as a local; add it to the
  returned object. Return type becomes
  `{ answers: Mark[]; filledRatio: number[]; centers: Pt[] }`.
- `pipeline.ts`: add `centers: Pt[]` to `GradeResult`'s success variant;
  `gradeImage` passes `readForm(...).centers` through on both success
  returns. (`centers` are in printed/physical order, matching how Review
  indexes them.)
- `review.ts`: replace the `locate(result.image, …)` call at line 84 with
  `result.centers` (keep the existing `?? bubble centers` fallback only if
  TypeScript needs it; success results always carry centers).

**C — fast canvas fill in `crop()` (`review.ts`):**
Replace the per-pixel `out.data.set([v,v,v,255], idx)` with direct scalar
writes:
```
const d = out.data;
// …inside the loop, p = (j*cw + i)*4
d[p] = d[p + 1] = d[p + 2] = v;
d[p + 3] = 255;
```

## Left to the builder

- Whether `review.ts:84`'s `?? L.bubbles.map(b => b.center)` fallback is
  still reachable once `result.centers` is always present on success —
  keep it only if the types require it, otherwise drop it.
- Existing tests in `read.test.ts` / `pipeline.test.ts` must still pass;
  add none unless a behavior gap appears (this is a pure caching/IO
  change, no new logic).

## Risk

Centers surfaced from `readForm` are the exact value Review recomputes
today, so results are unchanged. Only risk is a wrong-order assumption
between printed vs Set-A order — mitigated because `result.image` and its
centers are both in printed order, which is what Review already indexes by.
