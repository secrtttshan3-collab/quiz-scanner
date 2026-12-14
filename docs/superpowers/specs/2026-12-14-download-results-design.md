# Download results as Excel (no class-record write) — short design

## Intent
Some teachers only want an Excel file of the scores from scanned bubble sheets. They open their class record so sheets can be matched to names, but do not want the app to write into it. Today the only way scores leave the app is "Back up and write N scores".

## Goals
- A "Download results (Excel)" button on the "5. Class record" screen, beside the write button.
- It never backs up, writes to, or modifies the class record file.

## Non-goals / anti-goals
- No plain-list roster (CSV/Excel of names). The roster is still the class record's term sheet, opened as now.
- No new nav step, no mode switch, no changes to the write path.
- Must not weaken or reroute the existing write behavior.

## Approaches considered
- **A. Second button on the Class record screen (chosen).** Reuses record picker, matching, and blocking checks; smallest change; write path untouched.
- B. Separate "Download results" nav step: duplicates picker and matching logic, longer nav.
- C. Mode switch on the same screen: two rule sets on one screen, most state to test.

## Behavior
- Same checks as the write button: unresolved flags, two sheets for one student, or nothing writable block the download. The overwrite tick does not apply (nothing is overwritten).
- One sheet per open record. Columns: No., Name, Score, Out of.
- Rows follow the record's roster order. A student with no scanned sheet stays listed with a blank score. Out of = the answer key length.
- File name: `<quiz id> results.xlsx`.
- Sheets that are unassigned, on no open record, or on two records are listed as warnings on the screen (as now) and are not in the file.

## Calls made by me (Claude), for you to check
- Sheet name = the record's file name (minus `.xlsx`, cleaned to Excel's 31-character / no `[]:*?/\` rule, made unique), not the quiz id. One quiz id would collide across several records. The quiz id is in the file name.
- After a download, `state.unsaved` clears only if nothing was left out (no unassigned, unmatched, or collision names).
- The existing `download()` helper takes text only; it is widened to also accept bytes.
- Built with ExcelJS (already a dependency), a new small function in `src/excel/`, covered by a test that builds the file and reads it back.
