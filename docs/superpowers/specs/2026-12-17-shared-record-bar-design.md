# One shared record bar — design

**Date:** 2026-12-17
**Status:** proposed, awaiting approval
**Follows the pattern of:** `2026-12-15-cohesive-current-exam-design.md` (one current exam everywhere), applied to class records.

## Why

The teacher handles several sections. Today each screen makes them pick the class record again: Class record, Bonus,
Online exam and Class list each keep their own "Which record" choice, which resets whenever the teacher leaves the
screen. Attendance keeps its own class list and dropdown, Item analysis takes a typed section, and after a reload every
opened record is gone. The teacher called this chaotic and disconnected. They want to pick a section once, have every
screen already on it, and find their records already there when they come back to the app.

## Goals

- One place, shown on every screen, holds the opened class records, the **current record** and the **term**.
- Changing the current record or term there changes it for every screen right away, and the choice holds when the
  teacher moves between screens.
- The opened records, the current record and the term are remembered on this device, per teacher profile. When the
  app starts they are already listed; at most one **Reconnect** click makes them readable again (see Constraints).
- Attendance follows the current record and term. The roster comes from the opened file, so there's no separate import
  step on a computer.
- Item analysis's section fills in from the current record.

## Non-goals

- No syncing between browser windows or devices. The phone transfer stays as it is.
- No change to how scores, bonuses or class-list edits are written into the file (backup first, then save in place).
- No new way to choose files: the bar uses the same Chrome/Edge file picker as today.

## Anti-goals (a failure even if it works)

- Any screen still shows its own record picker or its own "Open class records" button.
- A screen quietly acts on a different record than the bar shows.
- Phone attendance stops working because the Excel file can't be opened there.

## Constraints

- TypeScript / Vite / Vitest, no new dependencies.
- Chrome and Edge keep a file handle in IndexedDB, but after a reload, permission to read it usually has to be
  granted again, and only from a click. So "pre-loaded" means the record names and the current choice show at once,
  with a single **Reconnect** button that asks for all of them in one go. When the browser has kept "Allow on every
  visit", nothing needs asking and the records load without a click.
- Records are already told apart by file name (`classId` = `wb.name` in attendance, bonuses and saved rosters). The bar
  keeps that rule.
- Each teacher profile has its own IndexedDB (`src/store/profile.ts`), so remembered records belong to the profile.
  Switching teacher reloads and shows that teacher's records.
- Devices without file access (phones, Firefox, Safari) can't open records (`canWriteFiles()`).

## Approaches considered

1. **One record bar shared by every screen (chosen).** A single bar under the menu holds the open records, the current
   record and the term. Every screen reads the bar, and the per-screen pickers are removed. It's the largest change,
   but it gives one place to look and to change, which is what makes the app feel connected.
2. **Keep each screen's picker but keep them in step.** A smaller change, but the same picker stays on five screens,
   so it still feels busy, just no longer out of step.
3. **Copy the names into the app on open** (how Attendance works today). Nothing would need reconnecting to view
   names. But the copy goes stale when the Excel file is edited, and writing still needs the real file: two versions
   of the truth.

The teacher picked 1.

## Decided with the teacher

- One shared bar on every screen, holding the opened records, the current record and the term.
- Attendance follows the same current record.
- Records are remembered and come back when the app opens.

## Design

### The bar

It sits at the top of the main area (`mountApp` in `src/ui/app.ts`), above the screen's own content, and stays mounted
while the teacher moves between screens. It shows:

- the **current record** as a dropdown of the opened records (with one record open, just its name);
- the **term** dropdown (today's "Term sheet" choice, moved here);
- **Open class records** (adds files with the same picker) and **Remove** for each record;
- **Reconnect** when remembered records still need permission;
- the existing warnings ("no student names in the 'midterm' sheet yet", read errors) for the current record.

On a device that can't open files, the bar says so in one line, and Attendance falls back as below.

```
┌──────────────────────────────────────────────────────────────────────┐
│ Record [ BSIT 1-A.xlsx ▾ ]   Term [ midterm ▾ ]   + Open   ⋯ Remove  │
└──────────────────────────────────────────────────────────────────────┘
 after a reload, before permission:
┌──────────────────────────────────────────────────────────────────────┐
│ 3 class records from last time   [ Reconnect ]          + Open       │
└──────────────────────────────────────────────────────────────────────┘
```

### Shared state

`state` (`src/ui/state.ts`) gains the current record's name, next to the existing `workbooks` (each with its handle,
name, term and roster) and one term for all of them. The bar is the only thing that changes them, and screens never keep
their own copy (the per-screen `activeName` goes). When the bar changes something, the mounted screen redraws. Removing
the current record moves the choice to the first record left.

### Remembering

On every change (open, remove, pick, term), the handles, the current record's name and the term are saved to a new
IndexedDB store in the teacher's database (`src/store/db.ts`, DB version bump). On start the app reads them back, lists
the names, and checks each with `queryPermission`:
- all granted: rosters load straight away, no click needed;
- otherwise: the bar shows Reconnect. One click calls `requestPermission` for each record, then loads the rosters.

A remembered file that has been moved or deleted shows its read error in the bar and can be removed there.

### Screens

- **Class record (write):** no picker. It still writes to whichever opened record has the student, so one quiz for
  several sections is written in one go.
- **Bonus, Online exam, Class list:** act on the bar's current record. Their `recordChooser` and `workbookPicker` go.
- **Review:** matches names against every opened record, as now, with no picker. When none is open it keeps its
  saved-roster picker as today.
- **Attendance:** with a record open, the class is the current record and the names are its roster for the bar's term.
  The screen's own class and term dropdowns are hidden then. Without any open record (phone, or not yet reconnected),
  it keeps today's imported lists, class and term dropdowns, so phone roll call still works. Its import button and
  transfer panel stay.
- **Item analysis:** the section box starts as the current record's name without `.xlsx`, and the teacher can still
  edit it.
- **Answer sheet, Answer key, Scan, Schedule:** unchanged apart from the bar showing above them.

## Left to the builder (calls I made)

- The exact look of the bar and whether Remove lives in a small menu or a list. It must stay compact on a phone.
- The bar shows on every screen, including ones that never use a record, for one consistent layout. *My call.* It's
  cheap to hide later.
- When Attendance reads a roster from the opened record, it also refreshes that record's saved copy (as an import
  would), so the phone fallback and the transfer panel have current names. *My call.*
- Remembered records live in IndexedDB, not localStorage, because file handles can only be stored there.
- Records listed but not yet reconnected count as "not open" on every screen. So Review keeps its saved-roster
  picker and Attendance keeps its imported lists until Reconnect. *My call.*
- **Open** adds to the list instead of replacing it (today it replaces). The same file again (`isSameEntry`) replaces
  its entry. A different file with a name already open is refused with a warning, because names are the record ids
  for attendance and bonuses. *My call.*
- Reconnect asks for `readwrite`, so a later write doesn't prompt again. `saveWorkbookWithBackup` still checks before
  each write. *My call.*
- A bar change redraws only the mounted screen, and only if it uses records, so the Scan camera doesn't restart.
  Unsaved Class list edits are lost on a record switch, as they are today. *My call.*
- The term moves up into `state`. Each workbook's `term` may stay, but it always equals the bar's term.
- Budget for rewriting the screen tests that build `workbookPicker` / `recordChooser` today.
