# Cohesive current exam — design

**Date:** 2026-12-15
**Status:** proposed, awaiting approval

## Intent / why
A teacher grades several different exams in sequence (one finished before the next). Today each screen's sense of "which exam" can drift: the Answer key's **Open** only fills the form (the exam is not current until **Save key**), and the Answer sheet is a free-form preview tied to no exam. The teacher wants one **current exam** that every screen agrees on, so opening or selecting an exam anywhere sets it everywhere — no confusion about which exam a screen shows, and no scanning into the wrong one.

## Goals
- Selecting an exam on any of Answer key, Answer sheet, Scan, Review makes it the current exam everywhere at once.
- The current exam's name is visible on all four screens.
- The Answer sheet prints the current exam by default (title = exam name, item count = key length, Set A/B pages as today).

## Non-goals
- No machine-readable exam code printed on the sheet (one-exam-at-a-time was chosen, so the scanner need not auto-identify exams).
- No holding several exams' scanned sheets at once — switching to another exam still clears the previous exam's un-written scans.
- No change to scoring, Set A/B, the online-exam importer, or how scores are written to the class record.

## Anti-goals (failure even if it "works")
- Dropping scanned-but-unsaved sheets without warning when the exam is switched.
- Any screen showing a different exam than another at the same moment.

## Constraints
- TypeScript / Vite / Vitest, no new dependencies.
- `state.quiz` is already the single current exam read by Scan, Review and Write; build on it, do not replace it.
- Reuse the existing bank (`listKeys`, `loadKey`, `setQuiz`) and the `workbookPicker` / `recordChooser` component pattern in `src/ui/workbook.ts`.
- When no exam is open, screens keep their current empty states; the Answer sheet still prints by a manually typed item count.

## Approaches considered
- **A (chosen) — shared exam picker.** A small `Exam: ▾` selector listing saved keys, shown on Answer sheet, Scan and Review; choosing one activates it. On the Answer key, the existing saved-list **Open** button becomes the activate action (its richer list already serves as the picker there). One shared activate path loads the key and calls `setQuiz`, after the unsaved-scans confirm.
- **B — minimal.** Make **Open** activate and bind the Answer sheet to the current exam; no dropdown elsewhere. Rejected: switching stays possible only from the Answer key screen — not cohesive on every screen.
- **C — switcher in the top nav.** Rejected: it would appear on unrelated screens (attendance, schedule, online-exam importer).

## The how (decided)
- **Activate path (one place).** Given an exam id: if it is already current, do nothing. Otherwise, if scanned sheets would be dropped (different exam identity), confirm with the existing wording ("This removes the N scanned sheets of the previous quiz. Continue?"); on cancel, do nothing and leave the control on the current exam. On confirm, `loadKey(id)` then `setQuiz(...)`. Scan / Review / Write / Answer sheet all re-read `state.quiz`.
- **Shared picker component** in `src/ui/workbook.ts` (beside `workbookPicker`): renders a labelled `<select>` of `listKeys()` results with the current exam selected, and calls the activate path on change. Added to the Answer sheet, Scan and Review screens.
- **Answer key.** The saved-list **Open** calls the activate path instead of only filling the form. **Save key** still creates or edits a key and makes it current (unchanged).
- **Answer sheet.** Add the picker at top. Title and item-count inputs default from the current exam and update when it changes; they stay editable for a one-off blank sheet. The Set A/B preview already keys off `state.quiz.orderB`.

## Left to the builder
- Exact home of the shared confirm (inside the picker component, or a small `switchQuiz` helper in `state.ts`) — one implementation, used by both the picker and the key-bank Open.
- Picker placement / label details and empty-state text when no keys are saved.
- Whether to also surface the picker on Write / Analysis / Bonus — out of scope unless asked.

## Tests
- Activating an exam from the picker sets `state.quiz` and re-renders the screen for the new exam.
- Switching with unsaved scans: cancel keeps the current exam and its sheets; confirm switches and clears them.
- Answer key **Open** makes the exam current (Scan / Review now read it) without pressing Save.
- Answer sheet reflects the current exam's name and item count, and still prints a one-off count when none is open.
