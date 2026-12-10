# Core OMR Grader — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A free, no-server web app that prints bubble answer sheets, reads filled sheets from scans or a phone camera, scores them against a key, and writes raw scores into the teacher's Excel class record without breaking its formulas.

**Architecture:** A single geometry model is the source of truth for sheet layout; the generator renders it to printable SVG and the reader samples bubbles against the same geometry, so reading can be tested against synthetically-rendered sheets with known marks. OMR runs client-side (OpenCV.js for detection/perspective; plain pixel sampling for bubble fill). The class record is read/written with ExcelJS into named input cells only. Everything is a static PWA.

**Tech Stack:** Vite + TypeScript, Vitest; ExcelJS; OpenCV.js (WASM); `@resvg/resvg-js` (test-only, rasterize SVG fixtures); `fake-indexeddb` (test-only); `vite-plugin-pwa`.

**Spec:** `docs/superpowers/specs/2026-12-10-omr-grader-core-design.md`

## Global Constraints

- **No backend, no paid tier, no account.** Static files only; hostable on GitHub Pages.
- **Offline after first load** (PWA service worker).
- **Multiple-choice A–E only; ≤50 questions per sheet.** Sheets print 4-up on short and long bond.
- **Never write a formula cell.** Only columns `B, C–G, L–N, S` of a term sheet are writable; `H, I, J, K, O, P, Q, R, T, U, V, W, X, Y` are off-limits.
- **Never silently resolve an ambiguous or blank mark** — flag it for the teacher.
- **A timestamped backup of the workbook is written before any in-place save.**
- **Direct file write targets desktop Chrome/Edge** (File System Access API); phones are capture/live-check only.
- Term sheet layout (all four identical): `B`=name (rows 8+), row 7 = per-column max, `C–G` class standing (35%), `L–N` performance (25%), `S` major exam (40%).

## Review Focus

1. **Skewed / rotated / low-light photo** — a filled sheet shot at an angle or dim must still read correctly or flag, never misread silently. *(Test in Task 5.)*
2. **Name with no roster match** (typo or absent student) — reported, never force-written to a guessed row. *(Test in Task 6.)*
3. **Blank or double-marked question** — flagged, never scored as a silent guess. *(Test in Task 4.)*
4. **Quiz with fewer than 50 items, or a column already holding a different max** — writing sets the right row-7 max and corrupts no neighboring column. *(Test in Task 6.)*
5. **Re-scoring the same quiz twice** — the second write overwrites the same cells cleanly (backup made), adds no duplicate column, formulas still intact. *(Test in Task 6.)*

---

### Task 1: Scaffold + geometry model

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `vitest.config.ts`, `index.html`, `src/main.ts` (stub)
- Create: `src/geometry.ts`
- Test: `src/geometry.test.ts`

**Interfaces:**
- Produces: `type SheetConfig = { questions: number; choices: 5; paper: 'short' | 'long'; perPage: number }`; `type Pt = { x: number; y: number }`; `type BubbleCell = { q: number; choice: 0|1|2|3|4; center: Pt; r: number }`; `type FormLayout = { widthMm: number; heightMm: number; marks: Pt[]; nameLine: { from: Pt; to: Pt }; bubbles: BubbleCell[] }`; `function layout(cfg: SheetConfig): FormLayout` (coordinates in mm within one form); `function pageForms(cfg: SheetConfig): { pageWmm: number; pageHmm: number; origins: Pt[] }` (top-left of each form for N-up).

- [ ] **Step 1: Scaffold the project.** Init Vite + TS + Vitest with `exceljs`, an OpenCV.js loader, `vite-plugin-pwa`, and dev deps `@resvg/resvg-js`, `fake-indexeddb`. Add `test`, `dev`, `build` scripts.
- [ ] **Step 2: Write failing tests** `src/geometry.test.ts`:
  - `layout returns questions×5 bubbles` → `layout({questions:50,choices:5,paper:'short',perPage:4}).bubbles.length === 250`.
  - `has four corner marks` → `marks.length === 4`.
  - `bubbles never overlap` → every pair of centers is ≥ `2*r` apart.
  - `50 items fit one short-bond quarter` → all bubble centers lie within the quarter-page box from `pageForms`.
  - `long paper is taller than short` → long `heightMm` > short `heightMm`.
- [ ] **Step 3: Run tests — expect FAIL** (`layout` undefined). Run: `npm test`.
- [ ] **Step 4: Implement `layout` and `pageForms` in `src/geometry.ts`.** Short = 216×279mm, long = 216×330mm; `perPage:4` tiles 2×2. Choose bubble radius/spacing so the overlap and fit assertions hold.
- [ ] **Step 5: Run tests — expect PASS.** Then commit: `feat: project scaffold and sheet geometry model`.

---

### Task 2: Answer-sheet generator (printable SVG)

**Files:**
- Create: `src/sheet/generator.ts`
- Test: `src/sheet/generator.test.ts`

**Interfaces:**
- Consumes: `layout`, `pageForms`, `SheetConfig` (Task 1).
- Produces: `function renderSheetSvg(cfg: SheetConfig): string` (one printable page of N forms, mm units via `viewBox`, each bubble a `<circle>` tagged `data-q`/`data-choice`, alignment marks as solid squares, a name line per form).

- [ ] **Step 1: Write failing tests:**
  - `renders perPage forms` → SVG contains `cfg.perPage` name-line elements.
  - `renders every bubble` → count of `<circle data-q` equals `questions*5`.
  - `renders four marks per form` → mark-square count equals `4*perPage`.
  - `A–E labels present per question` → letters A,B,C,D,E appear in each question row.
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement `renderSheetSvg`** using Task 1 coordinates; group each form at its `pageForms` origin.
- [ ] **Step 4: Run — expect PASS.**
- [ ] **Step 5: Commit:** `feat: SVG answer-sheet generator`.

---

### Task 3: Answer key + scoring

**Files:**
- Create: `src/scoring.ts`
- Test: `src/scoring.test.ts`

**Interfaces:**
- Produces: `type Mark = 'A'|'B'|'C'|'D'|'E'|'blank'|'ambiguous'`; `type AnswerKey = Mark[]` (index = question−1, values A–E only); `type Grade = { score: number; perItem: ('correct'|'wrong'|'flagged')[] }`; `function score(answers: Mark[], key: AnswerKey): Grade`.

- [ ] **Step 1: Write failing tests:**
  - `all correct` → key `['A','B','C']`, answers same → `score===3`, all `'correct'`.
  - `wrong counts zero, no penalty` → one wrong → `score===2`, that item `'wrong'`.
  - `blank is flagged, not scored` → a `'blank'` answer → item `'flagged'`, not counted. *(Review Focus 3)*
  - `double-marked is flagged` → an `'ambiguous'` answer → item `'flagged'`, not counted. *(Review Focus 3)*
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement `score`** (1 point per exact A–E match; `blank`/`ambiguous` → `flagged`).
- [ ] **Step 4: Run — expect PASS.**
- [ ] **Step 5: Commit:** `feat: answer key and scoring`.

---

### Task 4: OMR bubble reader (normalized image)

**Files:**
- Create: `src/omr/read.ts`
- Create: `src/omr/testFixtures.ts` (test helper: rasterize a generator SVG with chosen fills to grayscale pixels via `@resvg/resvg-js`)
- Test: `src/omr/read.test.ts`

**Interfaces:**
- Consumes: `renderSheetSvg` (Task 2), `layout` (Task 1), `Mark` (Task 3).
- Produces: `type Gray = { w: number; h: number; data: Uint8Array }` (one form, normalized so `layout` mm map linearly to pixels); `function readForm(img: Gray, cfg: SheetConfig): { answers: Mark[]; filledRatio: number[] }` (per question: darkest sufficiently-filled bubble wins; none → `blank`; two within a closeness margin → `ambiguous`).

- [ ] **Step 1: Write failing tests** (fixtures render a single form with known fills):
  - `reads a fully-filled key` → fills A,B,C,D,E… → `answers` equal the chosen marks.
  - `empty question is blank` → unfilled question → `'blank'`.
  - `two filled bubbles is ambiguous` → `'ambiguous'`. *(Review Focus 3)*
  - `faint stray mark below threshold stays blank` → lightly shaded → `'blank'`.
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement `readForm`** sampling mean darkness in each bubble disc from `layout`; pick max; apply fill threshold and closeness margin for ambiguity. No OpenCV here (pure pixels).
- [ ] **Step 4: Run — expect PASS.**
- [ ] **Step 5: Commit:** `feat: OMR bubble reader on normalized images`.

---

### Task 5: Form detection + perspective + pipeline

**Files:**
- Create: `src/omr/detect.ts` (OpenCV.js), `src/omr/pipeline.ts`, `src/omr/opencv.ts` (WASM loader)
- Test: `src/omr/pipeline.test.ts`

**Interfaces:**
- Consumes: `readForm` (Task 4), `score`/`AnswerKey` (Task 3), `layout` (Task 1).
- Produces: `function detectAndNormalize(src: ImageDataLike, cfg: SheetConfig): Gray | null` (find 4 corner marks, warp to normalized `Gray`; `null` if marks not found); `function gradeImage(src: ImageDataLike, cfg: SheetConfig, key: AnswerKey): { answers: Mark[]; grade: Grade } | { error: 'not_detected' }`.

- [ ] **Step 1: Write failing tests** (fixtures render a filled form, then apply a known transform):
  - `grades an axis-aligned photo` → clean render → answers + score correct end to end.
  - `grades a rotated + skewed photo` → apply ~8° rotation and mild perspective → answers still correct. *(Review Focus 1)*
  - `grades a low-contrast photo` → scale pixel contrast down → answers correct or affected items `flagged`, never wrong. *(Review Focus 1)*
  - `returns not_detected when marks are missing` → blank/cropped image → `{error:'not_detected'}`.
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement** corner-mark detection + `getPerspectiveTransform`/`warpPerspective` to the normalized canvas in `detect.ts`; `gradeImage` glues detect → `readForm` → `score`. (Run OMR tests in whatever harness loads OpenCV.js reliably — node wasm loader or Vitest browser mode; the behavior above is the contract.)
- [ ] **Step 4: Run — expect PASS.**
- [ ] **Step 5: Commit:** `feat: perspective detection and grading pipeline`.

---

### Task 6: Class-record read + write (ExcelJS)

**Files:**
- Create: `src/excel/classRecord.ts`
- Test: `src/excel/classRecord.test.ts`
- Test fixture: `test/fixtures/Class Record Template.xlsx` (copy of the real clean template; a few names seeded into column B of `prelim`)

**Interfaces:**
- Produces:
  - `type Term = 'prelim'|'midterm'|'semi'|'final'`; `type TargetCol = 'C'|'D'|'E'|'F'|'G'|'L'|'M'|'N'|'S'`;
  - `async function readRoster(buf: ArrayBuffer, term: Term): Promise<{ row: number; name: string }[]>` (names from column B, rows 8+);
  - `type WriteItem = { name: string; score: number }`;
  - `async function writeScores(buf: ArrayBuffer, term: Term, col: TargetCol, max: number, items: WriteItem[]): Promise<{ bytes: Uint8Array; unmatched: string[] }>` (sets `<col>7 = max`; writes each matched student's score to `<col><row>`; returns names with no roster row; touches no formula cell).

- [ ] **Step 1: Write failing tests** (against the fixture):
  - `reads seeded roster` → `readRoster(buf,'prelim')` returns the seeded names with their rows.
  - `writes scores to mapped column and sets max` → write to `C`, max 50 → re-open: `C7===50`, each student's `C<row>` equals their score.
  - `never overwrites a formula cell` → after write, `H8`, `W8`, `X8`/`Y8` (where present) are still formulas unchanged. *(Global Constraint)*
  - `unmatched name is reported, not written` → include a name absent from the roster → it appears in `unmatched`, no stray cell written. *(Review Focus 2)*
  - `short quiz sets its own max, leaves neighbors alone` → write 20-item quiz to `D`, max 20 → `D7===20`, `C` column untouched. *(Review Focus 4)*
  - `re-write overwrites same cells, adds no column` → write `C` twice → second values win, column count unchanged, formulas intact. *(Review Focus 5)*
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement `readRoster` and `writeScores`** with ExcelJS; guard the writable-column allowlist; match names case/space-insensitively.
- [ ] **Step 4: Run — expect PASS.**
- [ ] **Step 5: Commit:** `feat: class-record read and formula-safe write`.

---

### Task 7: Local store + per-workbook mapping

**Files:**
- Create: `src/store/db.ts`, `src/store/mapping.ts`
- Test: `src/store/mapping.test.ts` (uses `fake-indexeddb`)

**Interfaces:**
- Consumes: `AnswerKey` (Task 3), `Term`/`TargetCol` (Task 6).
- Produces: `async function saveKey(id: string, key: AnswerKey): Promise<void>` / `loadKey(id)`; `type Mapping = { workbookId: string; quizId: string; term: Term; col: TargetCol }`; `async function saveMapping(m: Mapping)` / `getMapping(workbookId, quizId)`.

- [ ] **Step 1: Write failing tests:** round-trip a key; round-trip a mapping; `getMapping` returns `undefined` when unset.
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement** a thin IndexedDB wrapper and the two stores.
- [ ] **Step 4: Run — expect PASS.**
- [ ] **Step 5: Commit:** `feat: local store for keys and workbook mapping`.

---

### Task 8: PWA shell + navigation + offline

**Files:**
- Create: `src/ui/app.ts` (router/shell), `src/ui/nav.ts`, `public/manifest.webmanifest`, service worker via `vite-plugin-pwa` config; stub screen modules.
- Test: `src/ui/app.test.ts`

**Interfaces:**
- Produces: `function mountApp(root: HTMLElement): void`; hash routes `#/sheet`, `#/key`, `#/capture`, `#/review`, `#/write`, each rendering its screen module.

- [ ] **Step 1: Write failing tests** (jsdom): mounting renders the nav; navigating to each hash route renders that screen's root element.
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement** the shell, hash router, and stub screens; configure `vite-plugin-pwa` (manifest + offline caching of app assets and the OpenCV wasm).
- [ ] **Step 4: Run — expect PASS**; then `npm run build` and confirm a service worker + manifest are emitted.
- [ ] **Step 5: Commit:** `feat: installable offline app shell`.

---

### Task 9: Screens — Generate sheet, Answer key, Capture

**Files:**
- Create: `src/ui/screens/sheet.ts`, `src/ui/screens/key.ts`, `src/ui/screens/capture.ts`
- Test: `src/ui/screens/sheet.test.ts`, `src/ui/screens/key.test.ts`

**Interfaces:**
- Consumes: `renderSheetSvg` (T2), `saveKey` (T7), `gradeImage` (T5), `SheetConfig`.
- Produces: in-memory `type SessionSheet = { image: ImageDataLike; result: ReturnType<typeof gradeImage> }[]` handed to the review screen via the store/app state.

- [ ] **Step 1: Write failing tests:**
  - `sheet screen renders and prints` → choosing 50 Q / short / 4-up injects the generator SVG and exposes a print action.
  - `key screen saves a 50-item key` → entering answers calls `saveKey` with a length-50 `AnswerKey`.
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement** the three screens. Capture screen: multi-file input (batch ≤100, progress list) and `getUserMedia` live frame; each image → `gradeImage` → appended to session results. (Camera path validated manually — see DoD.)
- [ ] **Step 4: Run — expect PASS** for sheet/key; manually smoke the capture screen.
- [ ] **Step 5: Commit:** `feat: generate, answer-key, and capture screens`.

---

### Task 10: Screens — Review & assign, Write to class record

**Files:**
- Create: `src/ui/screens/review.ts`, `src/ui/screens/write.ts`, `src/excel/fileAccess.ts` (File System Access API + backup)
- Test: `src/ui/screens/review.test.ts`, `src/excel/fileAccess.test.ts`

**Interfaces:**
- Consumes: session results (T9), `readRoster`/`writeScores` (T6), `getMapping`/`saveMapping` (T7).
- Produces: `async function openWorkbook(): Promise<{ handle: FileSystemFileHandle; buf: ArrayBuffer }>`; `async function saveWorkbookWithBackup(handle, bytes): Promise<void>` (writes a timestamped backup copy, then the new bytes in place).

- [ ] **Step 1: Write failing tests:**
  - `review lists every captured sheet with score and flags` → N results render N rows; flagged items are marked.
  - `roster type-ahead filters names` → typing filters the roster list to matches.
  - `assigning a name attaches it to that sheet's result`.
  - `saveWorkbookWithBackup writes a backup then the file` (mock handle) → backup write happens before the main write. *(Global Constraint)*
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement** the review screen (table, cropped-bubble flag resolution, type-ahead assign) and the write screen (open workbook, pick term + column → `saveMapping`, confirm, `writeScores`, `saveWorkbookWithBackup`, report `unmatched`).
- [ ] **Step 4: Run — expect PASS.**
- [ ] **Step 5: Commit:** `feat: review/assign and formula-safe write screens`.

---

### Task 11: End-to-end validation against the real file (Definition of Done)

**Files:**
- Create: `docs/superpowers/plans/validation-checklist.md` (record of the manual run)

- [ ] **Step 1:** Generate a 50-item short-bond 4-up sheet, print it, fill one by hand, photograph it with a phone in ordinary light.
- [ ] **Step 2:** Run it through capture → confirm no silent misreads (clear marks read right; uncertain ones flagged). *(DoD 1)*
- [ ] **Step 3:** Assign names and write a batch into a copy of the real `Class Record Template.xlsx`; open it in Excel and confirm every formula, consolidated grade, and term grade still computes. *(DoD 2)*
- [ ] **Step 4:** Load the built app with the network off and confirm it runs; open the shared URL in a second browser with no install/account. *(DoD 3)*
- [ ] **Step 5: Commit** the checklist: `test: phase-1 end-to-end validation`.
