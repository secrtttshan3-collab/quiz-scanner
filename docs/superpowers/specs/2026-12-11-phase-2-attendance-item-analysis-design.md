# Teacher Workflow App, Phase 2: Attendance Bonus and Item Analysis

**Date:** 2026-12-11
**Status:** Waiting for your approval
**Size:** a project
**Builds on:** `2026-12-10-omr-grader-core-design.md` (Phase 1)

## 1. Intent

Today the teacher takes roll by voice and only sometimes writes it down. Phase 2 records it, turns it into points (**present 2, late 1, absent 0**) and lets the teacher add those points as a **bonus on quiz and exam scores** in the class record.

It also shows **item analysis** after a quiz, mainly to **decide what to reteach**, plus **discrimination indexes** out of interest. The school does not require a report.

## 2. Goals

- Take roll on a **phone or a laptop**.
- Carry phone attendance to the laptop as a small file, never counting a day twice.
- Add earned points to any quiz or exam score already in the class record, whether the app wrote it or the teacher typed it, never above the column maximum.
- Show per item: percent correct, count of each answer, discrimination index.

## 3. Non-goals

- Class participation points (no rule given for them).
- Bonus on performance tasks (columns L–N).
- Automatic phone-laptop sync, a server or accounts.
- A school-format item analysis report.
- Shuffled Set A/B keys, answer-key bank, roster editing (Phase 3).

## 4. Anti-goals

- Adding the same points twice.
- A score above its maximum, a changed formula, or any new sheet or column in the class record.
- Losing attendance without warning.
- Any running cost or required install.

## 5. Constraints (from the current code and class record)

- The class record has **no column for extra points**. Inputs are only C–G, L–N and S; row 7 is the maximum; column B is the roster.
- Writing the file works only in **Chrome/Edge on a computer** (`src/excel/fileAccess.ts`). A phone can still *read* a picked `.xlsx` for the class list.
- `writeScores` accepts whole numbers from 0 to the maximum and refuses formula cells. Keep both rules.
- Captured sheets live in memory only and vanish on reload (`src/ui/state.ts`).
- Storage is IndexedDB with two stores (`src/store/db.ts`).
- Phase 1 is **not yet validated on real paper** (`docs/superpowers/plans/validation-checklist.md`). Item analysis is only as good as the reading.

## 6. Approaches (where attendance and used points live)

| Approach | Trade-off |
|---|---|
| **A. Inside the app. Chosen.** | Class record only receives new scores; least to build. Clearing browser data erases it, so a backup is needed. |
| B. Extra sheet in the class record | Backed up by OneDrive, but the app would rewrite a whole sheet in the grading file. |
| C. Separate file in OneDrive | Backed up without touching the grading file, but a second file to open, and the phone still needs a transfer. |

You chose **A** because the class record stays as protected as it is now.

## 7. How it works

Points marked *(my call)* were not discussed; check these.

### 7.1 Attendance screen (new, phone and laptop)

```
Class: Class Record Template      Term: [prelim]   Date: [2026-12-11]
[Mark the rest present]
Cruz, Ana          [P] [L] [A]
Reyes, Ben         [P] [L] [A]
Points this term: Cruz 11, Reyes 8
```

- A class is a class record file, identified by its file name *(my call)*. The class list is read from column B and remembered, so the phone picks the file once.
- A meeting is one class, term and date. Reopening that date edits it; it does not add another *(my call: at most one meeting per day)*.
- Every tap saves. An unmarked student earns nothing and is not counted as absent; the screen shows how many are unmarked *(my call)*.

### 7.2 Phone to laptop, and backup

- **Send attendance** saves or shares one small file. **Open attendance file** on the laptop merges it.
- The same class, term and date is merged, never added again. If the two disagree for a student, the app asks which to keep.
- If the file's class name matches no class on this device, the teacher picks the class. Names not on that roster are listed, not dropped silently.
- **Save backup** writes all attendance and bonus history; opening it restores them. The app shows when the last backup was made and warns if there are changes since *(my call)*.

### 7.3 Adding the bonus (laptop only)

Pick the term, a column (**C–G or S**) and, optionally, **"at most __ points per student"** *(my call, so points can be split between quizzes)*.

```
Add bonus to: prelim, column S (max 50)     At most: [   ]
Name        Score  Points left  Bonus  Written
Cruz, Ana    38        11        +11     49
Reyes, Ben   48         8         +2     50    (6 left)
Dela, Cy     --         9          -     no score, skipped
[Back up and add bonus]
```

- Points are **per term**: earned in prelim, used only in prelim *(my call)*.
- Bonus = the smallest of: points left, room under the maximum, the "at most" limit.
- Empty cells, text such as `INC` and non-whole numbers are skipped and listed.
- Uses the Phase 1 safeguards: preview, timestamped backup, no formula cells. Row 7 is not changed.
- The app records, per class, term, column and student: original score, bonus, written score. The record is saved only after the file is saved.
- **Applying again** to the same column recalculates from the original score (the bonus already on it counts as available again), so points never stack. Two students with the same name are skipped and listed, as in Phase 1. Entering 0 as the limit removes the bonus and returns the points.
- If the cell no longer holds what the app wrote (edited in Excel), that student is skipped with a warning. The teacher can choose to treat the current number as a fresh score without bonus *(my call)*.
- Writing new quiz scores from the Phase 1 screen over a column returns the bonus points for the students overwritten.
- If roll call is corrected downward after points were used, points left shows below zero and nothing more is added.

### 7.4 Item analysis (new screen)

```
Quiz 2 - Criminology 1 ALPHA - 40 sheets
Item  Key  Correct  A   B   C   D   E  blank  Discrim.
  1    B     92%    1  37   2   0   0    0    0.18 poor
  7    D     28%    4  19   3  11   2    1    0.45 very good   reteach
[Print]  [Save as spreadsheet (CSV)]
```

- Available once every flagged item in Review is settled. Sheets with no student chosen still count; unreadable sheets do not.
- Saved on the device with the quiz title, section, date, key and each sheet's answers (no names), so it can be reopened and deleted from a list. Saving the same quiz and section again replaces it *(my call)*.
- Items below **50% correct** are marked "reteach", and the list can be sorted hardest first *(my call)*.
- Discrimination index = share correct in the top 27% of scorers minus share correct in the bottom 27%. Labels: 0.40 and up very good, 0.30 to under 0.40 good, 0.20 to under 0.30 marginal, 0 to under 0.20 poor, below 0 "check the key". Under 10 sheets it shows a dash *(my call)*.
- It never touches the class record.

## 8. Left to the builder

- Data shapes and the IndexedDB upgrade (existing keys and mappings must survive).
- The attendance file format. Treat an opened file as untrusted input and validate it.
- Screen layout and navigation labels; roll call must be comfortable one-handed on a phone.
- How ties at the 27% cut are broken, as long as the result is repeatable.

## 9. Definition of done

- Roll call taken on a phone arrives on the laptop; opening the same file twice changes nothing.
- A bonus run writes correct scores into a copy of the real class record, it opens in Excel, and grades still compute.
- Running the same bonus twice leaves the same numbers.
- Item analysis figures match a hand-computed example.
- Both new screens work offline.
