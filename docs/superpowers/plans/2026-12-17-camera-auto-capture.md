# Camera Auto-Capture Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On Scan sheets, the camera finds a held-up sheet, shows a green frame, captures it by itself once steady, and shows the score on the picture.

**Architecture:** A pure `autoStep` function decides when to capture from the sequence of per-frame reads. The camera screen runs the existing `gradeImage` on a downscaled video frame in a `setTimeout` chain, feeds `autoStep`, and on capture grades a full-size frame and adds it through the existing `addSheet`.

**Tech Stack:** TypeScript, vanilla DOM via `h()`, OpenCV.js, Vitest (jsdom for UI tests).

**Spec:** `docs/superpowers/specs/2026-12-17-camera-auto-capture-design.md`

## Global Constraints

- All changes stay in `src/ui/screens/capture.ts`, its test, `src/style.css`, and one test in `src/omr/pipeline.test.ts`. No new dependencies.
- Exact copy: "Looking for the sheet…", "Hold still…", "Loading reader…", "Capture now". Result text is what `addSheet` already returns.
- Sheet labels stay "Camera sheet N" (shared counter for auto and manual).
- Next tick is scheduled only after the current read finishes (no `setInterval`).
- `navigator.vibrate` is optional: call it only if it exists.

## Review Focus

- Teacher taps Capture now while auto mode is also about to fire on the same sheet: one sheet, one entry. Manual capture must disarm auto (Task 1 test "a manual capture disarms").
- Teacher leaves the screen or switches exam while the loop runs: loop stops, camera light goes off, nothing is added under the new exam (Task 2 test "leaving stops the camera and the loop").
- The sheet is only part of a wide landscape frame at reduced size: it must still read (Task 2 test in `pipeline.test.ts`).
- The full-size read fails on the frame where the small read succeeded (motion blur): the small-frame result is used, not "sheet not found" (Task 2, Step 3 rule; checked by review, not test).
- The reader takes longer than the tick on a slow phone: ticks never overlap (Global Constraint; checked by review).

---

### Task 1: Auto-capture decision logic

**Files:**
- Modify: `src/ui/screens/capture.ts`
- Test: `src/ui/screens/capture.test.ts`

**Interfaces:**
- Produces:
  - `export type Auto = { armed: boolean; last: string | null; gone: number }`
  - `export const AUTO_START: Auto = { armed: true, last: null, gone: 0 }`
  - `export const AUTO_DISARMED: Auto = { armed: false, last: null, gone: 0 }`
  - `export const GONE_TICKS = 2`
  - `export function autoStep(s: Auto, seen: string | null): { next: Auto; capture: boolean }` where `seen` is a key of the answers read on this frame (`null` = no sheet found).

Rules:
- Armed: `seen === null` → `last = null`. `seen === last` → capture, next is `AUTO_DISARMED`. Otherwise `last = seen`.
- Disarmed: `seen === null` → `gone + 1`; once `gone >= GONE_TICKS` → `AUTO_START`. `seen !== null` → `gone = 0`. Never captures.

- [ ] **Step 1: Write the failing tests** (helper `run(seq)` folds `autoStep` from `AUTO_START` and returns the indexes where `capture` was true)

```ts
test('captures on the second identical read', () => expect(run(['a', 'a'])).toEqual([1]));
test('waits while the reads disagree', () => expect(run(['a', 'b', 'c', 'c'])).toEqual([3]));
test('a frame without the sheet resets the wait', () => expect(run(['a', null, 'a'])).toEqual([]));
test('never captures the same sheet twice while it stays in view', () => expect(run(['a', 'a', 'a', 'a', 'a'])).toEqual([1]));
test('re-arms only after the sheet has left for GONE_TICKS frames', () => {
  expect(run(['a', 'a', null, 'b', 'b'])).toEqual([1]);
  expect(run(['a', 'a', null, null, 'b', 'b'])).toEqual([1, 5]);
});
test('a manual capture disarms', () => expect(autoStep(AUTO_DISARMED, 'a')).toEqual({ next: AUTO_DISARMED, capture: false }));
```

- [ ] **Step 2: Run** `npx vitest run src/ui/screens/capture.test.ts`. Expected: FAIL, `autoStep` is not exported.
- [ ] **Step 3: Implement** the types, constants, and `autoStep` in `capture.ts` per the rules above.
- [ ] **Step 4: Run** the same command. Expected: all PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: decide when the camera captures a held-up sheet" -- src/ui/screens/capture.ts src/ui/screens/capture.test.ts`

### Task 2: Camera screen with green frame and auto-capture

**Files:**
- Modify: `src/ui/screens/capture.ts`, `src/style.css`
- Test: `src/ui/screens/capture.test.ts`, `src/omr/pipeline.test.ts`

**Interfaces:**
- Consumes: `autoStep`, `AUTO_START`, `AUTO_DISARMED` from Task 1.
- Changes: `pixels(source, width, height, border = 0, maxSide = MAX_SIDE)` adds a `maxSide` parameter; existing callers unchanged.
- Adds constants: `AUTO_SIDE = 1000` (long side of the frame read each tick), `TICK_MS = 300`.

Layout after **Use camera** is tapped, in this order: `div.camera` (contains `video` and an overlay `p.camera-status` with `aria-live="polite"`), then the **Capture now** button, then the existing `status` and `log`. The video and button are no longer hidden behind the reader load: the button shows right away, `disabled`, with the text "Loading reader…", and switches to enabled "Capture now" once `loadOpenCv()` resolves. The auto loop starts at that point.

- [ ] **Step 1: Write the failing tests**

In `pipeline.test.ts` (inside `describe('gradeImage')`):
```ts
test('reads a sheet held up in a small landscape camera frame', () => {
  const photo = shoot(form, 1000, 562, [[340, 40], [660, 40], [660, 520], [340, 520]]);
  expect(answersOf(photo).answers).toEqual(expected);
});
```
If this fails, raise `AUTO_SIDE` to 1280 and the frame to 1280×720 with the quad scaled, rather than weakening the reader.

In `capture.test.ts` (stub `navigator.mediaDevices.getUserMedia` to resolve a fake stream whose track has a `stop` spy, stub `HTMLMediaElement.prototype.play` to resolve, and `vi.mock('../../omr/opencv')` so `loadOpenCv` returns a promise the test controls):
```ts
test('Capture now shows under the camera while the reader loads', async () => {
  // tap Use camera
  await vi.waitFor(() => expect(el.querySelector('.camera video')).not.toBeNull());
  const btn = [...el.querySelectorAll('button')].find((b) => b.previousElementSibling?.classList.contains('camera'))!;
  expect(btn.disabled).toBe(true);
  expect(btn.textContent).toBe('Loading reader…');
  resolveCv();
  await vi.waitFor(() => expect(btn.textContent).toBe('Capture now'));
  expect(btn.disabled).toBe(false);
  expect(el.querySelector('.camera-status')!.textContent).toBe('Looking for the sheet…');
});
test('leaving stops the camera and the loop', async () => {
  // tap Use camera, resolveCv(), then call the cleanup returned by captureScreen
  expect(stop).toHaveBeenCalled();
  // advance fake timers past several TICK_MS: gradeImage (mocked via '../../omr/pipeline') is not called again
});
```

- [ ] **Step 2: Run** `npx vitest run src/ui/screens/capture.test.ts src/omr/pipeline.test.ts`. Expected: the new capture tests FAIL; the pipeline test passes or tells you to raise `AUTO_SIDE`.
- [ ] **Step 3: Implement the loop in `captureScreen`**
  - `tick()`: stop if `left` or `state.quiz !== quiz`. If `video.videoWidth`, read `small = pixels(video, vw, vh, 0, AUTO_SIDE)` and `r = grade(small, quiz, true)`. `seen = 'error' in r ? null : r.answers.join() + '|' + (r.set ?? '')`. Toggle class `found` on `div.camera` and set the overlay to "Hold still…" / "Looking for the sheet…" (keep showing the last result text instead while disarmed and the sheet is still in view). Run `autoStep`; on capture: `full = pixels(video, vw, vh)`, `rf = grade(full, quiz, true)`; use `rf`/`full` unless `rf` is an error, else `r`/`small`; `text = addSheet(\`Camera sheet ${++count}\`, img, result)`; show `text` in the overlay and `status`, append to `log`, `navigator.vibrate?.(200)`, add class `flash` to `div.camera` for 400 ms. Finally `setTimeout(tick, TICK_MS)`.
  - Manual **Capture now**: unchanged behaviour, plus set the auto state to `AUTO_DISARMED` and show the result in the overlay.
  - Cleanup also clears the pending timeout.
  - CSS: `.camera { position: relative; display: inline-block; border: 6px solid var(--line); border-radius: 12px; }`, `.camera.found { border-color: #1a9e45; }`, `.camera.flash video { opacity: .4; }` (short transition), `.camera-status` overlaid at the bottom, large bold white text on a dark translucent band.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS. Then `npx tsc --noEmit`, expect no errors.
- [ ] **Step 5: Commit** `git commit -m "feat: camera finds the sheet, frames it green and captures it by itself" -- src/ui/screens/capture.ts src/ui/screens/capture.test.ts src/style.css src/omr/pipeline.test.ts`
- [ ] **Step 6: Check by eye** in the dev server preview: tap Use camera; with no camera available the status shows "Camera unavailable: …" and the page does not break. Real auto-capture needs a phone on the published app.
