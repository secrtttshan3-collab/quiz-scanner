# Teacher Workflow App, Phase 3a: Answer-Key Bank and Set A/B

**Date:** 2026-12-11
**Status:** Waiting for your approval
**Builds on:** Phase 1 (grader) and Phase 2 (item analysis)

Points marked *(my call)* were not discussed; check these.

## 1. Intent

The teacher gives a test in two sets with the **same questions in a different order**. The app should grade both from one key, and keep past keys easy to find and reuse.

## 2. Goals, non-goals, anti-goals

**Goals**
- A list of saved quizzes: open or delete one, without retyping its exact name.
- Print pre-marked Set A and Set B answer sheets.
- Read the set from each scan and grade it correctly.
- Item analysis combines both sets, per question.

**Non-goals:** storing question text or shuffling the test paper; more than two sets *(my call)*; moving keys between devices; class list management and the syllabus scheduler (later parts of Phase 3).

**Anti-goals:** a paper graded with the wrong set's key without warning; existing saved keys or already printed one-set sheets that stop working.

## 3. Approaches (how the app knows the set)

| Approach | Trade-off |
|---|---|
| **A. Set bubble filled in at printing. Chosen.** | Nothing for students to shade. The sheet must be handed out with the matching test paper. |
| B. Student shades the set bubble | One kind of sheet, but a blank or wrong shade gives trouble. |
| C. Teacher picks the set for each scan | No sheet change, but work on every paper. |

## 4. How it works

### 4.1 Answer key screen

```
Saved quizzes:  Prelim Quiz 1 (40, A/B)  [Open] [Delete]
Quiz name [..........]   Number of items [40]
Set A answers: 1 (A)(B)(C)(D)(E) ...
[x] This quiz has a Set B
Set B order: [7, 12, 3, ...]
```

- **Set B order** means: the 1st number is the Set A question printed as item 1 of Set B, and so on *(my call)*.
- It must list every item from 1 to the item count exactly once. Otherwise the app says what is missing or repeated and does not save.
- The app shows the resulting Set B key, so it can be compared with the test paper before printing.
- Deleting a quiz asks first. It does not touch saved item analysis or the class record.
- Changing the order after scanning removes the scanned sheets, after asking *(my call)*.

### 4.2 Answer sheet

- For a quiz with a Set B, printing gives a Set A page and a Set B page (four forms each), each with a large "SET A" or "SET B" and two set bubbles with the matching one filled.
- A quiz without a Set B prints and reads exactly as today.

### 4.3 Scanning and review

- The reader reads the set bubble. For Set B it puts the answers back into Set A order before scoring, so scores, item analysis and writing to the class record work as before.
- If it cannot tell the set (neither or both bubbles filled), the sheet shows no score until the teacher picks A or B in Review. It cannot be written or analysed before that.
- Review shows each sheet's set, lets the teacher change it, and names flagged items by **the number printed on that sheet**.

## 5. Constraints

- `src/geometry.ts` is the single source for both printing and reading; set bubbles are defined there.
- Keys are stored today as a bare list of letters (`keys` store). Those must still open.

## 6. Left to the builder

Bubble position, stored data shape, screen layout.

## 7. Done when

- A filled Set A and Set B sheet with the same knowledge get the same score and the same per-question results.
- An unreadable set blocks the score until chosen.
- Old saved keys open, and one-set sheets read as before.
- A printed Set B sheet photographed with a phone reads its set correctly (needs your paper test).
