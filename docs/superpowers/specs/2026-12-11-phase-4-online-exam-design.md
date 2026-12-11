# Phase 4: Online exam scores into the class record

**Why:** scores from the teacher's Google Apps Script exam should reach the Excel class record without retyping.

**Goal:** pick the downloaded exam spreadsheet, an exam and a section; check the preview; write the scores, with a backup.

**Non-goals:** Google sign-in, reading Drive from the app, changing the exam app, class-list management, syllabus scheduler.

## Approaches
- **Downloaded .xlsx (chosen):** File > Download > Excel in Google Sheets. No setup, file stays on the device; one manual step.
- Sheets API with Google sign-in: live, but needs an OAuth client and consent screen.
- Apps Script web link: live, but exposes student scores behind a secret inside a public app.

## Behaviour
- Reads only the `Results` and `Exams` tabs, finding columns by their header names.
- Each submission is one preview row with a "Write" tick and a student chosen from column B (matched by name, or picked by hand).
- Ticked at first only if submitted, not locked, a whole score, matched, and the student's only submission.
- Two ticked rows for one student, or ticked rows with different totals, block writing.
- Row 7 becomes the exam's total. Same safeguards as other writes: overwrite confirmation, backup, no formula cells, attendance points returned.
