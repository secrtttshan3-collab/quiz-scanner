# Multiple class records for a mixed scan

**Why:** a teacher gives the *same* test to several sections and scans all the papers in one pile. Today the app writes to one class record at a time, so the teacher must sort the papers by section or scan each section separately, then re-pick a file and re-choose the term and column every time.

**Goal:** open several class records at once, tag every scanned sheet against the pooled rosters in one pass, and write each student's score into their own file — same term, same column, same perfect score for all.

**Non-goals:** grading different tests in one pile (one answer key still grades the whole batch), different term or column per file, merging files, creating a class record, changing the per-file backup-then-write step.

**Anti-goals:** a score written to the wrong student's file; a file written without its backup.

## Approaches
- **Open record becomes a set (chosen):** generalise the single open workbook to a list. The shared picker, Review and Write loop over it. Reuses the existing roster reader and `writeScores`.
- **Separate "mixed upload" screen:** leave the one-file flow untouched, add a parallel screen that opens several files and assigns + routes there. Duplicates name-matching and writing, and puts student assignment in two places. Rejected as more code to keep in step.

## Behaviour
- **Open:** *Open class records* uses a multi-select picker. Opening again replaces the set; each open file shows in a list with a way to remove one.
- **Term + column:** one term sheet and one score column are chosen once and apply to every open file. The perfect score (the quiz's max) is the same for all.
- **Review:** the name box matches against every open file's roster pooled together. Because the sections share no students, each name resolves to exactly one file. A name on no roster stays unmatched, as now.
- **Guard:** if a typed name somehow matches a student in two open files, that sheet is treated as ambiguous — not written, and listed. (The teacher states this will not happen; the guard is cheap insurance against a real collision.)
- **Write:** the tagged sheets are grouped by which file each student came from. Each group is written into its file's chosen term + column, each file backed up first. A pile across N sections means N backup save-prompts — unchanged backup safety.
- The "column already in use / will be re-graded" warning is aggregated across files: it names which files have entries that would be replaced, and one tick covers the write.
- Each file is written independently: there is no transaction across separate files, so a file that fails (open in Excel, permission refused, its backup cancelled) is reported and skipped while the rest still write.
- Per-file results are reported together: how many scores went to each file, and anything not written (a failed file, off every roster, ambiguous, or dropped as no longer on that file's roster).
- Attendance-bonus return and the remembered term/column mapping run per file, as now.
- **Class list** edits one file at a time: a "Which record" dropdown of the open files; the rest of the screen is unchanged.
- **Attendance bonus** and **Online exam** also act on one file. They already share the picker and the single open record, so they get the same "Which record" dropdown and are otherwise unchanged. (Found while planning; same selector as Class list.)

## Constraints
- Desktop Chrome or Edge, like every other write.
- One answer key per scanned batch (`state.quiz`), unchanged.
- Edit only the target cells inside each .xlsx, as `writeScores` does.

## Left to the builder
Screen layout, the shape of the open-records list in state, function names, tests. My calls, correctable: multi-select replaces the set rather than appending; the ambiguity guard; aggregating the overwrite warning across files.
