# Phase 5: Class list

**Why:** add, fix and remove students from the app instead of editing every term sheet by hand.

**Goal:** one "Class list" screen for the open class record. A change goes to the same row on every sheet, after a backup.

**Non-goals:** sorting or moving rows, syllabus scheduler, editing score values, creating a new class record, syncing a rename to another device.

**Anti-goals:** a student ending up beside another student's grades; a formula overwritten.

## Approaches
- **Rows stay fixed (chosen):** only name cells change (and a removed student's scores are cleared). A late student goes to the next free row, so the list may not stay alphabetical.
- **Keep alphabetical:** tidier, but every score below a new student must move on all four sheets. Much riskier, because grades carry between terms by row number.

## Behaviour
- The list shows each row's number and name, read from `prelim`.
- **Add:** takes the first row with no name and no typed score on any term sheet.
- **Paste a list:** one name per line, added in that order by the same rule.
- **Fix name:** changes the name in place.
- **Remove:** after a confirmation naming what will be lost, empties the name and that row's typed scores on all four term sheets.
- Nothing is written until **Save to class record**; save uses the existing backup-then-write step.
- A name is written to column B of `prelim`, `midterm`, `semi`, `final` and, six rows lower, `gradesheets`.
- A name cell that is a formula pointing to that student's `prelim` row is kept; its stored result is updated so the app reads the new name before Excel recalculates.
- A name cell with any other formula blocks the save and is listed. (The blank template has this on `semi`, student no. 57 onward.)
- Two students with the same name, and a list longer than the sheets' rows, are refused.
- If sheets already disagree about who is on a row, the save is blocked and the rows are listed.
- A fixed name is also renamed in this device's attendance and bonus records for that class. A removed student's bonus records are deleted.

## Constraints
- Desktop Chrome or Edge, like every other write.
- Edit only the target cells inside the .xlsx, as `writeScores` does.

## Left to the builder
Screen layout, function names, tests.
