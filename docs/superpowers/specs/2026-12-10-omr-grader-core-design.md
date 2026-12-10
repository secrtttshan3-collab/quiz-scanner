# Ultimate Teacher Workflow App — Phase 1: Core OMR Grader

**Date:** 2026-12-10
**Status:** Ready for your approval
**Scope of this doc:** Phase 1 only (the core scan-and-grade-into-class-record loop). Later phases are listed for context but not designed here.

---

## 1. Intent and the why

A teacher spends hours grading paper multiple-choice quizzes by hand and copying scores into a class record. This app removes that: print a standard answer sheet, let students shade bubbles, then **scan a stack or snap a photo** and have the app read the marks, score them against an answer key, and **write each raw score straight into the teacher's class record** — where the teacher's own formulas already turn raw scores into grades.

The whole thing must be **free to run and free to share** with other teachers, and it must reach the teacher's *real* file, not a copy.

## 2. Goals (Phase 1)

- Generate a **print-ready answer sheet** (PDF): up to **50 questions, choices A–E**, with a **handwritten name line** (read by the teacher, not the app) as the only identifier — **no student-number bubbles**, so the grid fits **4 forms per page** on **short and long bond paper**.
- Read filled sheets from **(a) a scanned batch of up to ~100 images** and **(b) a live phone-camera capture** of one sheet.
- Score each sheet against a teacher-entered **answer key** (1 point per correct item).
- For each sheet, show its **image + score**; the teacher reads the handwritten name, **picks the matching student from the class roster by typing their name**, and the app **writes that raw score into the correct cell** of the class record (`Class Record Template.xlsx`), **preserving all existing formulas**.
- Run **entirely in the browser, with no server**, hosted free, usable offline, installable as a PWA.

## 3. Non-goals (Phase 1)

- No automatic name reading from sheets (teacher assigns names manually — their explicit choice).
- No attendance, participation, item analysis, quiz/key bank persistence across devices, syllabus scheduler, or Google-exam integration yet (Phases 2–4).
- No multi-version / shuffled answer keys (Set A/B) in Phase 1 — **added in a later phase (§11), confirmed with the teacher**.
- No grading of essay/true-false/short-answer — multiple-choice A–E only.
- No class-list management beyond reading the roster already in the workbook (later phase).

## 4. Anti-goals (these would make it a failure even if it "works")

- **Any running cost or paid tier.** If a design needs a paid server, it's wrong.
- **An install step that blocks sharing.** Other teachers must be able to start from a link.
- **Corrupting the class record.** Writing a score must never break the teacher's formulas, layout, or the four-term structure. This is sacred.
- **False confidence.** A misread bubble silently written as a real score is worse than no app. Ambiguous reads must be surfaced, not guessed.

## 5. Constraints (discovered by reading the file, not assumed)

- **Write target = `Class Record Template.xlsx` (clean version), confirmed by reading it.** Sheets: **`prelim`, `midterm`, `semi`, `final`**, plus `Sheet1` (transmutation lookup) and `gradesheets` (summary). **No `RAW_` or external-lookup sheets** — scores are typed directly into each term sheet.
- **Each term sheet's layout is identical:**
  - **Column B** = student name (rows 8+).
  - **Row 7** = max points for each input column.
  - **C–G** = class-standing block (quizzes, participation, assignments, learning activities) → weight **35%**.
  - **L–N** = performance tasks/projects → weight **25%**.
  - **S** = major exam → weight **40%**.
  - Everything else is a **formula** and must never be written: totals/percent/equivalent/weighted (`H, I, J, K, O, P, Q, R, T, U, V, W`), plus the consolidated-grade columns (`X, Y`) on midterm/semi/final, which chain each term into the next.
- Grades are computed via `Sheet1`'s transmutation table; term weights total 100% (35/25/40).
- **Roster** for name-matching = column **B** of the chosen term sheet. In a blank template column B is empty, so entering the class list is a one-time setup step (§7.0).
- Capacity: ~100+ student rows per term sheet — fits the ≤100-students target.
- The file lives in **OneDrive**; writing in place lets OneDrive sync it.
- Target desktop browsers: **Chrome/Edge** (needed for direct file write). Phones are capture/live-check only.

## 6. Approaches considered

**A. Client-side web app / PWA — chosen.**
No backend. OMR via **OpenCV.js** (WASM) in-browser, on uploaded scans and live camera. Class record read/written with **ExcelJS**, writing values into input cells while leaving formula cells untouched; the **File System Access API** gives in-place writes on desktop Chrome/Edge. Answer sheets rendered as print PDFs. Local data in **IndexedDB**. Hosted free on **GitHub Pages**.

**B. Windows desktop app (Tauri/Electron).** Guaranteed file/camera access, but requires every teacher to download and install an `.exe`, fights antivirus, needs per-person updates, and bundles a heavy OpenCV — all against the free/shareable goals. Rejected.

**C. Google Apps Script + Google Sheets.** Free and close to the existing exam app, but Apps Script can't realistically do OMR image processing and would force abandoning the Excel/OneDrive class record. Rejected for the grader; its strengths are only used for Phase 4 (exam integration).

**Chosen: A**, because it is the only option that is free to run, needs no install, updates everyone on publish, and still reaches the camera and the real `.xlsx`.

## 7. How it works (the decided parts)

### 7.0 One-time setup (per class)
- The teacher makes sure their **class list is in column B** of the term sheets (the normal thing they already do). This is the roster the app searches when assigning scores. Phase 1 only *reads* column B; roster management is a later phase.

### 7.1 Answer-sheet generator
- Inputs: number of questions (≤50), paper size (short / long), forms-per-page (default 4).
- Output: a print PDF. Each form has: **corner alignment/registration marks**, a **handwritten name line** (human-read, not OMR), and a **question grid** (item no. × A–E). **No student-number bubbles** — dropped so 50 items fit 4-up.
- The form encodes its layout (question count) so the reader knows the geometry. Layout parameters are also stored with the quiz so reading uses the exact geometry that was printed.
- **Density rule:** 4-up is the default for shorter quizzes; above a bubble-size threshold the generator **drops to 2-up or 1-up** (or warns) so bubbles stay large enough to read reliably. Exact threshold tuned during build (see §9/§10).

### 7.2 Capture
- **Batch:** teacher selects up to ~100 image files (from a scanner/photocopier). Processed client-side, one by one, with a progress list.
- **Live:** phone camera via `getUserMedia`; on a good frame the app reads and shows the score immediately.

### 7.3 Reading (OMR)
- Detect the sheet via corner marks, de-skew/perspective-correct, then sample each bubble cell's darkness.
- Per question: the darkest sufficiently-filled bubble wins. **Blank** (none filled) and **ambiguous** (two+ filled, or too faint) are flagged, never guessed.
- Output per sheet: per-item answers, score, and a list of flagged items (no ID is read).

### 7.4 Scoring
- Compare read answers to the **answer key** (entered once per quiz; keys stored locally). **1 point per correct item, no penalty for wrong/blank** — builder's call, §9. Score = count correct.

### 7.5 Review & assign
- A results table lists every sheet: image/thumbnail, score, flags.
- The teacher resolves flagged items (sees the cropped bubble, picks the answer), **reads the handwritten name off the sheet image**, and **assigns a roster name** by type-to-search. The name assignment is the source of truth for where the score lands.
- Nothing is written until the teacher confirms the batch.

### 7.6 Write to class record
- Teacher opens `Class Record Template.xlsx` (File System Access API) and chooses the **term sheet** (prelim/midterm/semi/final) and the **target input column** — a class-standing slot **C–G**, a performance slot **L–N**, or the major-exam column **S**. A one-time **mapping** (e.g. "Quiz 1 → Prelim, column C") is remembered per workbook.
- The app reads the **roster from column B** of that sheet. For each assigned student it finds their row by name and writes the **raw score** into the target input cell (e.g. `C9`), and sets that column's **row-7 max** to the quiz's item count so the percentage computes correctly.
- It **writes only the B / C–G / L–N / S input cells and never a formula cell** (`H, I, J, K, O, P, Q, R, T, U, V, W, X, Y`). Names that don't match a roster entry are reported, not force-written.
- Saves in place. A pre-write **timestamped backup copy** of the workbook is made so a bad run is recoverable.

### 7.7 Shareability
- Hosted as a static site; other teachers open a link and optionally "install" the PWA.
- Because other workbooks differ, the **per-workbook mapping** (§7.6) is how the app adapts without code changes. Phase 1 targets this template's structure first and keeps the mapping flexible.

## 8. What's left to the builder

- OMR algorithm details (thresholding method, mark-fill ratio, de-skew approach) — any approach that hits the reliability bar in §10 is fine.
- Exact bubble geometry, spacing, and the 4-up→2-up/1-up density threshold, validated against real printed-and-photographed sheets.
- UI/visual design of each screen (a later design pass; frontend-design skill).
- Local data shapes for keys/rosters/mappings in IndexedDB.
- Exact ExcelJS read/write handling that provably preserves this workbook's formulas, styles, and structure (proven on the real file — see §10).

## 9. Builder's calls made in this doc (confirm while reading)

- 1 point per correct item; no penalty for wrong or blank.
- No student-number bubbles (per teacher); a handwritten name line is read by the teacher during assignment, and the assigned roster name is authoritative for where the score is written.
- Single answer key per quiz in Phase 1; shuffled versions (Set A/B) deferred to a later phase.
- Writing a quiz sets that column's **row-7 max** to the quiz's item count (so `%` = raw/max computes correctly).
- Roster is read from **column B** of the term sheet; Phase 1 does not manage the class list beyond reading it.
- Default 4-up, auto-reducing for dense sheets.
- A timestamped backup of the workbook is written before any in-place save.

## 10. Definition of done (Phase 1)

- From a printed sheet photographed with a mid-range phone in ordinary classroom light, the reader scores a filled 50-item A–E sheet with **no silent misreads** — every uncertain mark is flagged for review, and clearly-shaded marks read correctly.
- A real batch writes correct raw scores into the actual `Class Record Template.xlsx`, the file still opens cleanly in Excel, and **every formula, consolidated grade, and term grade still computes** exactly as before.
- The app loads and runs with **no network connection** after first load, and is reachable by another teacher from a shared link with **no install and no account**.

## 11. Later phases (context only, not designed here)

2. Attendance & participation → extra points (added into the class-standing block, which is where quizzes/participation already live); per-question **item analysis**.
3. Quiz/answer-key **bank** (incl. **shuffled Set A/B versions**), roster management, **syllabus-based topic scheduler**.
4. Pull **Google Apps Script exam** scores into the class record (open app in its own tab; read results from its Google Sheet).
