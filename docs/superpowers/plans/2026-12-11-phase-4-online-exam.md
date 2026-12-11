# Phase 4: Online Exam Import Implementation Plan

**Goal:** write online exam scores into the class record from the downloaded spreadsheet.
**Spec:** `docs/superpowers/specs/2026-12-11-phase-4-online-exam-design.md`
**Constraints:** no new dependencies; reuse `writeScores`, `columnInfo`, `saveWorkbookWithBackup`, `workbookPicker`.

## Task 1: `src/examFile.ts` (+ `examFile.test.ts`)
`readExamFile(buf): Promise<{ exams: {id,title}[]; attempts: Attempt[] }>`,
`Attempt = {examId,name,section,score: number|null,total: number,submitted: boolean,locked: boolean}`.
Tests: text and number cells; unsubmitted attempt; a workbook without `Results` is refused; only exams with results are listed.

## Task 2: `src/ui/screens/exam.ts` (+ test), route `exam`
Behaviour as in the spec. Export `returnBonus` from `write.ts` and reuse it.
Tests: default ticks (locked, repeat, unmatched, fractional score off); duplicates block; write with backup.

## Review focus
Wrong file chosen; scores stored as text; fractional score; totals differing between attempts; repeat submissions.
