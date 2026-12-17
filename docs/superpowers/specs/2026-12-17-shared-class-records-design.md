# One shared, remembered list of class records

## Why
Teachers open the same class record twice: once in Attendance (names for roll call) and again in
Class record (to write scores). Pick a file once, on either tab, and both tabs have it, also after
the app is closed and reopened.

## Goals
- Opening class records in Attendance (on a computer) or in any screen with the class-record picker
  (Class record, Review, Class list, Bonus, Online exam) puts them on one list.
- The list is remembered on this device, per teacher.
- Attendance gets each file's names, as its upload does today.

## Non-goals / anti-goals
- Phones: Attendance keeps its plain file upload (names only). Phones cannot open a file for editing.
- Removing a file from the list never deletes attendance, rosters or bonuses.
- No change to how scores are written or backed up.

## Approaches
1. **One shared list, saved on the device** (picked). File links and name copies are saved together;
   any tab's open action feeds the same list. Pick once, never again.
2. Class record lists Attendance's classes and asks to re-find each file. Simpler, but still two picks.
3. Attendance reads only the live file. Ruled out: breaks phones and use away from the computer.

## Design
- **Storage:** a new `files` store in the device database (`src/store/db.ts`, version 3 → 4) holds
  each file link, keyed by file name (the same key Attendance uses as the class id).
- **Opening (both tabs):** one shared open function. It adds the picked files to `state.workbooks`.
  A file already on the list is replaced, not doubled (today an open replaces the whole list; now it
  adds). It saves each file link and saves the names of every term sheet (`importRoster` logic).
- **Attendance on a computer:** "Add or refresh a class list" uses that open function. Where the
  browser can't open files for editing, the current upload stays.
- **After reopening the app:** remembered files are put back on `state.workbooks` at start. The
  class-record picker lists them with one **Reconnect** button; its click asks the browser for
  permission on each file, then reads the term sheet as today. Attendance needs nothing: it reads the
  saved names. Writing scores already asks for permission on click (`saveWorkbookWithBackup`).
- **Remove** in the picker forgets the file link only.

## Left to the builder
- Exact wording of the Reconnect button and messages.
- Whether Reconnect also refreshes Attendance's saved names (cheap; my call: yes).
- Known limit, unchanged: two files with the same name in different folders count as one class.
