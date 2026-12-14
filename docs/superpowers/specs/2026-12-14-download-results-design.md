# Download results as Excel (no class-record write) — short design

## Intent
Some teachers only want an Excel file of the scores from scanned bubble sheets. They open their class record so sheets can be matched to names, but do not want the app to write into it. Today the only way scores leave the app is "Back up and write N scores".

## Goals
- A "Download results (Excel)" button on the "5. Class record" screen, beside the write button.
- It never backs up, writes to, modifies, or even reads the class record file.

## Non-goals / anti-goals
- No plain-list roster (CSV/Excel of names). The roster is still the class record's term sheet, opened as now.
- No new nav step, no mode switch, no changes to the write path.
- Must not weaken or reroute the existing write behavior, including its `state.unsaved` guard.

## Approaches considered
- **A. Second button on the Class record screen (chosen).** Reuses record picker, matching, and the in-memory roster; smallest change; write path untouched.
- B. Separate "Download results" nav step: duplicates picker and matching logic, longer nav.
- C. Mode switch on the same screen: two rule sets on one screen, most state to test.

## Behavior
- **Never blocked.** Unlike the write button, the download always produces a file. A download corrupts nothing, and the point is a quick look at the scores, so flagged, unset-set, and ambiguous sheets don't stop it — those students are simply left blank, same as a student with no scanned sheet. The overwrite tick does not apply (nothing is overwritten).
- Rows and matching come from the roster already held in memory (`wb.roster`, loaded when the record was opened), using the same "exactly one open record holds this name" rule as the write path. The record file is never reopened, so the download can't fail on a file that's open in Excel.
- One sheet per open record. Columns: No., Name, Score, Out of. "No." is the student's number in the record (roster row − 7, as shown on the class-list screen). Rows follow the record's roster order. A student with no usable score stays listed with a blank Score. Out of = the answer key length (score is always 0…key length; bonus items count as correct but never exceed it).
- Two sheets assigned to one student: that student's row is left blank and the clash is listed on screen (a single score can't be chosen for the row).
- Sheets that are unassigned, on no open record, or on two open records are listed as warnings on the screen (as now) and are in no sheet.
- File name: `<quiz id> results.xlsx`, with the quiz id cleaned of characters a file name can't hold.

## Calls made by me (Claude), for you to check
- The download leaves `state.unsaved` untouched. The flag means "captured scores are not yet in the class record," which a download never changes; it only guards the window from closing with unwritten scans (`src/main.ts`). Clearing it on download would drop that guard while the record is still unwritten, so the teacher could close the app thinking the record was updated.
- Sheet name = the record's file name (minus `.xlsx`, cleaned to Excel's 31-character / no `[]:*?/\` rule, made unique), not the quiz id. One quiz id would collide across several records. The quiz id is in the file name.
- The existing `download()` helper (`src/ui/dom.ts`) takes text only; it is widened to also accept bytes (a `Blob` already accepts them at runtime).
- Built with ExcelJS (already a dependency), reusing the fresh-workbook pattern in `src/examFile.ts` (`new Workbook()` → `addWorksheet` → `xlsx.writeBuffer()`); a new small function in `src/excel/`, covered by a test that builds the file and reads it back.
