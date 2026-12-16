# Upload rosters for grading — design

**Date:** 2026-12-16
**Size:** small change

## Intent / why

To put a student's name on a scanned sheet in **Review**, the teacher needs a roster of
names. Today that roster comes **only** from a class record opened live via "Open class
records", which needs desktop Chrome or Edge and is in-memory (gone on reload). So:

- On a phone, tablet, Safari or Firefox the name box is disabled — you can't grade at all.
- Back on the same computer the next day, you must reopen the exact file first.

The teacher grades some students now and the rest **later** — often another day, sometimes
on a different/mobile device. They want to **upload a roster** once and have names available
for assignment regardless of which device or browser, and without reopening the file.

## Goal

When no class record is open, Review can still assign names, drawn from a roster the teacher
uploaded earlier, on any device, persisted across sessions.

## Non-goals / limits (scope stands)

- **Writing scores back** still needs the class record open on a computer (unchanged).
- Captured sheets still don't travel between devices, so "grade on the phone, save on the
  laptop" is not wired by this. Separate concern if it ever matters.
- No new roster format, no cross-class name matching, no sync between devices.

## Approaches considered

- **A (chosen) — Reuse the roster store Attendance already fills.** The Attendance screen
  already uploads an `.xlsx` with a plain file input (works on phone/laptop), parses it with
  `readRoster`, and saves names per class+term into the on-device `rosters` store
  (`saveRoster` / `allRosters`), which persists. Review just never reads it. Make Review fall
  back to those saved rosters when no record is open, and add the same upload control there.
  One source of truth, almost no new logic.
- **B — New upload + its own store for grading.** Duplicates A's upload/persist, two places
  names can disagree. Rejected.
- **C — Auto-remember the opened class record (no upload).** Covers "same computer later" but
  not a phone/tablet (can't open the file there), so it solves only half the requirement.
  Rejected.

## The how (decided)

In **Review** (`src/ui/screens/review.ts`), the name source in `assign` changes:

1. If any class record is open, use its roster (current behavior, unchanged).
2. Otherwise, use the names of the **selected saved roster** from `allRosters()`.

When no record is open, Review shows, above the sheets:

- The **same upload control** Attendance uses — a `<input type="file" accept=".xlsx">` that
  calls the shared parse-and-save step (reads every term with `readRoster`, `saveRoster` per
  term keyed by `file.name` + term). After an upload, that class becomes the selected one.
- A **class dropdown** (distinct `classId`s from `allRosters()`) and a **term dropdown**
  (`TERMS`), selecting which saved roster feeds the name box.

**Default selection = most recent.** The chosen `classId` + `term` is remembered in
`localStorage` under a `scoped(...)` key, written on every upload and manual pick, read to
preselect the dropdowns. When nothing is remembered (or it's no longer present), default to
the first class and its first term that has names.

Shared parse-and-save: Attendance's `addClass` (`readRoster` over `TERMS` → `saveRoster`) is
lifted into `src/store/records.ts` (or a small shared helper) and reused by both screens so
there's exactly one upload path. Attendance keeps its current behavior.

## Left to the builder

- Exact placement/markup of the upload + two dropdowns in Review (match existing `workbook.ts`
  picker style; a small helper beside `workbookPicker` is reasonable).
- Whether the shared uploader lives in `store/records.ts` or a tiny new module — builder's call.
- Tests: Review assigns from a saved roster when no record is open; upload persists and becomes
  the default; open record still takes precedence; empty state when nothing uploaded.
